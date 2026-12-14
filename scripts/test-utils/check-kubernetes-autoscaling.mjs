import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
assert(process.env.KUBECONFIG, "Provide the isolated qualification KUBECONFIG.");
const run = (binary, args, input) => execFileSync(binary, args, { encoding: "utf8", timeout: 240000, input });
const kubectl = (...args) => run("kubectl", ["-n", "pleey", ...args]);
const get = (resource) => JSON.parse(kubectl("get", resource, "-o", "json"));
const raw = (path) => JSON.parse(kubectl("get", "--raw", path));
const until = async (label, predicate, timeout = 120000) => {
  const deadline = AbortSignal.timeout(timeout);
  let failure;
  while (!deadline.aborted) {
    try {
      if (await predicate()) return;
    } catch (error) {
      failure = error;
    }
    await delay(1000, undefined, { signal: deadline }).catch(() => {});
  }
  throw new Error(`Timed out: ${label}`, { cause: failure });
};
const values = JSON.parse(readFileSync(join(directory, "distributed-values.json"), "utf8"));
values.backend.config.environment.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT =
  "http://prometheus-server.monitoring.svc/api/v1/otlp/v1/metrics";
// Keep the chart's normal CPU requests on the four-CPU CI node. Preserve the
// fixture's 600m CPU scaling threshold independently of that reservation; idle
// control work must not mask missing-demand reduction with unrelated growth.
const realtimeMetrics = JSON.parse(run("helm", ["get", "values", "pleey", "-n", "pleey", "--all", "-o", "json"]))
  .backend.roles.realtime.autoscaling.metrics;
const cpuMetric = realtimeMetrics.find((metric) => metric.type === "Resource" && metric.resource.name === "cpu");
assert(cpuMetric, "The qualification must retain the native CPU scaling signal.");
cpuMetric.resource.target = { type: "AverageValue", averageValue: "600m" };
const metricsEgress = [
  {
    to: [
      {
        namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "monitoring" } },
        podSelector: {
          matchLabels: { "app.kubernetes.io/name": "prometheus", "app.kubernetes.io/component": "server" },
        },
      },
    ],
    ports: [{ protocol: "TCP", port: 9090 }],
  },
];
const workerName = "pleey-backend-worker-maintenance";
const workerResource = `deployment/${workerName}`;
const originalWorker = get(workerResource);
assert.equal(originalWorker.spec.replicas, 1);
// Hold real sweep jobs until the HPA consumes their recorded demand. The one
// fixed relay pool remains independent. This namespace is disposable.
function maintenanceBacklog(action) {
  run(
    "kubectl",
    ["-n", "pleey", "exec", "-i", workerResource, "--", "node", "-", action],
    readFileSync(new URL("./fixtures/maintenance-jobs.cjs", import.meta.url), "utf8"),
  );
}

const install = (minimum, exporting, fixed = false) => {
  values.backend.config.databaseConnectionBudget = { maxConnections: 200, reservedConnections: 72 };
  values.backend.roles.worker.pools.maintenance = fixed
    ? { queues: ["maintenance"], replicas: 1 }
    : {
        queues: ["maintenance"],
        autoscaling: { minReplicas: 1, maxReplicas: 3, targetJobsPerReplica: 4, scaleDownStabilizationSeconds: 30 },
      };
  for (const role of ["realtime", "coordination"]) {
    values.backend.roles[role].autoscaling = {
      enabled: true,
      minReplicas: minimum,
      maxReplicas: 4,
      ...(role === "realtime" ? { metrics: realtimeMetrics } : {}),
      // Shorten only the configurable stabilization/policy interval for this
      // failure-boundary exercise. Production defaults still require load evidence.
      behavior: {
        scaleUp: { stabilizationWindowSeconds: 0, policies: [{ type: "Pods", value: 2, periodSeconds: 15 }] },
        scaleDown: { stabilizationWindowSeconds: 0, policies: [{ type: "Pods", value: 1, periodSeconds: 15 }] },
      },
    };
  }
  values.networkPolicy.externalEgress = exporting ? metricsEgress : [];
  const path = join(directory, "autoscaling-values.json");
  writeFileSync(path, JSON.stringify(values, null, 2));
  const output = run("helm", [
    "upgrade",
    "pleey",
    archive,
    "-n",
    "pleey",
    "--wait",
    "--wait-for-jobs",
    "--timeout",
    "3m",
    "-f",
    "charts/application/ci/distributed-values.yaml",
    "-f",
    "charts/application/ci/distributed-bundled-values.yaml",
    "-f",
    path,
  ]);
  writeFileSync(join(directory, "autoscaling-install.log"), output);
};
const scalers = () => {
  const deployment = get("workerdeployment/pleey-coordination");
  const version = deployment.status?.currentVersion;
  assert(version?.buildID && version.deployment?.name, "Native coordination version must be current.");
  const hpAs = get("hpa").items;
  const coordination = hpAs.find((hpa) => hpa.spec.scaleTargetRef.name === version.deployment.name);
  const realtime = hpAs.find((hpa) => hpa.metadata.name === "pleey-backend-realtime");
  assert(realtime && coordination, "Both native role autoscalers must exist.");
  const worker = hpAs.find((hpa) => hpa.metadata.name === workerName);
  assert(worker, "The maintenance Deployment must have its own HPA.");
  return { realtime, coordination, worker, version };
};
const realtimeDemand = () =>
  raw(
    "/apis/custom.metrics.k8s.io/v1beta1/namespaces/pleey/pods/*/pleey_realtime_room_occupancy?labelSelector=app.kubernetes.io%2Fname%3Dbackend-realtime",
  ).items;
const externalDemand = (hpa) =>
  hpa.spec.metrics.map((metric) => {
    const labels = metric.external.metric.selector.matchLabels;
    const query = new URLSearchParams({
      labelSelector: Object.entries(labels)
        .map(([key, value]) => `${key}=${value}`)
        .join(","),
    });
    return raw(`/apis/external.metrics.k8s.io/v1beta1/namespaces/pleey/${metric.external.metric.name}?${query}`).items;
  });
const active = (hpa) =>
  hpa.status?.conditions?.some((condition) => condition.type === "ScalingActive" && condition.status === "True");
const unavailable = (hpa) =>
  hpa.status?.observedGeneration === hpa.metadata.generation &&
  hpa.status?.currentMetrics?.some((metric) => metric.type === "Pods" || metric.type === "External") === false &&
  hpa.status?.conditions?.some((condition) => condition.type === "ScalingActive");
const replicas = (hpa) => get(`${hpa.spec.scaleTargetRef.kind}/${hpa.spec.scaleTargetRef.name}`).spec.replicas;

const startedAt = performance.now();
let exporting = true;
let held = true;
try {
  maintenanceBacklog("hold");
  install(3, true);
  await until("native role/version metrics and active HPAs", () => {
    const { realtime, coordination, worker, version } = scalers();
    const observations = [realtime, coordination, worker].map((hpa) => ({
      name: hpa.metadata.name,
      active: active(hpa),
      replicas: replicas(hpa),
      conditions: hpa.status?.conditions,
    }));
    assert(
      observations.every((observation) => observation.active && observation.replicas >= 3),
      JSON.stringify(observations),
    );
    const [pool] = externalDemand(worker);
    assert.equal(pool.length, 1);
    assert.equal(get(workerResource).metadata.uid, originalWorker.metadata.uid);
    assert.equal(get(workerResource).status.readyReplicas, 3);
    // The pending cohort is database-wide, even when three Pods report it.
    assert(Number(pool[0].value) >= 12 && Number(pool[0].value) < 24, JSON.stringify(pool));
    const demands = externalDemand(coordination);
    assert(
      demands.every((items) => items.length === 1),
      "Each version/kind has one deduplicated demand series.",
    );
    assert(demands.flat().every((item) => item.metricLabels.temporal_worker_build_id === version.buildID));
    assert.equal(realtimeDemand().length, replicas(realtime), "Every realtime Pod must have fresh demand.");
    return true;
  });
  const initial = scalers();
  // Keep the images, processes and engine available; interrupt only OTLP egress.
  // Keep the floor while the last valid source observations age out. A reduction
  // during that freshness window would be legitimate, not missing-data behavior.
  exporting = false;
  install(3, false);
  await until("stale observations reach HPA as unavailable", () => {
    const { realtime, coordination, worker } = scalers();
    return [realtime, coordination, worker].every(unavailable);
  });
  const stale = scalers();
  const counts = [replicas(stale.realtime), replicas(stale.coordination), replicas(stale.worker)];
  assert.equal(counts[2], 3);
  maintenanceBacklog("resume");
  held = false;
  const releasedAt = performance.now();
  // Only now remove the floor that would otherwise mask unsafe reduction.
  install(2, false);
  await until("HPAs hold without demand beyond the worker stabilization window", () => {
    const { realtime, coordination, worker } = scalers();
    return (
      [realtime, coordination].every((hpa) => hpa.spec.minReplicas === 2 && unavailable(hpa)) &&
      unavailable(worker) &&
      performance.now() - releasedAt > worker.spec.behavior.scaleDown.stabilizationWindowSeconds * 1000
    );
  });
  const failed = scalers();
  assert.equal(
    failed.version.buildID,
    initial.version.buildID,
    "Changing HPA bounds must not replace the executable version.",
  );
  writeFileSync(join(directory, "autoscaling-unavailable.json"), JSON.stringify({ counts, ...failed }, null, 2));
  assert(
    [replicas(failed.realtime), replicas(failed.coordination), replicas(failed.worker)].every(
      (count, index) => count >= counts[index],
    ),
    "Missing metrics must not cause reduction; another valid signal may still justify growth.",
  );
  install(2, true);
  exporting = true;
  await until(
    "fresh demand restores ordinary HPA reduction",
    () => {
      const { realtime, coordination, worker } = scalers();
      return [realtime, coordination, worker].every((hpa) => {
        const target = get(`${hpa.spec.scaleTargetRef.kind}/${hpa.spec.scaleTargetRef.name}`);
        const desired = hpa.spec.minReplicas;
        return (
          active(hpa) &&
          target.spec.replicas === desired &&
          target.status?.replicas === desired &&
          target.status?.readyReplicas === desired
        );
      });
    },
    180000,
  );
  const reduced = scalers();
  install(2, true, true);
  const fixed = get(workerResource);
  assert.equal(fixed.metadata.uid, originalWorker.metadata.uid);
  assert.equal(fixed.spec.replicas, 1);
  assert(!get("hpa").items.some((hpa) => hpa.metadata.name === workerName));
  writeFileSync(
    join(directory, "autoscaling-qualified.json"),
    JSON.stringify(
      {
        elapsedMs: performance.now() - startedAt,
        ...reduced,
        peakWorker: initial.worker,
        fixedWorker: fixed.spec.replicas,
      },
      null,
      2,
    ),
  );
} finally {
  if (held) maintenanceBacklog("resume");
  if (!exporting) install(2, true);
}
