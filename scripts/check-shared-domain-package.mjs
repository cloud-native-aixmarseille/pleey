import fs from "node:fs";
import path from "node:path";

const workspaceRoot = path.resolve(import.meta.dirname, "..");

const EXPECTED_EXPORT_ENTRIES = [
  ".",
  "./capabilities",
  "./errors",
  "./game",
  "./identifier",
  "./identity",
  "./i18n",
  "./media",
  "./organization",
  "./package.json",
  "./pagination",
  "./party",
  "./permissions",
  "./processing",
  "./project",
  "./theme",
].sort();

const EXPECTED_PACKAGE_FILES = ["README.md", "dist/**"].sort();

const SUPERSEDED_APPLICATION_CONTRACTS = [
  "application/backend/src/modules/games/src/domain/entities/game.ts",
  "application/backend/src/modules/parties/src/domain/enums/party-role.enum.ts",
  "application/backend/src/modules/parties/src/domain/enums/party-status.enum.ts",
  "application/backend/src/modules/parties/src/domain/enums/party-player-kind.enum.ts",
  "application/backend/src/modules/parties/src/domain/player/entities/party-player-identity.ts",
  "application/backend/src/modules/parties/src/domain/shared/entities/party-action.ts",
  "application/backend/src/modules/parties/src/domain/shared/entities/party-settings.ts",
  "application/backend/src/modules/parties/src/domain/shared/entities/party-stage.ts",
  "application/backend/src/modules/parties/src/domain/shared/entities/party.ts",
  "application/backend/src/modules/parties/src/domain/host/value-objects/host-party-permissions.ts",
  "application/backend/src/modules/games/src/domain/types/shared/entities/game-type.ts",
  "application/backend/src/modules/identity/src/domain/enums/captcha-action.enum.ts",
  "application/backend/src/modules/identity/src/domain/types/auth-token.ts",
  "application/backend/src/modules/workspaces/src/domain/organizations/enums/organization-role.enum.ts",
  "application/backend/src/platform/primitives/src/domain/value-objects/pagination-limits.ts",
  "application/backend/src/modules/themes/src/domain/entities/theme-id.ts",
  "application/backend/src/modules/themes/src/domain/entities/theme-document.ts",
  "application/backend/src/modules/themes/src/domain/value-objects/theme-permissions.ts",
  "application/backend/src/platform/primitives/src/application/services/identifier-parser/identifier-parser.ts",
  "application/backend/src/modules/themes/src/domain/services/curated-theme-palettes.ts",
  "application/backend/src/modules/themes/src/domain/services/cyber-arcade-theme-palette.ts",
  "application/backend/src/modules/themes/src/domain/services/solar-grid-theme-palette.ts",
  "application/frontend/src/domains/game/entities/game.ts",
  "application/frontend/src/domains/game/party/shared/entities/party-action.ts",
  "application/frontend/src/domains/game/party/shared/entities/party-role.ts",
  "application/frontend/src/domains/game/party/shared/entities/party-settings.ts",
  "application/frontend/src/domains/game/party/shared/entities/party-stage.ts",
  "application/frontend/src/domains/game/party/shared/entities/party-status.ts",
  "application/frontend/src/domains/game/types/shared/game-type.ts",
  "application/frontend/src/domains/identity/entities/auth-session.ts",
  "application/frontend/src/domains/identity/entities/guest.ts",
  "application/frontend/src/domains/organization/value-objects/organization-permissions.ts",
  "application/frontend/src/domains/project/value-objects/project-permissions.ts",
  "application/frontend/src/domains/shared/value-objects/pagination-limits.ts",
  "application/frontend/src/domains/theme/entities/theme-id.ts",
  "application/frontend/src/domains/theme/entities/theme-document.ts",
  "application/frontend/src/domains/theme/value-objects/theme-permissions.ts",
  "application/frontend/src/application/shared/services/identifier-parser/identifier-parser.ts",
  "application/frontend/src/domains/theme/services/curated-theme-palettes.ts",
  "application/frontend/src/domains/theme/services/cyber-arcade-theme-palette.ts",
  "application/frontend/src/domains/theme/services/solar-grid-theme-palette.ts",
];

const FORBIDDEN_IMPORT_RULES = [
  { matcher: "@nestjs/", reason: "NestJS runtime imports must stay application-local." },
  { matcher: "drizzle-orm", reason: "Persistence imports must stay infrastructure-local." },
  { matcher: "drizzle-orm/", reason: "Persistence imports must stay infrastructure-local." },
  { matcher: "better-auth", reason: "Authentication runtime imports must stay infrastructure-local." },
  { matcher: "better-auth/", reason: "Authentication runtime imports must stay infrastructure-local." },
  { matcher: "@colyseus/", reason: "Realtime framework imports must stay transport-local." },
  { matcher: "@apollo/", reason: "Apollo imports must stay transport-local." },
  { matcher: "react", reason: "React imports must stay frontend presentation-local." },
  { matcher: "react-dom", reason: "React DOM imports must stay frontend presentation-local." },
  { matcher: "@mantine/", reason: "Mantine imports must stay frontend presentation-local." },
  { matcher: "inversify", reason: "Composition-framework imports must stay application-local." },
  { matcher: "node:", reason: "Node runtime imports are not allowed in shared domain sources." },
];

function fail(message) {
  throw new Error(message);
}

function resolveExistingPath(candidates, description) {
  const resolved = candidates.find((candidate) => fs.existsSync(candidate));
  if (!resolved) {
    fail(`Unable to locate ${description}. Checked: ${candidates.join(", ")}`);
  }

  return resolved;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function asSortedUnique(values) {
  return [...new Set(values)].sort();
}

function isSameSortedValues(left, right) {
  return JSON.stringify(asSortedUnique(left)) === JSON.stringify(asSortedUnique(right));
}

function resolveSharedPackageRoot() {
  return resolveExistingPath([path.join(workspaceRoot, "application/domain")], "shared domain package root");
}

function checkPackageApiSurface(packageRoot) {
  const packageJsonPath = path.join(packageRoot, "package.json");
  const packageJson = readJson(packageJsonPath);

  if (packageJson.name !== "@pleey/domain") {
    fail(`Unexpected shared package name: ${packageJson.name}`);
  }

  const exportEntries = asSortedUnique(Object.keys(packageJson.exports ?? {}));
  if (!isSameSortedValues(exportEntries, EXPECTED_EXPORT_ENTRIES)) {
    fail(
      `Unexpected shared package exports. Expected ${EXPECTED_EXPORT_ENTRIES.join(", ")}, received ${exportEntries.join(", ")}`,
    );
  }

  const packageFiles = asSortedUnique(packageJson.files ?? []);
  if (!isSameSortedValues(packageFiles, EXPECTED_PACKAGE_FILES)) {
    fail(
      `Unexpected shared package files. Expected ${EXPECTED_PACKAGE_FILES.join(", ")}, received ${packageFiles.join(", ")}`,
    );
  }

  for (const exportName of EXPECTED_EXPORT_ENTRIES) {
    if (exportName === "./package.json") continue;
    const exportEntry = packageJson.exports[exportName];
    for (const condition of ["pleey-source", "types", "default"]) {
      const target = exportEntry?.[condition] ?? (condition === "default" ? exportEntry : null);
      if (typeof target !== "string" || !fs.existsSync(path.join(packageRoot, target))) {
        fail(`Shared package export "${exportName}" has no valid ${condition} target.`);
      }
    }
  }
}

function checkSupersededApplicationContracts(root = workspaceRoot) {
  const repositoryRoot = fs.existsSync(path.join(root, "application")) ? root : null;
  if (!repositoryRoot) return;

  const restoredContracts = SUPERSEDED_APPLICATION_CONTRACTS.filter((file) =>
    fs.existsSync(path.join(repositoryRoot, file)),
  );
  if (restoredContracts.length > 0) {
    fail(
      `Superseded application contracts must remain removed:\n${restoredContracts.map((file) => `- ${file}`).join("\n")}`,
    );
  }
}

function collectPackageSourceFiles(packageRoot) {
  const roots = [path.join(packageRoot, "src"), packageRoot];
  const allowedExtensions = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
  const files = [];

  for (const root of roots) {
    if (!fs.existsSync(root)) {
      continue;
    }

    const stack = [root];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) {
        continue;
      }

      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const absolutePath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "node_modules") {
            continue;
          }
          stack.push(absolutePath);
          continue;
        }

        if (!allowedExtensions.has(path.extname(entry.name))) {
          continue;
        }
        if (absolutePath.includes(`${path.sep}dist${path.sep}`)) {
          continue;
        }
        if (entry.name.startsWith("empty.")) {
          continue;
        }

        files.push(absolutePath);
      }
    }
  }

  return asSortedUnique(files);
}

function extractImportSpecifiers(sourceText) {
  const specifiers = [];
  const fromExpression = /(?:import|export)\s+[^;]*?\sfrom\s+["']([^"']+)["']/g;
  const dynamicImportExpression = /import\s*\(\s*["']([^"']+)["']\s*\)/g;
  const requireExpression = /require\s*\(\s*["']([^"']+)["']\s*\)/g;

  for (const expression of [fromExpression, dynamicImportExpression, requireExpression]) {
    for (const match of sourceText.matchAll(expression)) {
      specifiers.push(match[1]);
    }
  }

  return specifiers;
}

function matchesForbiddenImport(specifier, matcher) {
  if (matcher.endsWith("/")) {
    return specifier.startsWith(matcher);
  }

  return specifier === matcher;
}

function checkSharedSourceImports(packageRoot) {
  const sourceFiles = collectPackageSourceFiles(packageRoot);
  const nonTypeScriptFiles = sourceFiles.filter((filePath) => !filePath.endsWith(".ts") || filePath.endsWith(".d.ts"));
  if (nonTypeScriptFiles.length > 0) {
    fail(
      `Shared domain package source must be TypeScript-only:\n${nonTypeScriptFiles
        .map((filePath) => `- ${path.relative(workspaceRoot, filePath).split(path.sep).join("/")}`)
        .join("\n")}`,
    );
  }

  const violations = [];

  for (const filePath of sourceFiles) {
    const sourceText = fs.readFileSync(filePath, "utf8");
    const importSpecifiers = extractImportSpecifiers(sourceText);
    for (const importSpecifier of importSpecifiers) {
      const violation = FORBIDDEN_IMPORT_RULES.find((rule) => matchesForbiddenImport(importSpecifier, rule.matcher));
      if (!violation) {
        continue;
      }

      violations.push({
        filePath,
        importSpecifier,
        reason: violation.reason,
      });
    }
  }

  if (violations.length > 0) {
    const formattedViolations = violations
      .map((violation) => {
        const relativePath = path.relative(workspaceRoot, violation.filePath).split(path.sep).join("/");
        return `- ${relativePath}: "${violation.importSpecifier}" (${violation.reason})`;
      })
      .join("\n");
    fail(`Forbidden imports detected in shared domain package:\n${formattedViolations}`);
  }
}

function resolveCrossApplicationContractPaths() {
  const graphqlFixturePath = resolveExistingPath(
    [path.join(workspaceRoot, "scripts/fixtures/shared-domain/graphql-theme-document-scalar.json")],
    "GraphQL scalar fixture file",
  );

  return {
    backendSchemaPath: resolveExistingPath(
      [path.join(workspaceRoot, "application/backend/src/runtimes/http/src/schema.gql")],
      "backend GraphQL schema source",
    ),
    frontendCodegenPath: resolveExistingPath(
      [path.join(workspaceRoot, "application/frontend/codegen.ts")],
      "frontend GraphQL codegen configuration",
    ),
    graphqlFixturePath,
  };
}

function checkGraphqlScalarContract(paths) {
  const fixture = readJson(paths.graphqlFixturePath);
  const schemaText = fs.readFileSync(paths.backendSchemaPath, "utf8");
  const codegenText = fs.readFileSync(paths.frontendCodegenPath, "utf8");

  const scalarName = fixture.scalarName;
  const expectedFrontendScalarType = fixture.frontendScalarType;

  if (!scalarName || !expectedFrontendScalarType) {
    fail("GraphQL scalar fixture must define scalarName and frontendScalarType.");
  }

  if (!new RegExp(`^scalar\\s+${scalarName}$`, "m").test(schemaText)) {
    fail(`Backend GraphQL schema is missing scalar "${scalarName}".`);
  }

  const mappingMatch = codegenText.match(new RegExp(`${scalarName}:\\s*['\"]([^'\"]+)['\"]`));
  if (!mappingMatch) {
    fail(`Frontend GraphQL codegen config is missing a scalar mapping for "${scalarName}".`);
  }

  const mappedType = mappingMatch[1];
  if (mappedType !== expectedFrontendScalarType) {
    fail(
      `Frontend GraphQL codegen scalar mapping drift for "${scalarName}": expected "${expectedFrontendScalarType}", received "${mappedType}".`,
    );
  }
}

function checkCrossApplicationContracts(packageRoot) {
  const paths = resolveCrossApplicationContractPaths();
  checkGraphqlScalarContract(paths);
}

function runProject(projectName) {
  const packageRoot = resolveSharedPackageRoot();
  checkPackageApiSurface(packageRoot);
  checkSharedSourceImports(packageRoot);
  checkSupersededApplicationContracts();
  checkCrossApplicationContracts(packageRoot);
}

export {
  checkCrossApplicationContracts,
  checkGraphqlScalarContract,
  checkPackageApiSurface,
  checkSharedSourceImports,
  checkSupersededApplicationContracts,
  resolveSharedPackageRoot,
  runProject,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  runProject(process.argv[2] ?? "local");
}
