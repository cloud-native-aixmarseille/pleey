import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { resolve4 } from "node:dns/promises";
import { closeSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
if (!process.env.KUBECONFIG) throw new Error("An isolated test KUBECONFIG is required.");
const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    ...options,
  });
const kubectl = (args, options) => run("kubectl", ["-n", "pleey", ...args], options);
const json = (args) => JSON.parse(kubectl([...args, "-o", "json"]));
const apply = (resource) => kubectl(["apply", "-f", "-"], { input: JSON.stringify(resource) });
const valuesFile = join(directory, "values.json");
const values = JSON.parse(readFileSync(valuesFile, "utf8"));
const imagePullSecrets = values.backend.imagePullSecrets ?? [];
const image = (role) => process.env[`PLEEY_${role.toUpperCase().replaceAll("-", "_")}_IMAGE`];
const env = (name, value) => ({ name, value });
const secretEnv = (name, secret = "pleey-runtime", key = name) => ({
  name,
  valueFrom: { secretKeyRef: { name: secret, key } },
});
const securityContext = {
  runAsNonRoot: true,
  runAsUser: 1000,
  runAsGroup: 1000,
  fsGroup: 1000,
  seccompProfile: { type: "RuntimeDefault" },
};
const containerSecurity = {
  allowPrivilegeEscalation: false,
  readOnlyRootFilesystem: true,
  capabilities: { drop: ["ALL"] },
};
function upgrade() {
  writeFileSync(valuesFile, JSON.stringify(values));
  run(
    "helm",
    ["upgrade", "pleey", archive, "-n", "pleey", "-f", valuesFile, "--wait", "--wait-for-jobs", "--timeout", "5m"],
    { stdio: "inherit" },
  );
}
function job(
  name,
  role,
  command,
  { environment = [], label = "backend-migrate", spec = {}, mounts = [], volumes = [] } = {},
) {
  apply({
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: { name },
    spec: {
      backoffLimit: 0,
      activeDeadlineSeconds: 240,
      template: {
        metadata: { labels: { "app.kubernetes.io/instance": "pleey", "app.kubernetes.io/name": label } },
        spec: {
          restartPolicy: "Never",
          automountServiceAccountToken: false,
          securityContext,
          imagePullSecrets,
          containers: [
            {
              name: "check",
              image: image(role),
              imagePullPolicy: image(role).includes("@sha256:") ? "IfNotPresent" : "Never",
              command,
              env: [env("NODE_EXTRA_CA_CERTS", "/etc/pleey/ca-bundle.pem"), ...environment],
              securityContext: containerSecurity,
              resources: { requests: { cpu: "100m", memory: "256Mi" }, limits: { cpu: "2", memory: "2Gi" } },
              volumeMounts: [
                { name: "temporary", mountPath: "/tmp" },
                { name: "ca", mountPath: "/etc/pleey", readOnly: true },
                ...mounts,
              ],
            },
          ],
          volumes: [
            { name: "temporary", emptyDir: { sizeLimit: "256Mi" } },
            { name: "ca", secret: { secretName: "pleey-test-ca", items: [{ key: "ca.crt", path: "ca-bundle.pem" }] } },
            ...volumes,
          ],
          ...spec,
        },
      },
    },
  });
  return name;
}
function waitJob(name, condition = "Complete") {
  try {
    kubectl(["wait", `job/${name}`, `--for=condition=${condition}`, "--timeout=250s"]);
  } finally {
    // Fixture credentials never appear in commands or application logs.
    const logs = kubectl(["logs", `job/${name}`, "--all-containers=true", "--tail=100"]);
    writeFileSync(join(directory, `${name}.log`), logs);
  }
  const state = json(["get", `job/${name}`]).status;
  assert(state.conditions.some((item) => item.type === condition && item.status === "True"));
}
const database = json(["get", "cluster/pleey-postgresql"]);
const primary = database.status.currentPrimary;
const sql = (statement, name = "pleey") =>
  kubectl(
    ["exec", "-i", primary, "-c", "postgres", "--", "psql", "-X", "--set", "ON_ERROR_STOP=1", "-At", "-d", name],
    { input: statement },
  );
const credentials = json(["get", "secret/pleey-runtime"]).data;
const databaseUrl = Buffer.from(credentials.DATABASE_URL, "base64").toString();
const ca = Buffer.from(json(["get", "secret/pleey-postgresql-ca"]).data["ca.crt"], "base64").toString();
apply({
  apiVersion: "v1",
  kind: "Secret",
  metadata: { name: "pleey-test-ca" },
  stringData: { "ca.crt": ca + readFileSync(join(directory, "tls.crt"), "utf8") },
});

for (const pod of json(["get", "pods", "-l", "app.kubernetes.io/instance=pleey"]).items) {
  const account = json(["get", `serviceaccount/${pod.spec.serviceAccountName}`]);
  assert.equal(pod.spec.automountServiceAccountToken ?? account.automountServiceAccountToken, false);
  assert(!pod.spec.volumes?.some((volume) => volume.projected?.sources?.some((source) => source.serviceAccountToken)));
}
console.log("Qualify secret rotation, TLS SMTP, same-origin browser traffic and CNI isolation.");
apply({
  apiVersion: "apps/v1",
  kind: "Deployment",
  metadata: { name: "mailpit" },
  spec: {
    replicas: 1,
    selector: { matchLabels: { app: "mailpit" } },
    template: {
      metadata: { labels: { app: "mailpit" } },
      spec: {
        automountServiceAccountToken: false,
        securityContext,
        containers: [
          {
            name: "mailpit",
            image: "axllent/mailpit:v1.29.0",
            args: ["--smtp-tls-cert=/tls/tls.crt", "--smtp-tls-key=/tls/tls.key", "--smtp-require-starttls"],
            securityContext: containerSecurity,
            resources: { requests: { cpu: "25m", memory: "32Mi" }, limits: { cpu: "500m", memory: "128Mi" } },
            readinessProbe: { httpGet: { path: "/livez", port: 8025 } },
            volumeMounts: [
              { name: "tls", mountPath: "/tls", readOnly: true },
              { name: "temporary", mountPath: "/tmp" },
            ],
          },
        ],
        volumes: [
          { name: "tls", secret: { secretName: "mailpit-tls" } },
          { name: "temporary", emptyDir: {} },
        ],
      },
    },
  },
});
apply({
  apiVersion: "v1",
  kind: "Service",
  metadata: { name: "mailpit" },
  spec: {
    selector: { app: "mailpit" },
    ports: [
      { name: "smtp", port: 1025 },
      { name: "http", port: 8025 },
    ],
  },
});
kubectl(["rollout", "status", "deployment/mailpit", "--timeout=120s"]);
values.backend.config.caBundleSecret = { name: "pleey-test-ca", key: "ca.crt" };
Object.assign(values.backend.config.environment, {
  SMTP_HOST: "mailpit.pleey.svc.cluster.local",
  SMTP_PORT: "1025",
  SMTP_FROM: "noreply@pleey.test",
  TRUSTED_PROXY_CIDRS: "10.244.0.0/16",
  FEEDBACK_URL: "https://example.com/qualified",
});
values.backend.config.secretRevision = "qualification-rotation";
values.networkPolicy = {
  externalEgress: [
    { to: [{ podSelector: { matchLabels: { app: "mailpit" } } }], ports: [{ protocol: "TCP", port: 1025 }] },
  ],
};
upgrade();
waitJob(
  job(
    "fixture-storage",
    "e2e",
    [
      "node",
      "-e",
      `
  const load = require('node:module').createRequire('/workspace/application/backend/src/modules/media/package.json');
  const { S3Client, CreateBucketCommand } = load('@aws-sdk/client-s3');
  const client = new S3Client({endpoint:'http://pleey-seaweedfs-s3:8333', region:'us-east-1', forcePathStyle:true,
    credentials:{accessKeyId:process.env.MEDIA_STORAGE_ACCESS_KEY_ID,secretAccessKey:process.env.MEDIA_STORAGE_SECRET_ACCESS_KEY}});
  client.send(new CreateBucketCommand({Bucket:'pleey-media'})).catch(error => {
    if (!['BucketAlreadyExists','BucketAlreadyOwnedByYou'].includes(error.name)) throw error;
  }).finally(() => client.destroy());
`,
    ],
    {
      label: "backend-http",
      environment: [secretEnv("MEDIA_STORAGE_ACCESS_KEY_ID"), secretEnv("MEDIA_STORAGE_SECRET_ACCESS_KEY")],
    },
  ),
);
waitJob(
  job("fixture-seed", "e2e", ["node", "/workspace/application/backend/src/runtimes/migrate/dist/seed/prisma/seed.js"], {
    environment: [secretEnv("DATABASE_URL"), env("NODE_OPTIONS", "")],
  }),
);
const gatewayIp = run("kubectl", ["-n", "traefik", "get", "service/traefik", "-o", "jsonpath={.spec.clusterIP}"]);
// The current frontend loads Google Fonts. Model an external browser while
// restricting cluster access to the declared endpoints.
const fontHosts = await Promise.all(
  ["fonts.googleapis.com", "fonts.gstatic.com"].map(async (hostname) => ({
    ip: (await resolve4(hostname))[0],
    hostnames: [hostname],
  })),
);
apply({
  apiVersion: "networking.k8s.io/v1",
  kind: "NetworkPolicy",
  metadata: { name: "browser-test-egress" },
  spec: {
    podSelector: { matchLabels: { "app.kubernetes.io/name": "pleey-test" } },
    policyTypes: ["Egress"],
    egress: [
      {
        to: [
          {
            namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "traefik" } },
            podSelector: { matchLabels: { "app.kubernetes.io/name": "traefik" } },
          },
        ],
        ports: [{ protocol: "TCP", port: 8443 }],
      },
      { to: [{ podSelector: { matchLabels: { app: "mailpit" } } }], ports: [{ protocol: "TCP", port: 8025 }] },
      ...fontHosts.map(({ ip }) => ({
        to: [{ ipBlock: { cidr: `${ip}/32` } }],
        ports: [{ protocol: "TCP", port: 443 }],
      })),
    ],
  },
});
waitJob(
  job("browser-journeys", "e2e", ["node", "/workspace/e2e/node_modules/@playwright/test/cli.js", "test"], {
    label: "pleey-test",
    environment: [
      env("BASE_URL", "https://pleey.test"),
      env("API_BASE_URL", "http://pleey-backend-http:3001/api"),
      env("MAILPIT_API_URL", "http://mailpit:8025"),
      env("LIVENESS_ENDPOINT", "http://pleey-backend-http:3001/healthz"),
      env("READINESS_ENDPOINT", "http://pleey-backend-http:3001/ready"),
      env("E2E_IGNORE_HTTPS_ERRORS", "true"),
      env("NODE_OPTIONS", "--conditions=pleey-source"),
      env("CI", "true"),
    ],
    spec: { hostAliases: [{ ip: gatewayIp, hostnames: ["pleey.test"] }, ...fontHosts] },
    mounts: [
      { name: "results", mountPath: "/workspace/e2e/test-results" },
      { name: "reports", mountPath: "/workspace/e2e/playwright-report" },
      { name: "shm", mountPath: "/dev/shm" },
    ],
    volumes: [
      { name: "results", emptyDir: {} },
      { name: "reports", emptyDir: {} },
      { name: "shm", emptyDir: { medium: "Memory", sizeLimit: "256Mi" } },
    ],
  }),
);
for (const [name, label, target, port] of [
  ["deny-untrusted-http", "untrusted", "pleey-backend-http", 3001],
  ["deny-untrusted-frontend", "untrusted", "pleey-frontend-web", 8080],
  ["deny-frontend-database", "frontend-web", "pleey-postgresql-rw", 5432],
]) {
  const address = json(["get", `service/${target}`]).spec.clusterIP;
  waitJob(
    job(
      name,
      "backend-http",
      [
        "node",
        "-e",
        `
    const socket = require('node:net').createConnection({host:${JSON.stringify(address)},port:${port}});
    socket.setTimeout(3000);
    socket.once('connect', () => { socket.destroy(); process.exitCode = 1; });
    socket.once('timeout', () => socket.destroy());
    socket.once('error', () => {});
  `,
      ],
      { label },
    ),
  );
}

console.log("Qualify native migration serialization, failure, schema gate and explicit retry.");
sql("CREATE DATABASE qualification_migrations OWNER pleey;");
const testUrl = new URL(databaseUrl);
testUrl.pathname = "/qualification_migrations";
apply({
  apiVersion: "v1",
  kind: "Secret",
  metadata: { name: "migration-test" },
  stringData: { DATABASE_URL: testUrl.href },
});
const migrationEnvironment = [secretEnv("DATABASE_URL", "migration-test")];
for (const name of ["concurrent-migrate-a", "concurrent-migrate-b"])
  job(name, "backend-migrate", ["node", "dist/main.js"], { environment: migrationEnvironment });
for (const name of ["concurrent-migrate-a", "concurrent-migrate-b"]) waitJob(name);
const history = sql(
  "SELECT migration_name, checksum, finished_at, applied_steps_count FROM _prisma_migrations ORDER BY migration_name;",
  "qualification_migrations",
);
assert.equal(history.trim().split("\n").length, 6);
sql(
  `INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, applied_steps_count)
  VALUES ('${randomUUID()}', '${"0".repeat(64)}', 'qualification_interrupted', now(), 0);`,
  "qualification_migrations",
);
waitJob(
  job("failed-migration", "backend-migrate", ["node", "dist/main.js"], { environment: migrationEnvironment }),
  "Failed",
);
waitJob(
  job(
    "reject-uncommitted-schema",
    "backend-http",
    [
      "node",
      "-e",
      `
  const load = require('node:module').createRequire(require.resolve('@pleey/backend-http/runtime'));
  const { DatabaseReadiness } = load('@pleey/backend-database/readiness');
  const { readBundledMigrations } = load('@pleey/backend-database/migrations');
  new DatabaseReadiness().wait({connectionString:process.env.DATABASE_URL, timeoutMs:1500, expectedMigrations:readBundledMigrations()})
    .then(() => {process.exitCode=1;}, error => {if(error.message !== 'DATABASE_READINESS_TIMEOUT') throw error;});
`,
    ],
    { environment: migrationEnvironment },
  ),
);
waitJob(
  job(
    "resolve-interrupted-migration",
    "backend-migrate",
    ["node", "dist/main.js", "resolve", "--rolled-back", "qualification_interrupted"],
    { environment: migrationEnvironment },
  ),
);
waitJob(job("retry-migration", "backend-migrate", ["node", "dist/main.js"], { environment: migrationEnvironment }));
assert.equal(
  sql(
    "SELECT migration_name, checksum, finished_at, applied_steps_count FROM _prisma_migrations WHERE rolled_back_at IS NULL ORDER BY migration_name;",
    "qualification_migrations",
  ),
  history,
);

console.log("Qualify atomic logical backup, restore, artifact reuse and retained uninstall/reinstall.");
kubectl(["scale", "deployment/pleey-backend-http", "--replicas=0"]);
kubectl([
  "wait",
  "pod",
  "-l",
  "app.kubernetes.io/name=backend-http,pod-template-hash",
  "--for=delete",
  "--timeout=60s",
]);
const snapshot = (name = "pleey") =>
  sql(
    `SELECT json_build_object('users',(SELECT count(*) FROM users), 'parties',(SELECT count(*) FROM parties),
  'scores',(SELECT count(*) FROM scores), 'migrations',(SELECT json_agg(row_to_json(m)) FROM
  (SELECT id, checksum, finished_at, migration_name, rolled_back_at, applied_steps_count FROM _prisma_migrations ORDER BY id) m));`,
    name,
  );
const before = snapshot();
assert(JSON.parse(before).users >= 2);
const backup = join(directory, "qualification.dump");
function backupDatabase(name) {
  const partial = `${backup}.partial`;
  const descriptor = openSync(partial, "w", 0o600);
  try {
    kubectl(["exec", primary, "-c", "postgres", "--", "pg_dump", "-Fc", "-d", name], {
      stdio: ["ignore", descriptor, "pipe"],
    });
    closeSync(descriptor);
    kubectl(["exec", "-i", primary, "-c", "postgres", "--", "pg_restore", "--list"], { input: readFileSync(partial) });
    renameSync(partial, backup);
  } catch (error) {
    try {
      closeSync(descriptor);
    } catch {
      /* Already closed after a successful dump. */
    }
    rmSync(partial, { force: true });
    throw error;
  }
}
backupDatabase("pleey");
const checksum = () => createHash("sha256").update(readFileSync(backup)).digest("hex");
const retainedChecksum = checksum();
assert.throws(() => backupDatabase("qualification_missing_database"));
assert.equal(checksum(), retainedChecksum);
sql("CREATE DATABASE qualification_restored OWNER pleey;");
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
    "--role=pleey",
    "-d",
    "qualification_restored",
  ],
  { input: readFileSync(backup) },
);
const restoredUrl = new URL(databaseUrl);
restoredUrl.pathname = "/qualification_restored";
credentials.DATABASE_URL = Buffer.from(restoredUrl.href).toString("base64");
apply({ apiVersion: "v1", kind: "Secret", metadata: { name: "pleey-runtime" }, data: credentials });
values.backend.config.secretRevision = "restored-database";
upgrade();
const restored = sql(
  `SELECT json_build_object('users',(SELECT count(*) FROM users), 'parties',(SELECT count(*) FROM parties),
  'scores',(SELECT count(*) FROM scores), 'migrations',(SELECT json_agg(row_to_json(m)) FROM
  (SELECT id, checksum, finished_at, migration_name, rolled_back_at, applied_steps_count FROM _prisma_migrations ORDER BY id) m));`,
  "qualification_restored",
);
assert.equal(restored, before);
const retained = json(["get", "pvc,secret,cluster"])
  .items.filter((item) => item.type !== "helm.sh/release.v1")
  .map((item) => [item.kind, item.metadata.name, item.metadata.uid]);
const shared = run("kubectl", ["get", "crd/clusters.postgresql.cnpg.io", "-o", "jsonpath={.metadata.uid}"]);
run("helm", ["uninstall", "pleey", "-n", "pleey", "--wait", "--timeout", "2m"], { stdio: "inherit" });
for (const [kind, name, uid] of retained) assert.equal(json(["get", `${kind}/${name}`]).metadata.uid, uid);
assert.equal(run("kubectl", ["get", "crd/clusters.postgresql.cnpg.io", "-o", "jsonpath={.metadata.uid}"]), shared);
run(
  "helm",
  ["install", "pleey", archive, "-n", "pleey", "-f", valuesFile, "--wait", "--wait-for-jobs", "--timeout", "5m"],
  { stdio: "inherit" },
);
assert.equal(snapshot("qualification_restored"), before);
run(
  "helm",
  ["test", "pleey", "-n", "pleey", "--filter", "name=pleey-test-backend,name=pleey-test-frontend", "--timeout", "60s"],
  { stdio: "inherit" },
);
console.log("Kubernetes browser, isolation, migration, restore and retained-data checks passed.");
