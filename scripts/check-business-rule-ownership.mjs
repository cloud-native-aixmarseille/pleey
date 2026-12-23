import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { walkFiles } from "./shared/ts-analysis-harness.mjs";

// Responsibility review remains necessary. This guard checks declared owners,
// not the meaning of arbitrary branches or SQL expressions.
export function checkBusinessRuleOwnership(filename, content) {
  const path = filename.replaceAll("\\", "/");
  if (/\.(?:spec|test)\.[cm]?[jt]sx?$|\/test-utils\//.test(path)) return [];
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const violations = [];
  const inDomain = /\/src\/domains?\//.test(path) || /(?:^|\/)application\/domain\/src\//.test(path);
  const inApplication = /\/src\/application\//.test(path);
  const inPlatform = /application\/backend\/src\/platform\//.test(path);
  const inRuntime = /application\/backend\/src\/runtimes\//.test(path);
  const protectedFacts = new Set(
    inRuntime
      ? ["scoringExcluded", "totalScore", "correctStages", "points", "outcome"]
      : inPlatform
        ? ["questionReadingTimeSeconds"]
        : [],
  );
  const protectedBindings = new Set();
  function containsProtectedFact(node) {
    if (ts.isIdentifier(node) && protectedBindings.has(node.text)) return true;
    if (ts.isPropertyAccessExpression(node) && protectedFacts.has(node.name.text)) return true;
    if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      protectedFacts.has(node.argumentExpression.text)
    )
      return true;
    return ts.forEachChild(node, containsProtectedFact) ?? false;
  }
  function collectBindings(node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isObjectBindingPattern(node.name)) {
        for (const binding of node.name.elements) {
          if (ts.isIdentifier(binding.name) && protectedFacts.has(binding.propertyName?.text ?? binding.name.text))
            protectedBindings.add(binding.name.text);
        }
      } else if (
        ts.isIdentifier(node.name) &&
        ((ts.isIdentifier(node.initializer) && protectedBindings.has(node.initializer.text)) ||
          (ts.isPropertyAccessExpression(node.initializer) && protectedFacts.has(node.initializer.name.text)) ||
          (ts.isElementAccessExpression(node.initializer) &&
            ts.isStringLiteralLike(node.initializer.argumentExpression) &&
            protectedFacts.has(node.initializer.argumentExpression.text)))
      ) {
        protectedBindings.add(node.name.text);
      }
    }
    ts.forEachChild(node, collectBindings);
  }
  collectBindings(source);
  function report(node, message) {
    violations.push(`${path}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`);
  }
  function visit(node) {
    // Transport may copy facts and apply representation defaults, but not derive business results.
    const calculation =
      ts.isConditionalExpression(node) ||
      ts.isIfStatement(node) ||
      ts.isSwitchStatement(node) ||
      ts.isPostfixUnaryExpression(node) ||
      ts.isPrefixUnaryExpression(node) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken &&
        node.operatorToken.kind !== ts.SyntaxKind.EqualsToken);
    if (
      calculation &&
      containsProtectedFact(ts.isIfStatement(node) || ts.isSwitchStatement(node) ? node.expression : node)
    ) {
      report(node, "Business fact calculations belong to their owning domain policy; adapters map its result");
    }
    if (
      inPlatform &&
      ts.isImportDeclaration(node) &&
      node.moduleSpecifier.text === "@pleey/domain/party" &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      for (const binding of node.importClause.namedBindings.elements) {
        if (
          ["PartySettingsPolicy", "DEFAULT_PARTY_SETTINGS", "PARTY_READING_TIME_LIMITS"].includes(
            binding.propertyName?.text ?? binding.name.text,
          )
        )
          report(binding, "Product settings belong to the party owner, not the database/platform");
      }
    }
    const namedFunction =
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer) ||
        ts.isClassExpression(node.initializer));
    if (
      (ts.isClassDeclaration(node) || ts.isClassExpression(node) || ts.isFunctionDeclaration(node) || namedFunction) &&
      node.name
    ) {
      const name = node.name.text;
      if ((name.endsWith("Policy") && !inDomain) || (name.endsWith("UseCase") && !inApplication)) {
        const owner = name.endsWith("Policy") ? "domain" : "application";
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        violations.push(
          `${path}:${line}: ${name} belongs in ${owner}; move its responsibility, do not rename it to bypass the boundary`,
        );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const violations = walkFiles("application", {
    extensions: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
    ignoredDirectories: ["node_modules", "dist", "coverage", "generated", "playwright-report", "test-results"],
  }).flatMap((file) => checkBusinessRuleOwnership(file, readFileSync(file, "utf8")));
  if (violations.length) {
    process.stderr.write(`${violations.join("\n")}\n`);
    process.exitCode = 1;
  }
}
