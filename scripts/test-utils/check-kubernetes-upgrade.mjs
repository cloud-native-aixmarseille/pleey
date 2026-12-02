import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
const namespace = "pleey-upgrade";
// Last implementation before the workspace/chart cutover, including its locked chart dependencies.
const previousRevision = "e2b635a23e219b30104c37c28d2db4347e7111e3";
const run = (binary, args, options = {}) =>
  execFileSync(binary, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    ...options,
  });
const kubectl = (args, options) => run("kubectl", ["-n", namespace, ...args], options);
const get = (resource, from = namespace) => JSON.parse(run("kubectl", ["-n", from, "get", resource, "-o", "json"]));
const apply = (resource) => kubectl(["apply", "-f", "-"], { input: JSON.stringify(resource) });
const secret = (name, data) => apply({ apiVersion: "v1", kind: "Secret", metadata: { name }, data });
const historical = join(directory, "previous");
mkdirSync(historical, { recursive: true });
try {
  run("git", ["cat-file", "-e", `${previousRevision}^{commit}`]);
} catch {
  run("git", ["fetch", "--no-tags", "--depth=1", "origin", previousRevision]);
}
const sourceArchive = join(directory, "previous-chart.tar");
run("git", ["archive", "--output", sourceArchive, previousRevision, "charts/application"]);
run("tar", ["-xf", sourceArchive, "-C", historical]);
const previous = join(historical, "charts/application");
run("helm", ["repo", "add", "cloudnative-pg", "https://cloudnative-pg.github.io/charts"]);
run("helm", ["repo", "add", "bokysan", "https://bokysan.github.io/docker-postfix/"]);
for (const path of [join(previous, "charts/backend"), previous]) run("helm", ["dependency", "build", path]);
apply({
  apiVersion: "v1",
  kind: "Namespace",
  metadata: {
    name: namespace,
    labels: {
      "pod-security.kubernetes.io/enforce": "restricted",
      "pod-security.kubernetes.io/enforce-version": "v1.37",
      "pleey.io/gateway-access": "true",
    },
  },
});
for (const name of ["pleey-runtime", "pleey-postgresql-bootstrap", "candidate-pulls"]) {
  try {
    const source = get(`secret/${name}`, "pleey");
    apply({ apiVersion: "v1", kind: "Secret", metadata: { name }, type: source.type, data: source.data });
  } catch (error) {
    if (name !== "candidate-pulls") throw error;
  }
}
const oldValues = {
  backend: {
    replicaCount: 0,
    migrationJob: { enabled: false },
    smtp: { enabled: false },
    auth: { existingSecret: { name: "pleey-runtime", jwtSecretKey: "JWT_SECRET" } },
    captcha: { existingSecret: { name: "pleey-runtime", key: "CAP_SECRET" } },
    valkey: {
      enabled: false,
      provider: "external",
      external: { existingSecret: { name: "pleey-runtime", key: "VALKEY_URL" } },
    },
    database: {
      cloudnativepg: { clusterName: "pleey-previous-postgresql", annotations: { "helm.sh/resource-policy": "keep" } },
    },
    media: {
      endpoint: "https://storage.example.com",
      bucket: "pleey-media",
      publicBaseUrl: "https://storage.example.com/pleey-media",
      existingSecret: { name: "pleey-runtime" },
    },
    passwordRecovery: {
      frontendUrl: "https://upgrade.pleey.test",
      smtp: { host: "mailpit.pleey.svc.cluster.local", from: "noreply@pleey.test" },
    },
  },
  frontend: { enabled: false },
  networkPolicy: { enabled: false },
  tests: { enabled: false },
};
const oldFile = join(directory, "previous-values.json");
writeFileSync(oldFile, JSON.stringify(oldValues));
// The installed operator owns its CRDs. The historical chart bundles older
// definitions that must not replace the operator's schema during this fixture.
run(
  "helm",
  ["install", "pleey", previous, "-n", namespace, "-f", oldFile, "--skip-crds", "--wait", "--timeout", "5m"],
  { stdio: "inherit" },
);
kubectl(["wait", "cluster/pleey-previous-postgresql", "--for=condition=Ready", "--timeout=180s"]);
const originalCluster = get("cluster/pleey-previous-postgresql");
const originalPrimary = originalCluster.status.currentPrimary;
const originalClaims = get("pvc").items.map((item) => [item.metadata.name, item.metadata.uid]);
const originalDatabase = get("secret/pleey-previous-postgresql-app").data;
secret("upgrade-source", { DATABASE_URL: originalDatabase.uri });
secret("pleey-test-ca", { "ca.crt": get("secret/pleey-previous-postgresql-ca").data["ca.crt"] });

function fixture(name, environment, command, source = "fixture-seed") {
  const definition = get(`job/${source}`, "pleey");
  const pod = definition.spec.template;
  const labels = { "app.kubernetes.io/instance": "pleey", "app.kubernetes.io/name": "backend-migrate" };
  pod.metadata = { labels };
  pod.spec.containers[0].env = environment;
  pod.spec.containers[0].command = command;
  apply({
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: { name },
    spec: {
      backoffLimit: 0,
      activeDeadlineSeconds: 240,
      template: pod,
    },
  });
  try {
    kubectl(["wait", `job/${name}`, "--for=condition=Complete", "--timeout=250s"]);
  } finally {
    writeFileSync(join(directory, `${name}.log`), kubectl(["logs", `job/${name}`, "--tail=100"]));
  }
}
const env = (name, value) => ({ name, value });
const databaseEnv = (name) => [
  env("NODE_OPTIONS", ""),
  env("NODE_EXTRA_CA_CERTS", "/etc/pleey/ca-bundle.pem"),
  { name: "DATABASE_URL", valueFrom: { secretKeyRef: { name, key: "DATABASE_URL" } } },
];
// The six historical SQL migrations are unchanged by this cutover. Use them to
// construct real old-schema user/party/score data in the chart-owned PostgreSQL 17 database.
fixture("previous-schema", databaseEnv("upgrade-source"), ["node", "dist/main.js"], "retry-migration");
fixture("previous-data", databaseEnv("upgrade-source"), [
  "node",
  "/workspace/application/backend/src/runtimes/migrate/dist/seed/prisma/seed.js",
]);
const sql = (primary, database, statement) =>
  kubectl(
    ["exec", "-i", primary, "-c", "postgres", "--", "psql", "-X", "-At", "-d", database, "--set", "ON_ERROR_STOP=1"],
    { input: statement },
  );
const fingerprint = `SELECT json_build_object('users',(SELECT count(*) FROM users), 'parties',(SELECT count(*) FROM parties),
  'scores',(SELECT json_agg(row_to_json(s)) FROM (SELECT * FROM scores ORDER BY id) s),
  'migrations',(SELECT json_agg(row_to_json(m)) FROM (SELECT * FROM _prisma_migrations ORDER BY id) m));`;
const before = sql(originalPrimary, "pleeydb", fingerprint);
assert(JSON.parse(before).users >= 2);
const backup = run(
  "kubectl",
  ["-n", namespace, "exec", originalPrimary, "-c", "postgres", "--", "pg_dump", "-Fc", "-d", "pleeydb"],
  { encoding: null },
);
writeFileSync(join(directory, "previous.dump"), backup, { mode: 0o600 });

const values = JSON.parse(readFileSync(join(directory, "values.json"), "utf8"));
values.postgresql = { enabled: true };
values.valkey = { enabled: false };
values.seaweedfs = { enabled: false };
values["frontend-web"].enabled = false;
values.backend.roles.http.enabled = false;
values.backend.roles.migrate.enabled = false;
values.routing = { enabled: false, media: { enabled: false } };
values.backend.config.caBundleSecret = { name: "pleey-test-ca", key: "ca.crt" };
const valuesFile = join(directory, "upgrade-values.json");
function upgrade() {
  writeFileSync(valuesFile, JSON.stringify(values));
  run(
    "helm",
    [
      "upgrade",
      "pleey",
      archive,
      "-n",
      namespace,
      "--reset-values",
      "-f",
      valuesFile,
      "--wait",
      "--wait-for-jobs",
      "--timeout",
      "5m",
    ],
    { stdio: "inherit" },
  );
}
upgrade();
assert.equal(get("cluster/pleey-previous-postgresql").metadata.uid, originalCluster.metadata.uid);
for (const [name, uid] of originalClaims) assert.equal(get(`pvc/${name}`).metadata.uid, uid);
kubectl(["wait", "cluster/pleey-postgresql", "--for=condition=Ready", "--timeout=180s"]);
const primary = get("cluster/pleey-postgresql").status.currentPrimary;
kubectl(
  [
    "exec",
    "-i",
    primary,
    "-c",
    "postgres",
    "--",
    "pg_restore",
    "--exit-on-error",
    "--no-owner",
    "--no-privileges",
    "--role=pleey",
    "-d",
    "pleey",
  ],
  { input: backup },
);
assert.equal(sql(primary, "pleey", fingerprint), before);
const runtime = get("secret/pleey-runtime").data;
const uri = new URL(Buffer.from(runtime.DATABASE_URL, "base64").toString());
uri.hostname = "pleey-postgresql-rw";
uri.pathname = "/pleey";
runtime.DATABASE_URL = Buffer.from(uri.href).toString("base64");
secret("pleey-runtime", runtime);
secret("pleey-test-ca", { "ca.crt": get("secret/pleey-postgresql-ca").data["ca.crt"] });
values.backend.roles.migrate.enabled = true;
values.backend.config.secretRevision = "previous-chart-restored";
upgrade();
fixture(
  "previous-schema-compatible",
  databaseEnv("pleey-runtime"),
  [
    "node",
    "-e",
    `
  const load = require('node:module').createRequire(require.resolve('@pleey/backend-http/runtime'));
  const {DatabaseReadiness}=load('@pleey/backend-database/readiness');
  const {readBundledMigrations}=load('@pleey/backend-database/migrations');
  new DatabaseReadiness().wait({connectionString:process.env.DATABASE_URL,timeoutMs:10000,expectedMigrations:readBundledMigrations()});
`,
  ],
  "reject-uncommitted-schema",
);
assert.equal(sql(primary, "pleey", fingerprint), before);
assert.equal(get("cluster/pleey-previous-postgresql").metadata.uid, originalCluster.metadata.uid);
console.log(
  "Previous chart ownership and PostgreSQL 17-to-19 logical restore passed with unchanged users, parties, scores and migration history.",
);
