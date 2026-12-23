import path from "node:path";
import ts from "typescript";

function resolveSource(file, specifier, exportedModules) {
  if (!specifier.startsWith(".")) return undefined;
  const target = path.resolve(path.dirname(file), specifier);
  return [target, target.replace(/\.js$/, ".ts"), `${target}.ts`, `${target}.tsx`, path.join(target, "index.ts")].find(
    (candidate) => exportedModules.has(candidate),
  );
}

/** Resolve local namespace consumers, including the .js specifiers used by TypeScript packages. */
export function localNamespaceImports(file, content, exportedModules) {
  const imports = [];
  const pattern = /import\s+(?:type\s+)?\*\s+as\s+\w+\s+from\s+['"]([^'"]+)['"]/g;
  for (const match of content.matchAll(pattern)) {
    const source = resolveSource(file, match[1], exportedModules);
    if (source) imports.push(source);
  }
  return imports;
}

/** Record the actual members selected by a lazy import's .then callback. */
export function localDynamicMemberImports(file, content, exportedModules) {
  if (!/import\s*\(/.test(content)) return [];
  const names = new Set();
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "then"
    ) {
      const imported = node.expression.expression;
      const callback = node.arguments[0];
      if (
        ts.isCallExpression(imported) &&
        imported.expression.kind === ts.SyntaxKind.ImportKeyword &&
        imported.arguments[0] &&
        ts.isStringLiteral(imported.arguments[0]) &&
        callback &&
        ts.isArrowFunction(callback) &&
        callback.parameters[0] &&
        ts.isIdentifier(callback.parameters[0].name) &&
        resolveSource(file, imported.arguments[0].text, exportedModules)
      ) {
        const namespace = callback.parameters[0].name.text;
        function member(child) {
          if (
            ts.isPropertyAccessExpression(child) &&
            ts.isIdentifier(child.expression) &&
            child.expression.text === namespace
          )
            names.add(child.name.text);
          ts.forEachChild(child, member);
        }
        member(callback.body);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return [...names];
}
