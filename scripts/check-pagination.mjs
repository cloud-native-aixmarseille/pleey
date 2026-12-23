import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  loadTsConfigProgram,
  loadTypeScriptFromDirectory,
  resolveAppProject,
  toProjectRelative,
  walkFiles,
} from "./shared/ts-analysis-harness.mjs";

const metadata = ["totalCount", "overallCount", "page", "pageSize", "totalPages"];
// ADR 0011: transport metadata plus native Drizzle page windows, ordering and transaction ownership.
export function checkBackendPagination(projectRoot) {
  const ts = loadTypeScriptFromDirectory(projectRoot);
  const program = loadTsConfigProgram(ts, projectRoot);
  const checker = program.getTypeChecker();
  const failures = [];
  const report = (node, message) =>
    failures.push(
      `${path.relative(projectRoot, node.getSourceFile().fileName)}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`,
    );
  const isArray = (type) =>
    checker.isArrayType(type) ||
    checker.isTupleType(type) ||
    (checker.typeToString(type).startsWith("readonly ") && checker.typeToString(type).endsWith("[]"));
  const properties = (type) => checker.getPropertiesOfType(checker.getNonNullableType(type));
  const symbolName = (node) => {
    const symbol = node && checker.getSymbolAtLocation(node);
    return symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).getName();
  };
  const nameOf = (node) => node?.name?.getText().replaceAll("'", "").replaceAll('"', "");
  const initializer = (node) => {
    if (!node) return undefined;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
      return initializer(node.expression);
    if (ts.isIdentifier(node)) {
      const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
      if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer !== node)
        return initializer(declaration.initializer);
    }
    return node;
  };
  const property = (node, name) => {
    node = initializer(node);
    if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
    for (const member of node.properties) {
      if (nameOf(member) === name) {
        if (ts.isShorthandPropertyAssignment(member))
          return initializer(checker.getShorthandAssignmentValueSymbol(member)?.valueDeclaration?.initializer);
        return initializer(member.initializer);
      }
    }
  };
  const orderingFunction = (node) => {
    node = initializer(node);
    if (!node) return false;
    if (ts.isConditionalExpression(node)) return orderingFunction(node.whenTrue) && orderingFunction(node.whenFalse);
    return ["asc", "desc"].includes(symbolName(node));
  };
  const uniqueOrder = (node) => {
    node = initializer(node);
    if (!node) return false;
    if (ts.isSpreadElement(node)) return uniqueOrder(node.expression);
    if (ts.isConditionalExpression(node)) return uniqueOrder(node.whenTrue) && uniqueOrder(node.whenFalse);
    if (ts.isArrayLiteralExpression(node)) return uniqueOrder(node.elements.at(-1));
    if (ts.isCallExpression(node) && orderingFunction(node.expression)) return uniqueOrder(node.arguments[0]);
    return ts.isPropertyAccessExpression(node) && node.name.text === "id";
  };
  const isNormalizer = (node) =>
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ["normalizeQuery", "normalizePage"].includes(node.expression.name.text) &&
    checker.getTypeAtLocation(node.expression.expression).symbol?.name === "PaginationQueryNormalizer";
  const walk = (node, visit) => {
    visit(node);
    ts.forEachChild(node, (child) => walk(child, visit));
  };
  const transactionFor = (node) => {
    for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
      if (
        !ts.isCallExpression(ancestor) ||
        !ts.isPropertyAccessExpression(ancestor.expression) ||
        ancestor.expression.name.text !== "transaction"
      )
        continue;
      const isolation = property(ancestor.arguments[1], "isolationLevel");
      const callback = ancestor.arguments[0];
      if (
        isolation &&
        ts.isStringLiteral(isolation) &&
        isolation.text === "repeatable read" &&
        callback &&
        ts.isArrowFunction(callback)
      )
        return callback.parameters[0]?.name;
    }
  };
  const checkPageMethod = (method) => {
    let normalizes = false;
    walk(method, (node) => {
      if (isNormalizer(node)) normalizes = true;
    });
    if (!normalizes) return;
    let windows = 0;
    const resolveArgument = (node, bindings) =>
      node && ts.isIdentifier(node) && bindings.has(node.text) ? bindings.get(node.text) : initializer(node);
    const helperFor = (call) =>
      call.expression.expression.kind === ts.SyntaxKind.ThisKeyword
        ? method.parent.members.find(
            (member) => ts.isMethodDeclaration(member) && nameOf(member) === call.expression.name.text,
          )
        : undefined;
    const bindArguments = (helper, call, bindings) =>
      new Map(
        helper.parameters.map((parameter, index) => [
          parameter.name.getText(),
          resolveArgument(call.arguments[index], bindings),
        ]),
      );
    const queryChain = (expression, bindings, seen = new Set()) => {
      const chain = new Map();
      let receiver = expression;
      while (ts.isCallExpression(receiver) && ts.isPropertyAccessExpression(receiver.expression)) {
        const helper = helperFor(receiver);
        if (helper?.body && !seen.has(helper)) {
          const result = helper.body.statements.find(ts.isReturnStatement)?.expression;
          if (result) {
            const base = queryChain(result, bindArguments(helper, receiver, bindings), new Set([...seen, helper]));
            for (const [name, arguments_] of base.chain) if (!chain.has(name)) chain.set(name, arguments_);
            return { chain, receiver: base.receiver };
          }
        }
        if (!chain.has(receiver.expression.name.text))
          chain.set(
            receiver.expression.name.text,
            receiver.arguments.map((argument) => resolveArgument(argument, bindings)),
          );
        receiver = receiver.expression.expression;
      }
      return { chain, receiver: resolveArgument(receiver, bindings) };
    };
    const inspect = (body, bindings, inheritedTransaction, seen) => {
      const resolve = (node) => resolveArgument(node, bindings);
      walk(body, (node) => {
        if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
        if (node.expression.name.text === "limit") {
          // Start at the outermost fluent call so offset can precede or follow limit.
          let query = node;
          while (ts.isPropertyAccessExpression(query.parent) && ts.isCallExpression(query.parent.parent))
            query = query.parent.parent;
          const { chain, receiver } = queryChain(query, bindings);
          if (!chain.has("select") || !chain.has("from")) return;
          windows++;
          const limit = resolve(chain.get("limit")?.[0]);
          const offset = resolve(chain.get("offset")?.[0]);
          const origin = limit && ts.isPropertyAccessExpression(limit) ? initializer(limit.expression) : undefined;
          if (
            !limit ||
            !offset ||
            !ts.isPropertyAccessExpression(limit) ||
            !ts.isPropertyAccessExpression(offset) ||
            limit.name.text !== "pageSize" ||
            offset.name.text !== "skip" ||
            limit.expression.getText() !== offset.expression.getText() ||
            !origin ||
            !isNormalizer(origin)
          )
            report(query, "Use one PaginationQueryNormalizer window for Drizzle offset and limit (ADR 0011).");
          if (!uniqueOrder(chain.get("orderBy")?.at(-1)))
            report(query, "Database pages require ordering ending in id (ADR 0011).");
          const transaction = transactionFor(node) ?? inheritedTransaction;
          if (!transaction || resolve(receiver)?.getText() !== transaction.getText())
            report(query, "Read page rows and counts through their repeatable read transaction (ADR 0011).");
        }
        const helper = helperFor(node);
        if (!helper?.body || seen.has(helper)) return;
        const arguments_ = bindArguments(helper, node, bindings);
        inspect(helper.body, arguments_, transactionFor(node) ?? inheritedTransaction, new Set([...seen, helper]));
      });
    };
    inspect(method.body, new Map(), undefined, new Set([method]));
    if (windows === 0) report(method, "A normalized database page requires a bounded Drizzle row query (ADR 0011).");
  };
  const inherits = (type, wanted, seen = new Set()) => {
    type = type && checker.getNonNullableType(type);
    if (!type || seen.has(type)) return false;
    seen.add(type);
    if (type.symbol?.name === wanted) return true;
    if (wanted === "PaginatedType") {
      for (const declaration of type.symbol?.declarations ?? []) {
        if (!ts.isClassDeclaration(declaration)) continue;
        for (const clause of declaration.heritageClauses ?? []) {
          for (const base of clause.types) {
            const expression = initializer(base.expression);
            if (expression && ts.isCallExpression(expression) && symbolName(expression.expression) === "Paginated")
              return true;
          }
        }
      }
    }
    return (type.getBaseTypes?.() ?? []).some((base) => inherits(base, wanted, seen));
  };
  for (const source of program.getSourceFiles()) {
    if (
      !source.fileName.startsWith(path.join(projectRoot, "src")) ||
      /(?:\.spec\.ts|\/generated\/|\/test-utils\/)/.test(source.fileName)
    )
      continue;
    const visit = (node) => {
      if (ts.isMethodDeclaration(node)) {
        if (node.body && source.fileName.includes("/infrastructure/")) checkPageMethod(node);
        const decorators = ts.getDecorators(node) ?? [];
        const query = decorators.find(
          (d) => ts.isCallExpression(d.expression) && symbolName(d.expression.expression) === "Query",
        );
        if (query) {
          const signature = checker.getSignatureFromDeclaration(node);
          const result = checker.getAwaitedType(checker.getReturnTypeOfSignature(signature));
          const callback = query.expression.arguments[0];
          const declaredOutput =
            callback && ts.isArrowFunction(callback) ? checker.getTypeAtLocation(callback.body) : undefined;
          const output = declaredOutput?.getConstructSignatures()[0]?.getReturnType();
          const members = properties(result);
          const hasList =
            isArray(result) ||
            [...members, ...(output ? properties(output) : [])].some((p) =>
              isArray(checker.getTypeOfSymbolAtLocation(p, node)),
            );
          if (hasList) {
            if (
              isArray(result) ||
              !["items", ...metadata].every((key) => members.some((p) => p.name === key)) ||
              !inherits(output ?? result, "PaginatedType")
            )
              report(node, "List queries must return Paginated(ItemType), including all shared metadata (ADR 0011).");
            if (!node.parameters.some((p) => inherits(checker.getTypeAtLocation(p), "PaginationInput")))
              report(node, "List query input must extend PaginationInput (ADR 0011).");
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return failures;
}

export function checkPaginationOperations(schemaText, documents, graphql) {
  const {
    buildSchema,
    concatAST,
    getNamedType,
    isListType,
    isNonNullType,
    Kind,
    parse,
    Source,
    TypeInfo,
    validate,
    visit,
    visitWithTypeInfo,
  } = graphql;
  const schema = buildSchema(schemaText);
  const parsedDocuments = documents.map(([file, text]) => [file, parse(new Source(text, file))]);
  // Match codegen's document scope: a feature operation may reuse a shared fragment.
  const combinedDocument = concatAST(parsedDocuments.map(([, document]) => document));
  const failures = validate(schema, combinedDocument).map((error) => {
    const sources = [...new Set(error.nodes?.map((node) => node.loc?.source.name).filter(Boolean))];
    return `${sources.join(", ")}: ${error.message}`;
  });
  const fragments = new Map(
    combinedDocument.definitions.filter((d) => d.kind === Kind.FRAGMENT_DEFINITION).map((d) => [d.name.value, d]),
  );
  for (const [file, document] of parsedDocuments) {
    const selectedNames = (set, seen = new Set()) =>
      (set?.selections ?? []).flatMap((s) => {
        if (s.kind === Kind.FIELD) return [s.name.value];
        if (s.kind === Kind.INLINE_FRAGMENT) return selectedNames(s.selectionSet, seen);
        if (seen.has(s.name.value)) return [];
        return selectedNames(fragments.get(s.name.value)?.selectionSet, new Set([...seen, s.name.value]));
      });
    const info = new TypeInfo(schema);
    visit(
      document,
      visitWithTypeInfo(info, {
        Field(node) {
          if (info.getParentType() !== schema.getQueryType()) return;
          const field = info.getFieldDef();
          if (!field) return;
          const output = isNonNullType(field.type) ? field.type.ofType : field.type;
          if (isListType(output)) failures.push(`${file}: ${node.name.value} returns an unpaginated root list.`);
          const fields = getNamedType(output).getFields?.();
          if (!fields?.items) return;
          const selected = selectedNames(node.selectionSet);
          if (!["items", ...metadata].every((key) => selected.includes(key)))
            failures.push(`${file}: ${node.name.value} must select items and all pagination metadata.`);
          if (!node.arguments?.some((arg) => arg.name.value === "input"))
            failures.push(`${file}: ${node.name.value} must pass pagination input explicitly.`);
          const input = getNamedType(field.args.find((arg) => arg.name === "input")?.type);
          if (!input?.getFields?.().page || !input?.getFields?.().pageSize)
            failures.push(`${file}: ${node.name.value} input needs page and pageSize.`);
        },
      }),
    );
  }
  return failures;
}

export function runProject(projectName) {
  const project = resolveAppProject(projectName);
  let failures;
  if (project.kind === "backend") {
    failures = checkBackendPagination(project.root);
  } else {
    const require = createRequire(path.join(project.root, "package.json"));
    const schemaPath = [
      process.env.CODEGEN_SCHEMA,
      path.resolve(project.root, "../backend/src/runtimes/http/src/schema.gql"),
    ]
      .filter(Boolean)
      .find((file) => fs.existsSync(file));
    if (!schemaPath) throw new Error("Pagination guard cannot locate backend schema.");
    const files = walkFiles(path.join(project.root, "src/infrastructure"), { extensions: [".graphql"] });
    failures = checkPaginationOperations(
      fs.readFileSync(schemaPath, "utf8"),
      files.map((file) => [toProjectRelative(project, file), fs.readFileSync(file, "utf8")]),
      require("graphql"),
    );
  }
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  } else console.log(`${project.label} pagination contract checks passed.`);
}
