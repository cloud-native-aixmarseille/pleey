import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { isIPv6 } from "node:net";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2]);
if (!process.env.KUBECONFIG) throw new Error("Provide the isolated test KUBECONFIG.");
const kubectl = (args, input) =>
  execFileSync("kubectl", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] });
const get = (args) => JSON.parse(kubectl([...args, "-o", "json"]));
const apply = (resource) => kubectl(["apply", "-f", "-"], JSON.stringify(resource));
if (process.argv[3] === "--trust") {
  kubectl(["wait", "--for=create", "secret/pleey-postgresql-ca", "-n", "pleey", "--timeout=60s"]);
  const certificate = get(["get", "secret", "pleey-postgresql-ca", "-n", "pleey"]);
  const databaseCA = Buffer.from(certificate.data["ca.crt"], "base64").toString("utf8");
  apply({
    apiVersion: "v1",
    kind: "Secret",
    metadata: { name: "pleey-trusted-ca", namespace: "pleey" },
    stringData: { "ca.crt": `${databaseCA}\n${readFileSync(join(directory, "tls.crt"), "utf8")}` },
  });
  process.exit(0);
}
const values = JSON.parse(readFileSync(join(directory, "values.json"), "utf8"));
// Keep this independent release exercise out of the earlier browser/crash/restore database.
// Its paused fixtures remain intact; distributed scenarios own and finish their own parties.
const databaseName = "qualification_distributed";
const primary = get(["get", "cluster/pleey-postgresql", "-n", "pleey"]).status.currentPrimary;
const sql = (statement) =>
  kubectl(
    [
      "-n",
      "pleey",
      "exec",
      "-i",
      primary,
      "-c",
      "postgres",
      "--",
      "psql",
      "-X",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      "postgres",
    ],
    statement,
  );
if (sql(`SELECT 1 FROM pg_database WHERE datname = '${databaseName}';`).trim() !== "1")
  sql(`CREATE DATABASE ${databaseName} OWNER pleey;`);
const credentials = get(["get", "secret/pleey-runtime", "-n", "pleey"]).data;
const databaseUrl = new URL(Buffer.from(credentials.DATABASE_URL, "base64").toString("utf8"));
databaseUrl.pathname = `/${databaseName}`;
credentials.DATABASE_URL = Buffer.from(databaseUrl.href).toString("base64");
apply({ apiVersion: "v1", kind: "Secret", metadata: { name: "pleey-runtime", namespace: "pleey" }, data: credentials });
// The normal chart migration Job's identity includes this configuration revision.
values.backend.config.secretRevision = "qualification-distributed";
const api = get(["get", "service", "kubernetes", "-n", "default"]);
const endpoints = get(["get", "endpointslices", "-n", "default", "-l", "kubernetes.io/service-name=kubernetes"]);
const addresses = new Set([
  api.spec.clusterIP,
  ...endpoints.items.flatMap((slice) => slice.endpoints.flatMap((endpoint) => endpoint.addresses)),
]);
const ports = new Set([443, ...endpoints.items.flatMap((slice) => slice.ports.map(({ port }) => port))]);
// This fixture runs on Cilium. Its default CIDR rules exclude control-plane nodes.
// Keep the cluster-specific permission outside the portable application chart.
apply({
  apiVersion: "cilium.io/v2",
  kind: "CiliumNetworkPolicy",
  metadata: { name: "pleey-fleet-api", namespace: "pleey" },
  spec: {
    endpointSelector: {
      matchLabels: { "app.kubernetes.io/instance": "pleey", "app.kubernetes.io/name": "backend-fleet-control" },
    },
    egress: [
      {
        toEntities: ["kube-apiserver"],
        toPorts: [{ ports: [...ports].map((port) => ({ port: String(port), protocol: "TCP" })) }],
      },
    ],
  },
});
values.networkPolicy = {
  fleetApiEgress: [
    {
      to: [...addresses].map((address) => ({ ipBlock: { cidr: `${address}/${isIPv6(address) ? 128 : 32}` } })),
      ports: [...ports].map((port) => ({ protocol: "TCP", port })),
    },
  ],
};
Object.assign(values.backend.config.environment, {
  PLEEY_CAPABILITY_EMAIL: "false",
  PLEEY_CAPABILITY_MEDIA: "false",
  PLEEY_CAPABILITY_IMPORTS: "false",
  PLEEY_CAPABILITY_CAPTCHA: "false",
  PLEEY_CAPABILITY_DISTRIBUTED_PARTIES: "true",
  TEMPORAL_ADDRESS: "pleey-temporal-frontend.pleey.svc.cluster.local:7233",
  TEMPORAL_NAMESPACE: "pleey",
  TEMPORAL_TLS: "false",
});
values.backend.config.caBundleSecret = { name: "pleey-trusted-ca", key: "ca.crt" };
values.backend.config.secrets.FLEET_CONTROL_TOKEN = { name: "pleey-runtime", key: "FLEET_CONTROL_TOKEN" };
values.backend.config.secrets.VALKEY_URL = { name: "pleey-runtime", key: "VALKEY_URL" };
for (const role of ["http", "realtime", "worker"]) values.backend.roles[role].enabled = true;
values.backend.roles.bundle.enabled = false;
values.backend.roles.realtime.replicas = 2;
values.backend.roles.coordination.enabled = true;
values.backend.roles["fleet-control"].enabled = true;
values.backend.roles.worker.pools = {
  coordination: { queues: ["coordination"], concurrency: { coordination: 4 }, replicas: 1, databaseMaxConnections: 2 },
};
values.seaweedfs.enabled = false;
values.valkey.enabled = true;
values.routing.media.enabled = false;
writeFileSync(join(directory, "distributed-values.json"), JSON.stringify(values, null, 2));
// Reach the actual Gateway by the public hostname. TLS verification remains on.
const gateway = get(["get", "service", "traefik", "-n", "traefik"]);
const dns = get(["get", "configmap", "coredns", "-n", "kube-system"]);
const host = `hosts {\n        ${gateway.spec.clusterIP} pleey.test\n        fallthrough\n    }\n    `;
if (!dns.data.Corefile.includes("pleey.test")) {
  dns.data.Corefile = dns.data.Corefile.replace("kubernetes cluster.local", `${host}kubernetes cluster.local`);
  apply(dns);
}
