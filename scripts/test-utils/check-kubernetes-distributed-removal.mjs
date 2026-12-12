import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
assert(process.env.KUBECONFIG, "Provide the isolated qualification KUBECONFIG.");
const run = (command, args, input) =>
  execFileSync(command, args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] });
const kubectl = (args, input) => run("kubectl", ["-n", "pleey", ...args], input);
const get = (args) => JSON.parse(kubectl(["get", ...args, "-o", "json"]));
const uid = (resource) => kubectl(["get", resource, "-o", "jsonpath={.metadata.uid}"]);
const cluster = get(["cluster/pleey-postgresql"]);
const primary = cluster.status.currentPrimary;
const databaseUrl = new URL(Buffer.from(get(["secret/pleey-runtime"]).data.DATABASE_URL, "base64").toString("utf8"));
const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
assert(databaseName, "The removal rehearsal must inspect the application's configured database.");
const sql = (statement) =>
  kubectl(
    ["exec", "-i", primary, "-c", "postgres", "--", "psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", databaseName],
    statement,
  );
const label = (role) => `app.kubernetes.io/instance=pleey,app.kubernetes.io/name=${role}`;
const fingerprint = () =>
  createHash("sha256")
    .update(
      sql(`
SELECT json_agg(t ORDER BY id) FROM parties t;
SELECT json_agg(t ORDER BY id) FROM round_executions t;
SELECT json_agg(t ORDER BY id) FROM scores t;
SELECT json_agg(t ORDER BY command_id) FROM party_command_receipts t;
SELECT authority_epoch FROM installation_state WHERE id = 1;
SELECT json_agg(t ORDER BY id) FROM drizzle.__drizzle_migrations t;
`),
    )
    .digest("hex");

// This scenario removes only the disposable release created by the chart qualification.
// An actual maintenance window must close admissions and let its parties finish first.
assert.equal(Number(sql("SELECT count(*) FROM parties WHERE status <> 'ended';")), 0);
assert.equal(get(["hpa", "-l", "app.kubernetes.io/instance=pleey"]).items.length, 0);
const retained = fingerprint();
const controllers = ["clonesets.apps.kruise.io", "workerdeployments.temporal.io", "connections.temporal.io"].map(
  (name) => ({ name, uid: uid(`crd/${name}`) }),
);
const retainedValues = join(directory, "distributed-removal-values.json");
writeFileSync(retainedValues, run("helm", ["get", "values", "pleey", "-n", "pleey", "-o", "json"]), { mode: 0o600 });

function stopDeployments(role) {
  kubectl(["scale", "deployment", "-l", label(role), "--replicas=0"]);
  // Security/storage probe Jobs share role labels but are not Deployment pods.
  kubectl(["wait", "pod", "-l", `${label(role)},pod-template-hash`, "--for=delete", "--timeout=90s"]);
}
function schedule(action) {
  // Use the packaged native client with the deployment's own TLS/authentication settings.
  // Print only the paused state, never connection credentials or workflow payloads.
  return JSON.parse(
    kubectl(
      ["exec", "-i", "deployment/pleey-backend-fleet-control", "--", "node", "-", action],
      `
const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const load = require('node:module').createRequire(require.resolve('@pleey/backend-fleet-control/runtime'));
const {Client, Connection} = load('@temporalio/client');
(async () => {
  const connection = await Connection.connect({address: process.env.TEMPORAL_ADDRESS,
    tls: process.env.TEMPORAL_TLS === 'true', apiKey: process.env.TEMPORAL_API_KEY, connectTimeout: 10000});
  try {
    await connection.withDeadline(Date.now() + 150000, async () => {
      const client = new Client({connection, namespace: process.env.TEMPORAL_NAMESPACE});
      const deployment = process.env.TEMPORAL_DEPLOYMENT_NAME;
      const handle = client.schedule.getHandle('pleey-' + deployment + '-reconcile-v1');
      if (process.argv[2] === 'pause') {
        await handle.pause('Release maintenance qualification');
        const deadline = AbortSignal.timeout(140000);
        for (;;) {
          const running = [];
          for await (const workflow of client.workflow.list({query:
            'ExecutionStatus = "Running" AND TaskQueue = "' + deployment + '-coordination-v1"'}))
            running.push(workflow);
          if (!running.length) break;
          await delay(500, undefined, {signal: deadline});
        }
      } else if (process.argv[2] === 'resume') await handle.unpause('Release maintenance complete');
      const description = await handle.describe();
      assert.equal(description.state.paused, process.argv[2] !== 'resume');
      process.stdout.write(JSON.stringify({paused: description.state.paused}));
    });
  } finally { await connection.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
`,
    ),
  );
}

stopDeployments("frontend-web");
stopDeployments("backend-http");
kubectl(["scale", "cloneset/pleey-backend-realtime", "--replicas=0"]);
kubectl(["wait", "pod", "-l", label("backend-realtime"), "--for=delete", "--timeout=180s"]);
stopDeployments("backend-worker");
assert.equal(schedule("pause").paused, true);

const startedAt = Date.now();
// Native finalizers need a live Temporal frontend. Removing everything in parallel
// can strand those finalizers after the bundled server has already stopped.
// Temporal retains stopped pollers in its native history for five minutes by default.
// Preserve that safety window; a retry after a client timeout must remain safe.
kubectl(["delete", "workerdeployment/pleey-coordination", "--ignore-not-found", "--wait=true", "--timeout=420s"]);
kubectl(["delete", "connection/pleey-coordination", "--ignore-not-found", "--wait=true", "--timeout=90s"]);
const removalMs = Date.now() - startedAt;
assert.equal(get(["pods", "-l", label("backend-coordination")]).items.length, 0);
stopDeployments("backend-fleet-control");
run("helm", ["uninstall", "pleey", "-n", "pleey", "--wait", "--timeout", "3m"]);
assert.equal(get(["cluster/pleey-postgresql"]).metadata.uid, cluster.metadata.uid);
for (const controller of controllers) assert.equal(uid(`crd/${controller.name}`), controller.uid);
assert.equal(fingerprint(), retained);

run("helm", [
  "install",
  "pleey",
  archive,
  "-n",
  "pleey",
  "-f",
  retainedValues,
  "--wait",
  "--wait-for-jobs",
  "--timeout",
  "8m",
]);
// Fleet startup preserves an intentional native pause. Reinstallation must not
// silently resume maintenance, or leave two schedules with competing epochs.
assert.equal(schedule("inspect").paused, true);
assert.equal(schedule("resume").paused, false);
const deadline = AbortSignal.timeout(240000);
for (;;) {
  const deployment = get(["workerdeployment/pleey-coordination"]);
  const state = deployment.status;
  if (
    state?.observedGeneration === deployment.metadata.generation &&
    state.currentVersion?.buildID &&
    state.currentVersion.buildID === state.targetVersion?.buildID &&
    state.conditions?.some((condition) => condition.type === "Ready" && condition.status === "True")
  )
    break;
  await delay(1000, undefined, { signal: deadline });
}
assert.equal(fingerprint(), retained);
writeFileSync(
  join(directory, "distributed-removal.log"),
  JSON.stringify(
    {
      removalMs,
      retainedDatabase: cluster.metadata.uid,
      preservedGameHistory: true,
      retainedSharedControllers: controllers.map((controller) => controller.name),
      scheduleResumed: true,
    },
    null,
    2,
  ),
);
