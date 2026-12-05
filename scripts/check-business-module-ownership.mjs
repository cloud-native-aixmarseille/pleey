import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { privateOwnerTables, schemaOwners } from "./shared/schema-ownership.mjs";
import { walkFiles } from "./shared/ts-analysis-harness.mjs";

const schemaImport = "@pleey/backend-database/schema";
const sqlNames = new Map(
  Object.entries(schemaOwners).map(([name, owner]) => [
    name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
    owner,
  ]),
);

export function checkSchemaOwnership(content) {
  const source = ts.createSourceFile("schema.ts", content, ts.ScriptTarget.Latest, true);
  return source.statements.flatMap((statement) =>
    ts.isVariableStatement(statement)
      ? statement.declarationList.declarations
          .filter(
            (declaration) =>
              ts.isIdentifier(declaration.name) &&
              declaration.initializer &&
              ts.isCallExpression(declaration.initializer) &&
              declaration.initializer.expression.getText(source) === "pgTable" &&
              !schemaOwners[declaration.name.text],
          )
          .map(
            (declaration) =>
              `Declare a business owner for schema table ${declaration.name.getText(source)} before using it`,
          )
      : [],
  );
}

export function checkBusinessModuleOwnership(filename, content) {
  const path = filename.replaceAll("\\", "/");
  if (/\.(?:spec|test)\.[cm]?[jt]sx?$|\/test-utils\//.test(path)) return [];
  const module = path.match(/application\/backend\/src\/(?:modules|platform|runtimes)\/([^/]+)\//)?.[1];
  if (!module) return [];
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const violations = [];
  const tables = new Map();
  const namespaces = new Set();
  const report = (node, message) =>
    violations.push(`${path}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`);
  const tableName = (node) => {
    if (!node) return undefined;
    if (ts.isIdentifier(node)) return tables.get(node.text);
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && namespaces.has(node.expression.text))
      return node.name.text;
    if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      namespaces.has(node.expression.text) &&
      ts.isStringLiteral(node.argumentExpression)
    )
      return node.argumentExpression.text;
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return tableName(node.expression);
  };
  const checkWrite = (node, name) => {
    const owner = schemaOwners[name];
    if (owner && owner !== module)
      report(node, `${module} cannot mutate ${name}; call the ${owner} owner's public transaction operation`);
  };
  const checkRead = (node, name) => {
    const owner = schemaOwners[name];
    if (module === "media" && owner && !["media", "file-storage"].includes(owner))
      report(node, `media cannot inspect ${name}; its ${owner} owner must provide a publication or reference adapter`);
    else if (privateOwnerTables.has(name) && owner !== module)
      report(node, `${module} cannot inspect private ${name}; call the ${owner} owner's public operation`);
  };
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== schemaImport) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      namespaces.add(bindings.name.text);
      if (module === "media")
        report(statement, "media must use named schema imports so consumer-table dependencies remain explicit");
    } else if (bindings)
      for (const binding of bindings.elements) {
        const name = binding.propertyName?.text ?? binding.name.text;
        if (schemaOwners[name]) tables.set(binding.name.text, name);
        checkRead(binding, name);
      }
  }
  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      namespaces.has(node.initializer.text)
    ) {
      for (const binding of node.name.elements) {
        const name = binding.propertyName?.text ?? binding.name.text;
        if (ts.isIdentifier(binding.name) && schemaOwners[name]) {
          tables.set(binding.name.text, name);
          checkRead(binding, name);
        }
      }
    }
    if (
      ts.isElementAccessExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "query" &&
      ts.isStringLiteralLike(node.argumentExpression)
    )
      checkRead(node, node.argumentExpression.text);
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "query"
    )
      checkRead(node, node.name.text);
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const name = tableName(node);
      if (name) checkRead(node, name);
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const name = tableName(node.initializer);
      if (name) tables.set(node.name.text, name);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ["insert", "update", "delete"].includes(node.expression.name.text)
    )
      checkWrite(node, tableName(node.arguments[0]));
    const rawSql =
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "raw" &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0]);
    if (ts.isTaggedTemplateExpression(node) || rawSql) {
      const template = ts.isTaggedTemplateExpression(node) ? node.template : undefined;
      if (template && ts.isTemplateExpression(template)) {
        let prefix = template.head.text;
        for (const span of template.templateSpans) {
          if (/(?:\bUPDATE|\bINSERT\s+INTO|\bDELETE\s+FROM|\bTRUNCATE(?:\s+TABLE)?)\s*$/i.test(prefix))
            checkWrite(span.expression, tableName(span.expression));
          prefix = span.literal.text;
        }
      }
      // Literal SQL targets also need ownership; parameterized predicates do not change the writer.
      for (const match of node
        .getText(source)
        .matchAll(
          /\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\s+(?:"?public"?\.)?"?([a-z][a-z0-9_]*)"?/gi,
        )) {
        const owner = sqlNames.get(match[1]);
        if (owner && owner !== module)
          report(node, `${module} cannot mutate SQL table ${match[1]}; its owner is ${owner}`);
      }
      for (const match of node.getText(source).matchAll(/\b(?:FROM|JOIN)\s+(?:"?public"?\.)?"?([a-z][a-z0-9_]*)"?/gi)) {
        const name = [...Object.keys(schemaOwners)].find(
          (name) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`) === match[1],
        );
        if (name) checkRead(node, name);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const violations = checkSchemaOwnership(
    readFileSync("application/backend/src/platform/database/src/schema.ts", "utf8"),
  );
  violations.push(
    ...walkFiles("application/backend/src", {
      extensions: [".ts", ".js", ".mts", ".cts"],
      ignoredDirectories: ["node_modules", "dist", "coverage"],
    }).flatMap((file) => checkBusinessModuleOwnership(file, readFileSync(file, "utf8"))),
  );
  if (violations.length) {
    process.stderr.write(`${violations.join("\n")}\n`);
    process.exitCode = 1;
  }
}
