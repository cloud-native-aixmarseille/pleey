import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve4 } from "node:dns/promises";
import { closeSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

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
function stopServingRoles(roles) {
  for (const role of roles) {
    const selector = `app.kubernetes.io/instance=pleey,app.kubernetes.io/name=backend-${role}`;
    kubectl(["scale", "deployment", "-l", selector, "--replicas=0"]);
    kubectl(["wait", "pod", "-l", `${selector},pod-template-hash`, "--for=delete", "--timeout=60s"]);
  }
}
function job(name, role, command, { environment = [], label = "upgrade", spec = {}, mounts = [], volumes = [] } = {}) {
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
let storageCheckSequence = 0;
function qualifyStorage(action, objects) {
  const name = `storage-${action}-${storageCheckSequence++}`;
  apply({
    apiVersion: "v1",
    kind: "ConfigMap",
    metadata: { name },
    data: {
      "check.cjs": readFileSync("scripts/test-utils/qualify-storage-recovery.cjs", "utf8"),
      "objects.json": JSON.stringify(objects),
    },
  });
  waitJob(
    job(name, "backend-worker", ["node", "/app/check.cjs", action], {
      label: "backend-worker",
      environment: [
        env("PLEEY_ISOLATED_STORAGE_TEST", "true"),
        env("FILE_STORAGE_S3_ENDPOINT", "http://pleey-seaweedfs-s3:8333"),
        env("FILE_STORAGE_S3_BUCKET", "pleey-media"),
        secretEnv("FILE_STORAGE_S3_ACCESS_KEY_ID"),
        secretEnv("FILE_STORAGE_S3_SECRET_ACCESS_KEY"),
      ],
      mounts: [
        { name: "fixture", mountPath: "/app/check.cjs", subPath: "check.cjs", readOnly: true },
        { name: "fixture", mountPath: "/fixture", readOnly: true },
      ],
      volumes: [{ name: "fixture", configMap: { name } }],
    }),
  );
  const record = readFileSync(join(directory, `${name}.log`), "utf8")
    .split("\n")
    .find((line) => line.startsWith("PLEEY_STORAGE_RECOVERY="));
  assert(record);
  return JSON.parse(record.slice("PLEEY_STORAGE_RECOVERY=".length));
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

// Rendering secure Pod specs alone does not prove that native admission is enforced.
assert.throws(
  () =>
    kubectl(["create", "--dry-run=server", "-f", "-"], {
      stdio: ["pipe", "pipe", "pipe"],
      input: JSON.stringify({
        apiVersion: "v1",
        kind: "Pod",
        metadata: { generateName: "deny-root-qualification-" },
        spec: {
          restartPolicy: "Never",
          automountServiceAccountToken: false,
          securityContext: { ...securityContext, runAsNonRoot: false, runAsUser: 0 },
          containers: [{ name: "check", image: image("backend-http"), securityContext: containerSecurity }],
        },
      }),
    }),
  /violates PodSecurity "restricted/,
);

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
  PLEEY_CAPABILITY_EMAIL: "true",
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
  job("fixture-seed", "e2e", ["node", "/workspace/application/upgrade/dist/seed/seed.js"], {
    environment: [
      secretEnv("DATABASE_URL"),
      env("NODE_OPTIONS", ""),
      env("NODE_ENV", "development"),
      env("PLEEY_ALLOW_DEVELOPMENT_SEED", "true"),
    ],
  }),
);
console.log("Qualify the packaged administration command and safe development seed reruns.");
apply({
  apiVersion: "v1",
  kind: "Secret",
  metadata: { name: "admin-test" },
  stringData: { password: "admin123" }, // Synthetic development fixture, never installation credentials.
});
waitJob(
  job(
    "admin-command",
    "backend-admin",
    [
      "node",
      "-e",
      `
  const assert = require('node:assert/strict');
  const { writeFileSync, rmSync } = require('node:fs');
  const { execFileSync } = require('node:child_process');
  const passwordFile = '/tmp/admin-password';
  writeFileSync(passwordFile, process.env.TEST_ADMIN_PASSWORD, { mode: 0o600 });
  try {
    const output = execFileSync(process.execPath, ['dist/main.js', 'list', '--admin-email', 'admin@pleey.com',
      '--password-file', passwordFile], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
    const result = JSON.parse(output);
    assert.equal(result.kind, 'accounts');
    assert(result.accounts.some(account => account.email === 'admin@pleey.com'));
    assert(!output.includes(process.env.TEST_ADMIN_PASSWORD));
  } finally { rmSync(passwordFile, {force:true}); }
`,
    ],
    {
      label: "backend-admin",
      environment: [
        secretEnv("DATABASE_URL"),
        secretEnv("BETTER_AUTH_SECRET"),
        env("FRONTEND_URL", "https://pleey.test"),
        secretEnv("TEST_ADMIN_PASSWORD", "admin-test", "password"),
      ],
    },
  ),
);
kubectl(["delete", "secret/admin-test"]);
const seededAccounts = sql("SELECT id, password FROM auth_accounts ORDER BY id;");
const seededParties = sql("SELECT id, status, settings FROM parties ORDER BY id;");
waitJob(
  job("fixture-seed-rerun", "e2e", ["node", "/workspace/application/upgrade/dist/seed/seed.js"], {
    environment: [
      secretEnv("DATABASE_URL"),
      env("NODE_OPTIONS", ""),
      env("NODE_ENV", "development"),
      env("PLEEY_ALLOW_DEVELOPMENT_SEED", "true"),
    ],
  }),
);
assert.equal(sql("SELECT id, password FROM auth_accounts ORDER BY id;"), seededAccounts);
assert.equal(sql("SELECT id, status, settings FROM parties ORDER BY id;"), seededParties);
waitJob(
  job(
    "fixture-seed-production-refusal",
    "e2e",
    [
      "node",
      "-e",
      `
  const assert = require('node:assert/strict');
  const result = require('node:child_process').spawnSync(process.execPath,
    ['/workspace/application/upgrade/dist/seed/seed.js'], {encoding:'utf8'});
  assert.equal(result.status, 1);
  assert(result.stderr.includes('Development seeding requires'));
`,
    ],
    {
      environment: [
        env("NODE_OPTIONS", ""),
        env("NODE_ENV", "production"),
        env("PLEEY_ALLOW_DEVELOPMENT_SEED", "true"),
      ],
    },
  ),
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
  job(
    "browser-journeys",
    "e2e",
    [
      "node",
      "-e",
      `
const { spawnSync } = require('node:child_process');
const { globSync, readFileSync } = require('node:fs');
const result = spawnSync(process.execPath,
  ['/workspace/e2e/node_modules/@playwright/test/cli.js', 'test', '--max-failures=1', '--retries=0'],
  { stdio: 'inherit' });
if (result.status !== 0) {
  for (const file of globSync('/workspace/e2e/test-results/**/error-context.md'))
    process.stderr.write(readFileSync(file, 'utf8') + '\\n');
}
process.exit(result.status ?? 1);
`,
    ],
    {
      label: "pleey-test",
      environment: [
        env("BASE_URL", "https://pleey.test"),
        env("API_BASE_URL", "http://pleey-backend-http:3000/api"),
        env("MAILPIT_API_URL", "http://mailpit:8025"),
        env("LIVENESS_ENDPOINT", "http://pleey-backend-http:3000/healthz"),
        env("READINESS_ENDPOINT", "http://pleey-backend-http:3000/ready"),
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
    },
  ),
);
for (const [name, label, target, port] of [
  ["deny-untrusted-http", "untrusted", "pleey-backend-http", 3000],
  ["deny-untrusted-realtime", "untrusted", "pleey-backend-realtime", 3001],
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

stopServingRoles(["http", "realtime", "worker"]);
const storedObjects = JSON.parse(
  sql(
    `SELECT coalesce(json_agg(json_build_object('reference', object_key, 'contentType', mime_type) ORDER BY object_key), '[]'::json) FROM media_assets WHERE status = 'ready';`,
  ),
);
const storageBackup = qualifyStorage("capture", storedObjects);
// Replacement must recover filer metadata and volume contents from the retained PVCs.
assert(
  json(["get", "pods", "-l", "app.kubernetes.io/instance=pleey,app.kubernetes.io/name=seaweedfs"]).items.length > 0,
);
kubectl([
  "delete",
  "pods",
  "-l",
  "app.kubernetes.io/instance=pleey,app.kubernetes.io/name=seaweedfs",
  "--wait=true",
  "--timeout=60s",
]);
for (const statefulset of json(["get", "statefulsets", "-l", "app.kubernetes.io/name=seaweedfs"]).items) {
  kubectl(["rollout", "status", `statefulset/${statefulset.metadata.name}`, "--timeout=120s"]);
}
for (const deployment of json(["get", "deployments", "-l", "app.kubernetes.io/name=seaweedfs"]).items) {
  kubectl(["rollout", "status", `deployment/${deployment.metadata.name}`, "--timeout=120s"]);
}
assert.deepEqual(qualifyStorage("verify", storageBackup), storageBackup);

console.log("Qualify a minimal colocated installation with optional services disabled.");
for (const role of ["http", "realtime", "worker"]) values.backend.roles[role].enabled = false;
values.backend.roles.bundle.enabled = true;
values.backend.config.environment = {
  FRONTEND_URL: "https://pleey.test",
  TRUSTED_PROXY_CIDRS: "10.244.0.0/16",
};
values.backend.config.secrets = {};
values.valkey.enabled = false;
values.seaweedfs.enabled = false;
values.routing.media.enabled = false;
values.networkPolicy = {};
upgrade();
kubectl(["scale", "deployment/mailpit", "--replicas=0"]);
waitJob(
  job(
    "minimal-runtime",
    "backend-http",
    [
      "node",
      "-e",
      `
  const assert = require('node:assert/strict');
  (async () => {
    const config = await fetch('http://pleey-backend-http:3000/api/runtime-config').then(r => r.json());
    assert.deepEqual(config.capabilities, {email:false, media:false, imports:false, captcha:false, 'distributed-parties':false});
    assert.equal((await fetch('http://pleey-backend-http:3000/ready')).status, 200);
    // Nest owns health routes; the separate Colyseus port owns matchmaking/WebSockets.
    const matchmaking = await fetch('http://pleey-backend-realtime:3001/matchmake/joinOrCreate/party', {
      method:'POST', headers:{'content-type':'application/json', origin:'https://pleey.test'}, body:'{}'
    });
    assert.equal(matchmaking.status, 400);
    assert.equal((await matchmaking.json()).error, 'VALIDATION_FAILED');
  })().catch(error => { console.error(error); process.exitCode = 1; });
`,
    ],
    { label: "pleey-test" },
  ),
);
const serving = json(["get", "deployments"]).items.filter(
  (deployment) =>
    deployment.metadata.labels?.["app.kubernetes.io/instance"] === "pleey" &&
    deployment.metadata.labels?.["app.kubernetes.io/name"]?.startsWith("backend-"),
);
assert.deepEqual(
  serving.map((deployment) => deployment.metadata.name),
  ["pleey-backend-bundle"],
);

console.log("Qualify an abrupt realtime process crash and recovery without connected browsers.");
apply({
  apiVersion: "v1",
  kind: "ConfigMap",
  metadata: { name: "realtime-crash-fixture" },
  data: { "prepare.mjs": readFileSync("scripts/test-utils/prepare-realtime-crash.mjs", "utf8") },
});
waitJob(
  job("prepare-realtime-crash", "e2e", ["node", "/fixture/prepare.mjs"], {
    label: "pleey-test",
    environment: [env("NODE_OPTIONS", "")],
    mounts: [{ name: "fixture", mountPath: "/fixture", readOnly: true }],
    volumes: [{ name: "fixture", configMap: { name: "realtime-crash-fixture" } }],
  }),
);
const crash = JSON.parse(readFileSync(join(directory, "prepare-realtime-crash.log"), "utf8").trim());
for (const value of Object.values(crash)) assert.match(value, /^[0-9a-f-]{36}$/);
const receiptBeforeCrash = sql(`SELECT outcome FROM party_command_receipts WHERE command_id = '${crash.commandId}';`);
assert.notEqual(receiptBeforeCrash.trim(), "");
const ownerBeforeCrash = sql(`SELECT generation FROM party_ownership WHERE party_id = '${crash.partyId}';`).trim();
const bundlePod = json(["get", "pods", "-l", "app.kubernetes.io/name=backend-bundle,pod-template-hash"]).items[0];
const restartsBeforeCrash = bundlePod.status.containerStatuses[0].restartCount;
// The runtime is dumb-init's sole child. Kill that exact process without executing shutdown hooks.
try {
  kubectl([
    "exec",
    bundlePod.metadata.name,
    "--",
    "node",
    "-e",
    `const fs=require('node:fs');const assert=require('node:assert/strict');
const children=fs.readFileSync('/proc/1/task/1/children','utf8').trim().split(/\\s+/);
assert.equal(children.length,1);const pid=Number(children[0]);
assert(fs.readFileSync('/proc/'+pid+'/cmdline','utf8').includes('dist/main.js'));process.kill(pid,'SIGKILL');`,
  ]);
} catch (error) {
  // A killed container may close exec before it reports success; the restart and exit reason below are authoritative.
  if (error.status !== 137) throw error;
}
const recoveryDeadline = AbortSignal.timeout(60_000);
for (;;) {
  const state = json(["get", `pod/${bundlePod.metadata.name}`]).status.containerStatuses[0];
  const recovered = sql(
    `SELECT status = 'paused' AND phase = 'result' FROM parties WHERE id = '${crash.partyId}';`,
  ).trim();
  if (state.restartCount > restartsBeforeCrash && state.ready && recovered === "t") {
    assert.equal(state.lastState.terminated.exitCode, 137);
    break;
  }
  await delay(500, undefined, { signal: recoveryDeadline });
}
assert(
  Number(sql(`SELECT generation FROM party_ownership WHERE party_id = '${crash.partyId}';`)) > Number(ownerBeforeCrash),
);
assert.equal(
  sql(`SELECT state, scoring_excluded FROM round_executions WHERE id = '${crash.roundExecutionId}';`).trim(),
  "INTERRUPTED|t",
);
assert.equal(
  sql(`SELECT outcome FROM party_command_receipts WHERE command_id = '${crash.commandId}';`),
  receiptBeforeCrash,
);
assert.equal(
  Number(
    sql(
      `SELECT count(*) FROM scores WHERE round_execution_id = '${crash.roundExecutionId}' AND selected_action_id = '${crash.selectedActionId}';`,
    ),
  ),
  1,
);

console.log("Qualify two 100-guest retirement cohorts through the packaged worker.");
const preservedScores = sql(`SELECT row_to_json(s) FROM scores s WHERE party_id = '${crash.partyId}' ORDER BY id;`);
for (const cohort of [1, 2]) {
  const prefix = `qualification-retirement-${cohort}-`;
  const startedAt = Date.now();
  waitJob(
    job(
      `retirement-cohort-${cohort}`,
      "backend-worker",
      [
        "node",
        "-e",
        `
const {createRequire}=require('node:module');const {randomUUID}=require('node:crypto');
const load=createRequire(require.resolve('@pleey/backend-worker/runtime'));
const {createDatabase}=load('@pleey/backend-database/runtime');
const {users}=load('@pleey/backend-database/schema');
const {createJobClient}=load('@pleey/backend-jobs/runtime');
const {IDENTITY_MAINTENANCE_QUEUE}=load('@pleey/backend-identity/infrastructure');
const database=createDatabase({connectionString:process.env.DATABASE_URL,maxConnections:1,connectionTimeoutMs:2000,statementTimeoutMs:5000});
const jobs=createJobClient(database,{mode:'producer',instanceName:'qualification-retirement'});
(async()=>{try{
  await jobs.start();
  await database.insert(users).values(Array.from({length:100},()=>{
    const id=randomUUID();return {id,username:${JSON.stringify(prefix)}+id,email:id+'@anonymous.test',
      isAnonymous:true,createdAt:new Date(Date.now()-105*60_000)};
  }));
  // Invoke the same native job as the scheduled sweep, without waiting fifteen minutes in CI.
  await jobs.send(IDENTITY_MAINTENANCE_QUEUE,{version:1},{singletonKey:'sweep'});
}finally{await jobs.stop();await database.$client.end();}})().catch(error=>{console.error(error);process.exitCode=1;});
`,
      ],
      { environment: [secretEnv("DATABASE_URL")] },
    ),
  );
  const cleanupDeadline = AbortSignal.timeout(300_000);
  for (;;) {
    const backlog = Number(sql(`SELECT count(*) FROM users WHERE username LIKE '${prefix}%';`));
    if (backlog === 0) break;
    const oldestEligibleSeconds = Number(
      sql(
        `SELECT extract(epoch FROM clock_timestamp()-min(created_at)-interval '1 hour') FROM users WHERE username LIKE '${prefix}%';`,
      ),
    );
    assert(oldestEligibleSeconds < 3600, "Guest retirement exceeded the one-hour backlog gate");
    await delay(1000, undefined, { signal: cleanupDeadline });
  }
  console.log(
    JSON.stringify({
      scenario: "guest-retirement-cohort",
      cohort,
      arrivals: 100,
      backlog: 0,
      milliseconds: Date.now() - startedAt,
    }),
  );
}
assert.equal(
  sql(`SELECT row_to_json(s) FROM scores s WHERE party_id = '${crash.partyId}' ORDER BY id;`),
  preservedScores,
);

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
  job(name, "upgrade", ["node", "dist/main.js"], { environment: migrationEnvironment });
for (const name of ["concurrent-migrate-a", "concurrent-migrate-b"]) waitJob(name);
const history = sql(
  "SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at;",
  "qualification_migrations",
);
assert(history.trim().split("\n").length > 0);
const migrationRecord = JSON.parse(
  sql(
    "SELECT row_to_json(m) FROM (SELECT id, hash FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1) m;",
    "qualification_migrations",
  ),
);
assert(Number.isSafeInteger(migrationRecord.id) && /^[a-f0-9]{64}$/.test(migrationRecord.hash));
// Deliberate corruption must stop both migration and serving. Restore only this known synthetic corruption.
sql(
  `UPDATE drizzle.__drizzle_migrations SET hash = repeat('0',64) WHERE id = ${migrationRecord.id};`,
  "qualification_migrations",
);
waitJob(job("failed-migration", "upgrade", ["node", "dist/main.js"], { environment: migrationEnvironment }), "Failed");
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
  const { createDatabase } = load('@pleey/backend-database/runtime');
  const database = createDatabase({connectionString:process.env.DATABASE_URL,maxConnections:1,connectionTimeoutMs:1000,statementTimeoutMs:1000});
  new DatabaseReadiness(database).wait({timeoutMs:1500})
    .then(() => {process.exitCode=1;}, error => {if(error.message !== 'DATABASE_READINESS_TIMEOUT') throw error;})
    .finally(() => database.$client.end());
`,
    ],
    { environment: migrationEnvironment },
  ),
);
sql(
  `UPDATE drizzle.__drizzle_migrations SET hash = '${migrationRecord.hash}' WHERE id = ${migrationRecord.id};`,
  "qualification_migrations",
);
waitJob(job("retry-migration", "upgrade", ["node", "dist/main.js"], { environment: migrationEnvironment }));
assert.equal(
  sql("SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at;", "qualification_migrations"),
  history,
);

console.log("Qualify atomic logical backup, restore, artifact reuse and retained uninstall/reinstall.");
stopServingRoles(["bundle"]);
values.backend.roles.bundle.enabled = false;
values.backend.roles.http.enabled = true;
values.backend.roles.worker.enabled = true;
delete values.backend.roles.worker.pools.email;
values.backend.config.environment.PLEEY_CAPABILITY_MEDIA = "true";
values.backend.config.environment.PLEEY_CAPABILITY_IMPORTS = "true";
values.backend.config.environment.FILE_STORAGE_S3_PUBLIC_ENDPOINT = "https://pleey.test";
values.backend.config.secrets = Object.fromEntries(
  ["FILE_STORAGE_S3_ACCESS_KEY_ID", "FILE_STORAGE_S3_SECRET_ACCESS_KEY"].map((key) => [
    key,
    { name: "pleey-runtime", key },
  ]),
);
values.seaweedfs.enabled = true;
values.routing.media.enabled = true;
upgrade();
// Stop the deployed consumers before submitting the import so the backup captures it queued.
stopServingRoles(["worker"]);
apply({
  apiVersion: "v1",
  kind: "ConfigMap",
  metadata: { name: "pending-import-fixture" },
  data: { "prepare.mjs": readFileSync("scripts/test-utils/prepare-pending-import.mjs", "utf8") },
});
waitJob(
  job("pending-import", "e2e", ["node", "/fixture/prepare.mjs"], {
    label: "pleey-test",
    environment: [env("NODE_OPTIONS", "")],
    mounts: [{ name: "fixture", mountPath: "/fixture", readOnly: true }],
    volumes: [{ name: "fixture", configMap: { name: "pending-import-fixture" } }],
  }),
);
const { submissionId } = JSON.parse(readFileSync(join(directory, "pending-import.log"), "utf8"));
assert.match(submissionId, /^[0-9a-f-]{36}$/);
assert.equal(sql(`SELECT status FROM import_submissions WHERE id = '${submissionId}';`).trim(), "queued");
stopServingRoles(["http"]);
values.backend.roles.http.enabled = false;
values.backend.roles.worker.enabled = false;
const pendingInput = JSON.parse(
  sql(
    `SELECT json_build_object('reference', input_reference, 'contentType', 'text/plain') FROM import_submissions WHERE id = '${submissionId}';`,
  ),
);
const restorationFiles = qualifyStorage("capture", [...storedObjects, pendingInput]);
const snapshot = (name = "pleey") =>
  sql(
    `SELECT json_build_object('users',(SELECT count(*) FROM users), 'parties',(SELECT count(*) FROM parties),
  'scores',(SELECT count(*) FROM scores), 'migrations',(SELECT json_agg(row_to_json(m)) FROM
  (SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id) m));`,
    name,
  );
const before = snapshot();
assert(JSON.parse(before).users >= 2);
const previousEpoch = sql("SELECT authority_epoch FROM installation_state WHERE id = 1;").trim();
assert(Number(sql("SELECT count(*) FROM auth_sessions;")) > 0);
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
assert.deepEqual(qualifyStorage("restore", restorationFiles), restorationFiles);
const restoredUrl = new URL(databaseUrl);
restoredUrl.pathname = "/qualification_restored";
credentials.DATABASE_URL = Buffer.from(restoredUrl.href).toString("base64");
apply({ apiVersion: "v1", kind: "Secret", metadata: { name: "pleey-runtime" }, data: credentials });
waitJob(
  job("restore-authority", "upgrade", ["node", "dist/main.js", "restore"], {
    environment: [secretEnv("DATABASE_URL")],
  }),
);
assert.equal(Number(sql("SELECT count(*) FROM auth_sessions;", "qualification_restored")), 0);
assert.equal(Number(sql("SELECT count(*) FROM auth_verifications;", "qualification_restored")), 0);
assert.notEqual(
  sql("SELECT authority_epoch FROM installation_state WHERE id = 1;", "qualification_restored").trim(),
  previousEpoch,
);
values.backend.config.secretRevision = "restored-database";
values.backend.roles.bundle.enabled = true;
upgrade();
let restoredImport = null;
for (let attempt = 0; attempt < 120; attempt++) {
  restoredImport = JSON.parse(
    sql(
      `SELECT json_build_object('status', status, 'definition', result_definition_id) FROM import_submissions WHERE id = '${submissionId}';`,
      "qualification_restored",
    ),
  );
  if (restoredImport.status === "succeeded") break;
  assert.notEqual(restoredImport.status, "failed");
  await delay(500);
}
assert.equal(restoredImport.status, "succeeded");
assert.match(restoredImport.definition, /^[0-9a-f-]{36}$/);
assert.equal(
  Number(
    sql(`SELECT count(*) FROM questions WHERE quiz_id = '${restoredImport.definition}';`, "qualification_restored"),
  ),
  1,
);
const restored = sql(
  `SELECT json_build_object('users',(SELECT count(*) FROM users), 'parties',(SELECT count(*) FROM parties),
  'scores',(SELECT count(*) FROM scores), 'migrations',(SELECT json_agg(row_to_json(m)) FROM
  (SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id) m));`,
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
