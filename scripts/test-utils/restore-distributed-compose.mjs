import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";

const directory = resolve(process.argv[2]);
assert.equal(
  directory,
  process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED,
  "Only an explicitly disposable fixture may be restored.",
);
const options = process.argv.slice(3);
const run = (command, args, settings = {}) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    ...settings,
  });
const docker = (args, settings) => run("docker", args, settings);
const compose = (args, settings) => docker(["compose", ...options, ...args], settings);
const config = JSON.parse(compose(["config", "--format", "json"]));
assert.match(config.name, /^pleey-compose-run-[a-z0-9-]+$/);
const postgres = docker(["inspect", "--format", "{{.Id}}", compose(["ps", "--quiet", "postgres"]).trim()]).trim();
assert(postgres);
const originalUrl = new URL(readFileSync(config.secrets["database-url"].file, "utf8").trim());
const originalDatabase = originalUrl.pathname.slice(1);
const temporal = config.services.temporal.environment;
const stores = [
  { source: originalDatabase, owner: originalUrl.username },
  { source: temporal.DBNAME, owner: temporal.POSTGRES_USER },
  { source: temporal.VISIBILITY_DBNAME, owner: temporal.POSTGRES_USER },
];
for (const store of stores) {
  assert.match(store.source, /^[a-z][a-z0-9_]*$/);
  assert.match(store.owner, /^[a-z][a-z0-9_]*$/);
}
const backup = join(directory, "recovery");
mkdirSync(backup, { mode: 0o700 });

// Rehearse a lost installation: stop every writer, including the native engine,
// before capturing three consistent stores. Keep the original databases intact.
const containers = docker([
  "ps",
  "--all",
  "--quiet",
  "--no-trunc",
  "--filter",
  `label=com.docker.compose.project=${config.name}`,
])
  .trim()
  .split(/\s+/)
  .filter((id) => id !== postgres);
if (containers.length) docker(["rm", "--force", ...containers]);
// No other consumer can race these two supported jobs. Leave one attempt in
// flight at the recovery point, with only native expiry/retry to recover it.
const deliveries = JSON.parse(
  compose(["run", "--rm", "--no-deps", "-T", "--entrypoint", "node", "backend-worker", "-", "restore"], {
    input: readFileSync(new URL("./fixtures/maintenance-jobs.cjs", import.meta.url), "utf8"),
  }),
);
assert.equal(deliveries.length, 2);
for (const id of deliveries) assert.match(id, /^[0-9a-f-]{36}$/);
const workState = (server) =>
  docker([
    "exec",
    server,
    "psql",
    "-X",
    "-At",
    "-U",
    "postgres",
    "-d",
    originalDatabase,
    "-c",
    `SELECT string_agg(state::text, ',' ORDER BY id = '${deliveries[1]}')
     FROM pgboss.job WHERE id IN ('${deliveries[0]}','${deliveries[1]}');`,
  ]).trim();
assert.equal(workState(postgres), "active,created");
const sourceEpoch = () =>
  docker([
    "exec",
    postgres,
    "psql",
    "-X",
    "-At",
    "-U",
    "postgres",
    "-d",
    originalDatabase,
    "-c",
    "SELECT authority_epoch FROM installation_state WHERE id = 1;",
  ]).trim();
const originalEpoch = sourceEpoch();
// Engine schema-version rows include their database name. Restore those names on
// a fresh server instead of rewriting native migration metadata after a rename.
const overridePath = join(directory, "qualification.json");
const override = JSON.parse(readFileSync(overridePath, "utf8"));
const replacement = structuredClone(config.services.postgres);
replacement.volumes = replacement.volumes.map((volume) =>
  volume.type === "volume" ? { ...volume, source: "restored-postgres-data" } : volume,
);
override.services["postgres-restored"] = replacement;
override.services["temporal-databases"] = { environment: { PGHOST: "postgres-restored" } };
// Repoint the dependency graph as well as credentials. Otherwise normal shutdown
// can stop the restored database while realtime pre_stop still needs to drain.
for (const [name, service] of Object.entries(config.services)) {
  if (!service.depends_on?.postgres) continue;
  override.services[name] = {
    ...override.services[name],
    depends_on: { ...override.services[name]?.depends_on, "postgres-restored": service.depends_on.postgres },
  };
}
override.volumes = { ...override.volumes, "restored-postgres-data": {}, "restored-realtime-routes": {} };
// Worker addresses are disposable discovery state, not backup data.
for (const role of ["backend-fleet-control", "gateway"]) {
  override.services[role] = {
    ...override.services[role],
    volumes: config.services[role].volumes.map((volume) =>
      volume.source === "realtime-routes" ? { ...volume, source: "restored-realtime-routes" } : volume,
    ),
  };
}
writeFileSync(overridePath, JSON.stringify(override));
const settingsPath = join(directory, "compose.env");
const settings = Object.fromEntries(
  readFileSync(settingsPath, "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("=")),
);
settings.PLEEY_TEMPORAL_POSTGRES_HOST = "postgres-restored";
writeFileSync(
  settingsPath,
  Object.entries(settings)
    .map(([key, value]) => `${key}=${value}\n`)
    .join(""),
);
compose(["up", "-d", "--no-deps", "--wait", "postgres-restored"]);
compose(["run", "--rm", "--no-deps", "temporal-databases"]);
const target = compose(["ps", "--quiet", "postgres-restored"]).trim();
assert(target);
for (const store of stores) {
  const path = join(backup, `${store.source}.dump`);
  const output = openSync(`${path}.partial`, "wx", 0o600);
  try {
    docker(["exec", postgres, "pg_dump", "-Fc", "-U", "postgres", "-d", store.source], {
      stdio: ["ignore", output, "inherit"],
    });
  } finally {
    closeSync(output);
  }
  const input = openSync(`${path}.partial`, "r");
  try {
    docker(["exec", "-i", postgres, "pg_restore", "--list"], { stdio: [input, "ignore", "inherit"] });
  } finally {
    closeSync(input);
  }
  renameSync(`${path}.partial`, path);
  assert.equal(
    Number(
      docker([
        "exec",
        target,
        "psql",
        "-X",
        "-At",
        "-U",
        "postgres",
        "-d",
        store.source,
        "-c",
        "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema');",
      ]),
    ),
    0,
    "A restore destination must be empty.",
  );
  const dump = openSync(path, "r");
  try {
    docker(
      [
        "exec",
        "-i",
        target,
        "pg_restore",
        "--exit-on-error",
        "--single-transaction",
        "--no-owner",
        "--no-acl",
        "--role",
        store.owner,
        "-U",
        "postgres",
        "-d",
        store.source,
      ],
      { stdio: [dump, "ignore", "inherit"] },
    );
  } finally {
    closeSync(dump);
  }
}
originalUrl.hostname = "postgres-restored";
const restoredCredential = join(directory, "secrets", "restored-database-url");
writeFileSync(restoredCredential, originalUrl.href, { mode: 0o444, flag: "wx" });
override.secrets = { ...override.secrets, "database-url": { file: restoredCredential } };
writeFileSync(overridePath, JSON.stringify(override));
compose(["run", "--rm", "--no-deps", "upgrade", "node", "dist/main.js", "restore"]);
assert.equal(workState(target), "active,created", "Restore must retain both accepted deliveries.");
compose(["up", "-d", "--wait", "--wait-timeout", "180", "temporal"]);
// A listening frontend socket is insufficient after restoring native membership.
// Require the retained Schedule's native query path before enabling Pleey writers.
const readinessDeadline = Date.now() + 180000;
for (;;) {
  try {
    compose([
      "run",
      "--rm",
      "--no-deps",
      "--entrypoint",
      "sh",
      "temporal-namespace",
      "/pleey/cli.sh",
      "--command-timeout",
      "10s",
      "schedule",
      "describe",
      "--schedule-id",
      `pleey-${config.services["backend-coordination"].environment.TEMPORAL_DEPLOYMENT_NAME}-reconcile-v1`,
    ]);
    break;
  } catch (error) {
    if (Date.now() >= readinessDeadline) throw error;
    await setTimeout(1000);
  }
}
compose(["up", "-d"]);
run(process.execPath, ["docker/compose/distributed.mjs", "coordination", join(directory, "state"), ...options]);
compose(["up", "-d", "--wait", "--wait-timeout", "180"]);
const retryDeadline = AbortSignal.timeout(90000);
while (workState(target) !== "completed,completed") {
  retryDeadline.throwIfAborted();
  await setTimeout(1000, undefined, { signal: retryDeadline });
}
assert.equal(sourceEpoch(), originalEpoch, "Restoration must not invalidate the original database.");
writeFileSync(join(backup, "stores.json"), JSON.stringify(stores, null, 2));
