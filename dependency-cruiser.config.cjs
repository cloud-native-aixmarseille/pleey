const { readFileSync, readdirSync, existsSync } = require("node:fs");

const packages = [
  ...require("./scripts/shared/backend-workspaces.cjs")
    .backendWorkspaces(process.cwd())
    .map(({ directory }) => directory),
  ...(existsSync("docker/images")
    ? readdirSync("docker/images")
        .map((name) => `docker/images/${name}`)
        .filter((directory) => existsSync(`${directory}/package.json`))
    : []),
  "application/frontend",
  "application/domain",
  "application/upgrade",
  "e2e",
  ".github/actions/determine-pr-checks",
];

const manifests = new Map(
  packages.map((directory) => [directory, JSON.parse(readFileSync(`${directory}/package.json`, "utf8"))]),
);
const packageSourcePath = `^(?:${packages.map((directory) => `${directory.replaceAll(".", "\\.")}/src/`).join("|")})`;

const declaredWorkspaceImports = packages.flatMap((source) => {
  const manifest = manifests.get(source);
  const declared = {
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
  };
  return packages
    .filter((target) => target !== source && !Object.hasOwn(declared, manifests.get(target).name))
    .map((target) => ({
      name: `declared-workspace-dependency:${source}:${target}`,
      severity: "error",
      from: { path: `^${source}/` },
      to: { path: `^${target}/` },
    }));
});

const workspaceImports = packages.flatMap((source) =>
  packages
    .filter((target) => target !== source)
    .map((target) => ({
      name: `public-package-imports:${source}:${target}`,
      severity: "error",
      comment: "Use a declared workspace dependency and its public exports, including in tests.",
      from: { path: `^${source}/` },
      to: {
        path: `^${target}/`,
        dependencyTypes: ["local", "localmodule", "aliased-tsconfig", "aliased-webpack", "aliased-subpath-import"],
      },
    })),
);

// An explicit package DAG also rejects cycles that do not form a file-level cycle.
// New backend packages must be placed after their dependencies during architecture review.
const backendOrder = [
  "configuration",
  "primitives",
  "capabilities",
  "database",
  "file-storage",
  "jobs",
  "telemetry",
  "media",
  "themes",
  "identity",
  "workspaces",
  "games",
  "parties",
  "bootstrap",
  "admin",
  "http",
  "realtime",
  "worker",
  "coordination",
  "fleet-control",
].map((name) => `@pleey/backend-${name}`);
const backendPackages = packages.filter((directory) => directory.startsWith("application/backend/"));
for (const directory of backendPackages) {
  if (!backendOrder.includes(manifests.get(directory).name)) {
    throw new Error(`Define the dependency direction for ${directory} before adding it to the workspace.`);
  }
}
const backendDependencyDirections = backendPackages.flatMap((source) =>
  backendPackages
    .filter(
      (target) => backendOrder.indexOf(manifests.get(target).name) > backendOrder.indexOf(manifests.get(source).name),
    )
    .map((target) => ({
      name: `backend-package-dependency-direction:${source}:${target}`,
      severity: "error",
      from: { path: `^${source}/` },
      to: { path: `^${target}/` },
    })),
);

module.exports = {
  forbidden: [
    {
      name: "media-cannot-import-consumer-business",
      severity: "error",
      comment:
        "Media consumes owner-supplied requirements and opaque references; it never implements question, theme or party rules.",
      from: {
        path: "^application/backend/src/modules/media/src/|^application/frontend/src/(?:(?:domains|application|infrastructure)/media/|presentation/shared/media/)",
        pathNot: "\\.(?:spec|test)\\.|/test-utils/",
      },
      to: {
        path: "^application/domain/src/(?:game|theme|party)/|^application/backend/src/modules/(?:games|themes|parties|workspaces|identity)/|^application/frontend/src/(?:domains|application|infrastructure|presentation)/(?:game|theme|party|workspace)/",
      },
    },
    {
      name: "core-cannot-import-native-integrations",
      severity: "error",
      comment:
        "Core decisions use plain facts and ports, including when evaluated inside an adapter-owned transaction.",
      from: { path: "/src/(?:domains?|application)/", pathNot: "\\.(?:spec|test)\\." },
      to: {
        path: "(?:^|/)node_modules/(?:drizzle-orm|pg|pg-boss|better-auth|@better-auth/[^/]+|@colyseus/[^/]+|colyseus|@temporalio/[^/]+|@kubernetes/client-node|opendal|sharp|ioredis|redis|xstate|@xstate/[^/]+|@apollo/client|@aws-sdk/[^/]+|@nestjs/(?!common(?:/|$))[^/]+)(?:/|$)|^application/backend/src/platform/database/src/",
      },
    },
    {
      name: "application-cannot-import-upgrade",
      severity: "error",
      from: { path: "^application/(backend|frontend|domain)/" },
      to: { path: "^application/upgrade/" },
    },
    {
      name: "upgrade-cannot-import-serving-entrypoints",
      severity: "error",
      from: { path: "^application/upgrade/" },
      to: { path: "^application/backend/src/runtimes/[^/]+/src/(?:exports/)?(?:main|runtime)\\.ts$" },
    },
    ...workspaceImports,
    ...declaredWorkspaceImports,
    ...backendDependencyDirections,
    ...packages
      .filter((directory) => directory.startsWith("application/backend/src/modules/"))
      .map((directory) => ({
        name: `peer-module-public-api:${directory}`,
        severity: "error",
        from: { path: `^${directory}/src/`, pathNot: String.raw`\.(?:spec|test)\.|/test-utils/|/exports/testing\.` },
        to: {
          path: String.raw`^application/backend/src/modules/[^/]+/src/exports/(?:domain|application|infrastructure)\.ts$`,
          pathNot: `^${directory}/`,
        },
      })),
    {
      name: "platform-cannot-import-business-or-runtimes",
      severity: "error",
      from: { path: "^application/backend/src/platform/" },
      to: { path: "^application/backend/src/(modules|runtimes)/" },
    },
    {
      name: "application-cannot-import-image-recipes",
      severity: "error",
      from: { path: "^application/" },
      to: { path: "^docker/images/" },
    },
    { name: "resolvable-imports", severity: "error", from: {}, to: { couldNotResolve: true } },
    {
      name: "declared-dependencies",
      severity: "error",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },
    { name: "acyclic-imports", severity: "error", from: {}, to: { circular: true } },
    {
      name: "modules-cannot-import-runtimes",
      severity: "error",
      from: { path: "^application/backend/src/modules/" },
      to: { path: "^application/backend/src/runtimes/" },
    },
    {
      name: "roles-cannot-import-peer-roles",
      severity: "error",
      from: { path: "^application/backend/src/runtimes/([^/]+)/" },
      to: { path: "^application/backend/src/runtimes/(?!$1/)" },
    },
    {
      name: "frontend-cannot-import-backend",
      severity: "error",
      from: { path: "^application/frontend/" },
      to: { path: "^application/backend/" },
    },
    {
      name: "backend-cannot-import-frontend",
      severity: "error",
      from: { path: "^application/backend/" },
      to: { path: "^application/frontend/" },
    },
    {
      name: "domain-is-browser-and-server-neutral",
      severity: "error",
      from: { path: "^application/domain/", pathNot: "/(?:dist|node_modules)/|tsconfig" },
      to: { pathNot: "^application/domain/" },
    },
    {
      name: "domain-dependency-direction",
      severity: "error",
      from: { path: "/src/domains?/", pathNot: "\\.(?:test|spec)\\." },
      to: {
        path: "/src/(?:exports/)?(?:application|api|infrastructure|persistence|presentation|composition|configuration)(?:/|\\.)|/src/exports/configuration\\.",
      },
    },
    {
      name: "application-dependency-direction",
      severity: "error",
      from: { path: "/src/application/", pathNot: "\\.(?:test|spec)\\." },
      to: {
        path: "/src/(?:exports/)?(?:infrastructure|persistence|presentation|composition|configuration)(?:/|\\.)|/src/exports/configuration\\.",
      },
    },
    {
      name: "production-cannot-import-test-support",
      severity: "error",
      from: { path: packageSourcePath, pathNot: "\\.(?:spec|test)\\.|/test-utils/|/exports/testing\\." },
      to: { path: "\\.(?:spec|test)\\.|/test-utils/|/exports/testing\\." },
    },
    {
      name: "production-needs-runtime-dependencies",
      severity: "error",
      from: { path: packageSourcePath, pathNot: "\\.(?:spec|test)\\.|/test-utils/|/exports/testing\\." },
      to: { dependencyTypes: ["npm-dev"], preCompilationOnly: false },
    },
  ],
  options: {
    exclude: "(^|/)(dist|coverage|generated|playwright-report|test-results)/",
    doNotFollow: { path: "(^|/)node_modules/" },
    tsPreCompilationDeps: "specify",
    tsConfig: { fileName: "tsconfig.architecture.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["pleey-source", "import", "require", "node", "default"],
    },
  },
};
