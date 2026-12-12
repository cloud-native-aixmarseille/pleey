import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
assert(process.env.KUBECONFIG, "Provide the isolated qualification KUBECONFIG.");
const run = (binary, args) => execFileSync(binary, args, { encoding: "utf8", timeout: 240000 });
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
const install = (minimum, exporting) => {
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
  return { realtime, coordination, version };
};
const realtimeDemand = () =>
  raw(
    "/apis/custom.metrics.k8s.io/v1beta1/namespaces/pleey/pods/*/pleey_realtime_room_occupancy?labelSelector=app.kubernetes.io%2Fname%3Dbackend-realtime",
  ).items;
const coordinationDemand = (hpa) =>
  hpa.spec.metrics.map((metric) => {
    const labels = metric.external.metric.selector.matchLabels;
    const query = new URLSearchParams({
      labelSelector: Object.entries(labels)
        .map(([key, value]) => `${key}=${value}`)
        .join(","),
    });
    return raw(`/apis/external.metrics.k8s.io/v1beta1/namespaces/pleey/pleey_coordination_demand?${query}`).items;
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
try {
  install(3, true);
  await until("native role/version metrics and active HPAs", () => {
    const { realtime, coordination, version } = scalers();
    const observations = [realtime, coordination].map((hpa) => ({
      name: hpa.metadata.name,
      active: active(hpa),
      replicas: replicas(hpa),
      conditions: hpa.status?.conditions,
    }));
    assert(
      observations.every((observation) => observation.active && observation.replicas >= 3),
      JSON.stringify(observations),
    );
    const demands = coordinationDemand(coordination);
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
    const { realtime, coordination } = scalers();
    return unavailable(realtime) && unavailable(coordination);
  });
  const stale = scalers();
  const counts = [replicas(stale.realtime), replicas(stale.coordination)];
  // Only now remove the floor that would otherwise mask unsafe reduction.
  install(2, false);
  await until("both HPAs observe the lower floor with unavailable demand", () => {
    const { realtime, coordination } = scalers();
    return [realtime, coordination].every((hpa) => hpa.spec.minReplicas === 2 && unavailable(hpa));
  });
  const failed = scalers();
  assert.equal(
    failed.version.buildID,
    initial.version.buildID,
    "Changing HPA bounds must not replace the executable version.",
  );
  writeFileSync(join(directory, "autoscaling-unavailable.json"), JSON.stringify({ counts, ...failed }, null, 2));
  assert(
    [replicas(failed.realtime), replicas(failed.coordination)].every((count, index) => count >= counts[index]),
    "Missing metrics must not cause reduction; another valid signal may still justify growth.",
  );
  install(2, true);
  exporting = true;
  await until(
    "fresh demand restores ordinary HPA reduction",
    () => {
      const { realtime, coordination } = scalers();
      return [realtime, coordination].every((hpa) => {
        const target = get(`${hpa.spec.scaleTargetRef.kind}/${hpa.spec.scaleTargetRef.name}`);
        return (
          active(hpa) &&
          target.spec.replicas === 2 &&
          target.status?.replicas === 2 &&
          target.status?.readyReplicas === 2
        );
      });
    },
    180000,
  );
  writeFileSync(
    join(directory, "autoscaling-qualified.json"),
    JSON.stringify({ elapsedMs: performance.now() - startedAt, ...scalers() }, null, 2),
  );
} finally {
  if (!exporting) install(2, true);
}
