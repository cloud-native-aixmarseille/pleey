import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const directory = resolve(process.argv[2]);
const archive = resolve(process.argv[3]);
assert(process.env.KUBECONFIG, "Provide the isolated qualification KUBECONFIG.");
assert(process.env.PLEEY_E2E_IMAGE, "Provide the candidate E2E image.");
const run = (command, args, input) =>
  execFileSync(command, args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
  });
const kubectl = (args, input) => run("kubectl", ["-n", "pleey", ...args], input);
const apply = (resource) => kubectl(["apply", "-f", "-"], JSON.stringify(resource));

run("node", ["scripts/test-utils/prepare-distributed-kubernetes-fixture.mjs", directory]);
const values = JSON.parse(readFileSync(join(directory, "distributed-values.json"), "utf8"));
const log = openSync(join(directory, "distributed-install.log"), "w");
const installation = spawn(
  "helm",
  [
    "upgrade",
    "--install",
    "pleey",
    archive,
    "-n",
    "pleey",
    "--wait",
    "--wait-for-jobs",
    "--timeout",
    // Cold Temporal schema/namespace bootstrap can leave the native worker
    // controller in its exponential retry backoff (up to 1,000 seconds).
    "20m",
    "-f",
    "charts/application/ci/distributed-values.yaml",
    "-f",
    "charts/application/ci/distributed-bundled-values.yaml",
    "-f",
    join(directory, "distributed-values.json"),
  ],
  { stdio: ["ignore", log, log] },
);
const completed = once(installation, "exit");
try {
  // The upstream CA appears during a fresh install; serving roles wait for this read-only bundle.
  run("node", ["scripts/test-utils/prepare-distributed-kubernetes-fixture.mjs", directory, "--trust"]);
  const [code] = await completed;
  assert.equal(code, 0, "Distributed installation failed; inspect distributed-install.log");
} finally {
  if (installation.exitCode === null && installation.signalCode === null) {
    installation.kill("SIGTERM");
    await completed;
  }
  closeSync(log);
}

// Helm does not establish that a custom controller has promoted the new template.
// Wait for native observed-generation and routing evidence before capturing a rollout baseline.
const promotionDeadline = AbortSignal.timeout(360000);
for (;;) {
  const deployment = JSON.parse(kubectl(["get", "workerdeployment/pleey-coordination", "-o", "json"]));
  const state = deployment.status;
  if (
    state?.observedGeneration === deployment.metadata.generation &&
    state.currentVersion?.buildID &&
    state.currentVersion.buildID === state.targetVersion?.buildID &&
    state.conditions?.some((condition) => condition.type === "Ready" && condition.status === "True")
  )
    break;
  await delay(1000, undefined, { signal: promotionDeadline });
}

const name = "pleey-distributed-qualification";
const labels = { "app.kubernetes.io/instance": "pleey", "app.kubernetes.io/name": name };
const fleetRole = JSON.parse(kubectl(["get", "role/pleey-backend-fleet-control", "-o", "json"]));
for (const resource of [
  { apiVersion: "v1", kind: "ServiceAccount", metadata: { name }, automountServiceAccountToken: false },
  {
    apiVersion: "rbac.authorization.k8s.io/v1",
    kind: "Role",
    metadata: { name },
    rules: [
      { apiGroups: [""], resources: ["pods"], verbs: ["get", "list"] },
      { apiGroups: [""], resources: ["pods/exec"], verbs: ["get", "create"] },
      {
        apiGroups: ["rbac.authorization.k8s.io"],
        resources: ["roles"],
        resourceNames: ["pleey-backend-fleet-control"],
        // This disposable Job revokes and restores only the application's fleet Role.
        verbs: ["get", "patch", "escalate"],
      },
      {
        apiGroups: ["apps"],
        resources: ["deployments"],
        resourceNames: ["pleey-backend-fleet-control"],
        verbs: ["get", "patch"],
      },
      {
        apiGroups: ["apps.kruise.io"],
        resources: ["clonesets"],
        resourceNames: ["pleey-backend-realtime"],
        verbs: ["get", "patch"],
      },
      {
        apiGroups: ["temporal.io"],
        resources: ["workerdeployments"],
        resourceNames: ["pleey-coordination"],
        verbs: ["get", "patch"],
      },
    ],
  },
  {
    apiVersion: "rbac.authorization.k8s.io/v1",
    kind: "RoleBinding",
    metadata: { name },
    subjects: [{ kind: "ServiceAccount", namespace: "pleey", name }],
    roleRef: { apiGroup: "rbac.authorization.k8s.io", kind: "Role", name },
  },
  {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: { name },
    spec: {
      podSelector: { matchLabels: labels },
      policyTypes: ["Ingress", "Egress"],
      ingress: [],
      egress: [
        {
          to: [
            {
              namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "kube-system" } },
              podSelector: { matchLabels: { "k8s-app": "kube-dns" } },
            },
          ],
          ports: [
            { protocol: "UDP", port: 53 },
            { protocol: "TCP", port: 53 },
          ],
        },
        {
          to: [
            {
              namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": "traefik" } },
              podSelector: { matchLabels: { "app.kubernetes.io/name": "traefik" } },
            },
          ],
          ports: [{ protocol: "TCP", port: 8443 }],
        },
        {
          to: [{ podSelector: { matchLabels: { "cnpg.io/cluster": "pleey-postgresql" } } }],
          ports: [{ protocol: "TCP", port: 5432 }],
        },
        {
          to: [
            {
              podSelector: {
                matchLabels: {
                  "app.kubernetes.io/instance": "pleey",
                  "app.kubernetes.io/name": "temporal",
                  "app.kubernetes.io/component": "frontend",
                },
              },
            },
          ],
          ports: [{ protocol: "TCP", port: 7233 }],
        },
        ...values.networkPolicy.fleetApiEgress,
      ],
    },
  },
  {
    apiVersion: "networking.k8s.io/v1",
    kind: "NetworkPolicy",
    metadata: { name: `${name}-temporal` },
    spec: {
      podSelector: {
        matchLabels: {
          "app.kubernetes.io/instance": "pleey",
          "app.kubernetes.io/name": "temporal",
          "app.kubernetes.io/component": "frontend",
        },
      },
      policyTypes: ["Ingress"],
      ingress: [{ from: [{ podSelector: { matchLabels: labels } }], ports: [{ protocol: "TCP", port: 7233 }] }],
    },
  },
  {
    apiVersion: "cilium.io/v2",
    kind: "CiliumNetworkPolicy",
    metadata: { name },
    spec: {
      endpointSelector: { matchLabels: labels },
      egress: [
        {
          toEntities: ["kube-apiserver"],
          toPorts: [
            {
              ports: [
                { port: "6443", protocol: "TCP" },
                { port: "443", protocol: "TCP" },
              ],
            },
          ],
        },
      ],
    },
  },
])
  apply(resource);

try {
  apply({
    apiVersion: "batch/v1",
    kind: "Job",
    metadata: { name },
    spec: {
      backoffLimit: 0,
      activeDeadlineSeconds: 900,
      template: {
        metadata: { labels },
        spec: {
          serviceAccountName: name,
          automountServiceAccountToken: false,
          restartPolicy: "Never",
          imagePullSecrets: values.backend.imagePullSecrets ?? [],
          securityContext: {
            runAsNonRoot: true,
            runAsUser: 1000,
            runAsGroup: 1000,
            fsGroup: 1000,
            seccompProfile: { type: "RuntimeDefault" },
          },
          containers: [
            {
              name: "qualification",
              image: process.env.PLEEY_E2E_IMAGE,
              imagePullPolicy: process.env.PLEEY_E2E_IMAGE.includes("@sha256:") ? "IfNotPresent" : "Never",
              command: [
                "node",
                "/workspace/e2e/node_modules/vitest/vitest.mjs",
                "run",
                "contracts/distributed-kubernetes.spec.ts",
                "--no-fsModuleCache",
                ...process.argv.slice(4),
              ],
              env: [
                { name: "PLEEY_TEST_KUBERNETES_DISTRIBUTED", value: "true" },
                { name: "PLEEY_TEST_TEMPORAL_ADDRESS", value: values.backend.config.environment.TEMPORAL_ADDRESS },
                { name: "PLEEY_TEST_TEMPORAL_NAMESPACE", value: values.backend.config.environment.TEMPORAL_NAMESPACE },
                { name: "XDG_DATA_HOME", value: "/tmp/vitest-data" },
                { name: "DATABASE_URL", valueFrom: { secretKeyRef: { name: "pleey-runtime", key: "DATABASE_URL" } } },
                { name: "DATABASE_MAX_CONNECTIONS", value: "2" },
                { name: "NODE_EXTRA_CA_CERTS", value: "/etc/pleey/ca-bundle.pem" },
              ],
              securityContext: {
                allowPrivilegeEscalation: false,
                readOnlyRootFilesystem: true,
                capabilities: { drop: ["ALL"] },
              },
              resources: { requests: { cpu: "250m", memory: "512Mi" }, limits: { cpu: "2", memory: "2Gi" } },
              volumeMounts: [
                { name: "api", mountPath: "/var/run/secrets/kubernetes.io/serviceaccount", readOnly: true },
                { name: "ca", mountPath: "/etc/pleey", readOnly: true },
                { name: "temporary", mountPath: "/tmp" },
                { name: "vite", mountPath: "/workspace/e2e/node_modules/.vite" },
                { name: "config", mountPath: "/workspace/e2e/node_modules/.vite-temp" },
              ],
            },
          ],
          volumes: [
            {
              name: "api",
              projected: {
                defaultMode: 0o440,
                sources: [
                  { serviceAccountToken: { expirationSeconds: 600, path: "token" } },
                  { configMap: { name: "kube-root-ca.crt", items: [{ key: "ca.crt", path: "ca.crt" }] } },
                  { downwardAPI: { items: [{ path: "namespace", fieldRef: { fieldPath: "metadata.namespace" } }] } },
                ],
              },
            },
            {
              name: "ca",
              secret: { secretName: "pleey-trusted-ca", items: [{ key: "ca.crt", path: "ca-bundle.pem" }] },
            },
            { name: "temporary", emptyDir: { sizeLimit: "256Mi" } },
            { name: "vite", emptyDir: { sizeLimit: "128Mi" } },
            { name: "config", emptyDir: { sizeLimit: "64Mi" } },
          ],
        },
      },
    },
  });
  try {
    const deadline = AbortSignal.timeout(910000);
    for (;;) {
      const state = JSON.parse(kubectl(["get", `job/${name}`, "-o", "json"])).status;
      const terminal = state.conditions?.find(
        (condition) => condition.status === "True" && ["Complete", "Failed"].includes(condition.type),
      );
      if (terminal) {
        assert.equal(terminal.type, "Complete", "Distributed qualification failed; inspect its log.");
        break;
      }
      await delay(500, undefined, { signal: deadline });
    }
  } finally {
    writeFileSync(
      join(directory, "distributed-qualification.log"),
      kubectl(["logs", `job/${name}`, "--all-containers", "--tail=200"]),
    );
  }
} finally {
  // Restore permissions even if the Job exceeds its deadline before its own teardown.
  kubectl([
    "patch",
    "role/pleey-backend-fleet-control",
    "--type=merge",
    "-p",
    JSON.stringify({ rules: fleetRole.rules }),
  ]);
  // The whole cluster is disposable, but credentials and mutation permissions do not outlive this test.
  kubectl(["delete", "networkpolicy", `${name}-temporal`, "--ignore-not-found"]);
  kubectl([
    "delete",
    "job,serviceaccount,role,rolebinding,networkpolicy,ciliumnetworkpolicy",
    name,
    "--ignore-not-found",
    "--wait=true",
  ]);
}
