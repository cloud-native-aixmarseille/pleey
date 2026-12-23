import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { walkFiles } from "./shared/ts-analysis-harness.mjs";

// dependency-cruiser resolves literal edges. Refuse unresolvable loader expressions
// in application sources so dynamic imports cannot bypass its package rules.
export function checkStaticModuleLoading(filename, content) {
  const source = ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true);
  const violations = [];
  function visit(node) {
    if (
      (ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === "createRequire") ||
      (ts.isBindingElement(node) && node.propertyName?.getText(source) === "createRequire") ||
      (ts.isPropertyAccessExpression(node) &&
        (node.name.text === "createRequire" ||
          (["globalThis", "window", "global"].includes(node.expression.getText(source)) &&
            ["eval", "Function", "require"].includes(node.name.text)))) ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        ["createRequire", "eval", "Function", "require"].includes(node.argumentExpression.text))
    ) {
      violations.push(`${filename}: runtime-created module loaders are not allowed in application sources`);
    }
    if (
      ts.isIdentifier(node) &&
      node.text === "require" &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) &&
      !((ts.isMethodDeclaration(node.parent) || ts.isMethodSignature(node.parent)) && node.parent.name === node)
    ) {
      const directRequire =
        node.text === "require" &&
        ((ts.isCallExpression(node.parent) && node.parent.expression === node) ||
          (ts.isPropertyAccessExpression(node.parent) &&
            node.parent.expression === node &&
            node.parent.name.text === "resolve" &&
            ts.isCallExpression(node.parent.parent) &&
            node.parent.parent.expression === node.parent));
      if (!directRequire)
        violations.push(`${filename}: module loader aliases and runtime-generated code are not allowed`);
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      const isLoader =
        expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(expression) && expression.text === "require") ||
        (ts.isPropertyAccessExpression(expression) &&
          expression.name.text === "resolve" &&
          ["require", "import.meta"].includes(expression.expression.getText(source)));
      if (isLoader && (node.arguments.length !== 1 || !ts.isStringLiteralLike(node.arguments[0]))) {
        violations.push(
          `${filename}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: module loading requires a literal specifier`,
        );
      }
      if (
        (ts.isIdentifier(expression) && ["eval", "Function", "createRequire"].includes(expression.text)) ||
        (ts.isPropertyAccessExpression(expression) && expression.name.text === "createRequire")
      ) {
        violations.push(`${filename}: runtime-created module loaders are not allowed in application sources`);
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Function") {
      violations.push(`${filename}: runtime-generated code is not allowed in application sources`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const roots = [
    "application/backend/src/modules",
    "application/backend/src/platform",
    "application/backend/src/runtimes",
    "docker/images",
    "application/frontend/src",
    "application/domain",
    "application/upgrade",
  ];
  const violations = roots.flatMap((root) =>
    walkFiles(root, {
      extensions: [".ts", ".tsx", ".js", ".jsx", ".cjs", ".mjs"],
      ignoredDirectories: ["node_modules", "dist", "coverage", "generated", "playwright-report", "test-results"],
    }).flatMap((file) => checkStaticModuleLoading(file, readFileSync(file, "utf8"))),
  );
  if (violations.length) {
    process.stderr.write(`${violations.join("\n")}\n`);
    process.exitCode = 1;
  }
}
