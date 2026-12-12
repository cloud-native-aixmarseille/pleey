import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
const namespace = "pleey-upgrade";
// Merged Phase 01 release: the previous chart and unchanged six-migration application schema.
const previousRevision = "9a65767327920b18d1c530fb2de946ba67c2312c";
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
run("helm", ["repo", "add", "valkey", "https://valkey.io/valkey-helm/"]);
run("helm", ["repo", "add", "seaweedfs", "https://seaweedfs.github.io/seaweedfs/helm"]);
run("helm", ["dependency", "build", previous]);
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
for (const name of ["pleey-runtime", "pleey-postgresql-bootstrap", "pleey-storage", "candidate-pulls"]) {
  try {
    const source = get(`secret/${name}`, "pleey");
    apply({ apiVersion: "v1", kind: "Secret", metadata: { name }, type: source.type, data: source.data });
  } catch (error) {
    if (name !== "candidate-pulls") throw error;
  }
}
const oldValues = {
  backend: { roles: { http: { enabled: false }, migrate: { enabled: false } }, tests: { enabled: false } },
  "frontend-web": { enabled: false },
  postgresql: { fullnameOverride: "pleey-previous-postgresql" },
  valkey: { enabled: false },
  seaweedfs: { enabled: false },
  routing: { enabled: false, media: { enabled: false } },
  networkPolicy: { enabled: false },
};
const oldFile = join(directory, "previous-values.json");
writeFileSync(oldFile, JSON.stringify(oldValues));
// Shared CRDs remain owned by the separately installed prerequisites.
run(
  "helm",
  ["install", "pleey", previous, "-n", namespace, "-f", oldFile, "--skip-crds", "--wait", "--timeout", "5m"],
  { stdio: "inherit" },
);
kubectl(["wait", "cluster/pleey-previous-postgresql", "--for=condition=Ready", "--timeout=180s"]);
const originalCluster = get("cluster/pleey-previous-postgresql");
const originalPrimary = originalCluster.status.currentPrimary;
const originalClaims = get("pvc").items.map((item) => [item.metadata.name, item.metadata.uid]);
// The fixture explicitly provisions its bootstrap credentials; CloudNativePG does not create an app Secret.
const sourceUrl = new URL(Buffer.from(get("secret/pleey-runtime").data.DATABASE_URL, "base64").toString());
sourceUrl.hostname = "pleey-previous-postgresql-rw";
sourceUrl.pathname = "/pleey";
secret("upgrade-source", { DATABASE_URL: Buffer.from(sourceUrl.href).toString("base64") });
secret("pleey-test-ca", { "ca.crt": get("secret/pleey-previous-postgresql-ca").data["ca.crt"] });

function fixture(name, environment, command, source = "fixture-seed") {
  const definition = get(`job/${source}`, "pleey");
  const pod = definition.spec.template;
  const labels = { "app.kubernetes.io/instance": "pleey", "app.kubernetes.io/name": "upgrade" };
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
// Use the shipped SQL and its real checksums to construct prior-release state.
fixture("previous-schema-and-data", databaseEnv("upgrade-source"), [
  "node",
  "-e",
  `
  const {createRequire} = require('node:module');
  const {readFileSync} = require('node:fs');
  const {join, dirname} = require('node:path');
  const load = createRequire('/workspace/application/backend/src/platform/database/package.json');
  const {Pool} = load('pg');
  const upgrade = createRequire('/workspace/application/upgrade/package.json');
  const {readPreviousMigrationCatalog, previousMigrationDirectory} = upgrade('@pleey/upgrade/migrations');
  const pool = new Pool({connectionString:process.env.DATABASE_URL,max:1});
  (async () => {
    await pool.query('CREATE TABLE _prisma_migrations (migration_name TEXT, checksum TEXT, finished_at TIMESTAMPTZ, rolled_back_at TIMESTAMPTZ)');
    for (const migration of readPreviousMigrationCatalog()) {
      await pool.query(readFileSync(join(previousMigrationDirectory, migration.name, 'migration.sql'), 'utf8'));
      await pool.query('INSERT INTO _prisma_migrations VALUES ($1,$2,now(),NULL)', [migration.name,migration.checksum]);
    }
    await pool.query(${JSON.stringify(readFileSync(new URL("./previous-installation.sql", import.meta.url), "utf8"))});
  })().finally(() => pool.end());
`,
]);
const sql = (primary, database, statement) =>
  kubectl(
    ["exec", "-i", primary, "-c", "postgres", "--", "psql", "-X", "-At", "-d", database, "--set", "ON_ERROR_STOP=1"],
    { input: statement },
  );
const fingerprint = `SELECT json_build_object('users',(SELECT count(*) FROM users), 'parties',(SELECT count(*) FROM parties),
  'scores',(SELECT json_agg(row_to_json(s)) FROM (SELECT id, party_id, points, context FROM scores ORDER BY id) s),
  'migrations',(SELECT json_agg(row_to_json(m)) FROM (SELECT * FROM _prisma_migrations ORDER BY migration_name) m));`;
const before = sql(originalPrimary, "pleey", fingerprint);
assert(JSON.parse(before).users >= 2);
const backup = run(
  "kubectl",
  ["-n", namespace, "exec", originalPrimary, "-c", "postgres", "--", "pg_dump", "-Fc", "-d", "pleey"],
  { encoding: null },
);
writeFileSync(join(directory, "previous.dump"), backup, { mode: 0o600 });

const values = JSON.parse(readFileSync(join(directory, "values.json"), "utf8"));
values.postgresql = { enabled: true };
values.valkey = { enabled: false };
values.seaweedfs = { enabled: true };
values["frontend-web"].enabled = false;
for (const role of ["http", "realtime", "worker", "bundle"]) values.backend.roles[role].enabled = false;
values.backend.roles.upgrade.enabled = false;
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
values.backend.roles.upgrade.enabled = true;
values.backend.config.environment.PLEEY_CAPABILITY_MEDIA = "false";
values.backend.config.environment.PLEEY_CAPABILITY_IMPORTS = "false";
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
  const {createDatabase}=load('@pleey/backend-database/runtime');
  const database = createDatabase({connectionString:process.env.DATABASE_URL,maxConnections:1,connectionTimeoutMs:2000,statementTimeoutMs:5000});
  new DatabaseReadiness(database).wait({timeoutMs:10000}).finally(() => database.$client.end());
`,
  ],
  "reject-uncommitted-schema",
);
assert.equal(sql(primary, "pleey", fingerprint), before);
const imported = JSON.parse(
  sql(
    primary,
    "pleey",
    `SELECT json_build_object(
 'accounts',(SELECT count(*) FROM auth_accounts WHERE password IS NOT NULL AND password NOT LIKE '$2%'),
 'sessions',(SELECT count(*) FROM auth_sessions),
 'participants',(SELECT count(*) FROM party_participants),
 'private',(SELECT is_private AND password_reset_required AND password_hash IS NULL FROM parties WHERE pin='123456'));`,
  ),
);
assert.deepEqual(imported, { accounts: 2, sessions: 0, participants: 2, private: true });
fixture(
  "converted-media-readable",
  [
    ...databaseEnv("pleey-runtime"),
    ...["FILE_STORAGE_S3_ACCESS_KEY_ID", "FILE_STORAGE_S3_SECRET_ACCESS_KEY"].map((name) => ({
      name,
      valueFrom: { secretKeyRef: { name: "pleey-runtime", key: name } },
    })),
  ],
  [
    "node",
    "-e",
    `
const assert = require('node:assert/strict');
const load = require('node:module').createRequire('/workspace/application/upgrade/package.json');
const {createDatabase} = load('@pleey/backend-database/runtime');
const {createFileStorage, FileStorageProvider} = load('@pleey/backend-file-storage/infrastructure');
const {FileReference} = load('@pleey/backend-file-storage/contracts');
const database = createDatabase({connectionString:process.env.DATABASE_URL,maxConnections:1,connectionTimeoutMs:2000,statementTimeoutMs:5000});
(async () => {
  const {rows:[asset]} = await database.$client.query("SELECT a.*, f.sha256 FROM questions q JOIN media_assets a ON a.id=q.media_asset_id JOIN staged_files f ON f.reference=a.object_key WHERE q.id='00000000-0000-4000-8000-000000000011'");
  assert.equal(asset.mime_type, 'image/webp'); assert.equal(asset.width, 4); assert.equal(asset.height, 4);
  const files = await createFileStorage({provider:FileStorageProvider.S3,timeoutMs:10000,endpoint:'http://pleey-seaweedfs-s3:8333',publicEndpoint:'http://pleey-seaweedfs-s3:8333',region:'us-east-1',bucket:'pleey-media',accessKeyId:process.env.FILE_STORAGE_S3_ACCESS_KEY_ID,secretAccessKey:process.env.FILE_STORAGE_S3_SECRET_ACCESS_KEY,virtualHostStyle:false});
  const chunks = []; for await (const chunk of files.read(new FileReference(asset.object_key))) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  assert.equal(bytes.length, asset.byte_size);
  assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'), asset.sha256);
  assert.equal((await database.$client.query('SELECT count(*) FROM media')).rows[0].count, '0');
})().finally(() => database.$client.end());
`,
  ],
);
assert.equal(get("cluster/pleey-previous-postgresql").metadata.uid, originalCluster.metadata.uid);
console.log(
  "Previous chart ownership, logical restore and native schema import passed with retained users, parties, scores and provenance; old credentials and sessions are retired.",
);
// This namespace belongs only to the completed upgrade rehearsal. Release its
// databases and storage before later scenarios need rollout/surge capacity.
kubectl(["delete", "namespace", namespace, "--wait=true", "--timeout=180s"]);
