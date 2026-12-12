import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2]);
if (!process.env.KUBECONFIG) throw new Error("Provide the isolated test KUBECONFIG.");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const kubectl = (args, input) =>
  execFileSync("kubectl", ["--kubeconfig", process.env.KUBECONFIG, ...args], {
    input,
    stdio: ["pipe", "ignore", "inherit"],
  });
const apply = (resource) => kubectl(["apply", "-f", "-"], JSON.stringify(resource));
const secret = (namespace, name, stringData, type = "Opaque") =>
  apply({
    apiVersion: "v1",
    kind: "Secret",
    metadata: { namespace, name },
    type,
    stringData,
  });
const generate = () => randomBytes(32).toString("hex");
apply({
  apiVersion: "v1",
  kind: "Namespace",
  metadata: {
    name: "pleey",
    labels: {
      "pleey.io/gateway-access": "true",
      "pod-security.kubernetes.io/enforce": "restricted",
      "pod-security.kubernetes.io/enforce-version": "v1.37",
    },
  },
});
const imagePullSecrets = [];
if (process.env.REGISTRY_TOKEN && process.env.REGISTRY_USER) {
  secret(
    "pleey",
    "candidate-pulls",
    {
      ".dockerconfigjson": JSON.stringify({
        auths: {
          "ghcr.io": {
            auth: Buffer.from(`${process.env.REGISTRY_USER}:${process.env.REGISTRY_TOKEN}`).toString("base64"),
          },
        },
      }),
    },
    "kubernetes.io/dockerconfigjson",
  );
  imagePullSecrets.push({ name: "candidate-pulls" });
}
const password = generate();
const valkeyPassword = generate();
const temporalPassword = generate();
const accessKey = generate();
const secretKey = generate();
secret("pleey", "pleey-postgresql-bootstrap", { username: "pleey", password }, "kubernetes.io/basic-auth");
secret("pleey", "pleey-valkey", { password: valkeyPassword });
secret(
  "pleey",
  "pleey-temporal-postgresql",
  { username: "temporal", password: temporalPassword },
  "kubernetes.io/basic-auth",
);
secret("pleey", "pleey-storage", {
  seaweedfs_s3_config: JSON.stringify({
    identities: [
      {
        name: "pleey",
        credentials: [{ accessKey, secretKey }],
        actions: ["Admin", "Read", "Write", "List", "Tagging"],
      },
    ],
  }),
});
secret("pleey", "pleey-runtime", {
  DATABASE_URL: `postgresql://pleey:${password}@pleey-postgresql-rw:5432/pleey?sslmode=verify-full`,
  VALKEY_URL: `redis://default:${valkeyPassword}@pleey-valkey:6379`,
  BETTER_AUTH_SECRET: generate(),
  CAP_SECRET: generate(),
  FLEET_CONTROL_TOKEN: generate(),
  FILE_STORAGE_S3_ACCESS_KEY_ID: accessKey,
  FILE_STORAGE_S3_SECRET_ACCESS_KEY: secretKey,
});
const certificate = join(directory, "tls.crt");
const key = join(directory, "tls.key");
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "2",
    "-keyout",
    key,
    "-out",
    certificate,
    "-subj",
    "/CN=pleey.test",
    "-addext",
    "subjectAltName=DNS:pleey.test,DNS:mailpit.pleey.svc.cluster.local",
  ],
  { stdio: "ignore" },
);
secret(
  "traefik",
  "pleey-test-tls",
  {
    "tls.crt": readFileSync(certificate, "utf8"),
    "tls.key": readFileSync(key, "utf8"),
  },
  "kubernetes.io/tls",
);
secret(
  "pleey",
  "mailpit-tls",
  {
    "tls.crt": readFileSync(certificate, "utf8"),
    "tls.key": readFileSync(key, "utf8"),
  },
  "kubernetes.io/tls",
);
apply({
  apiVersion: "gateway.networking.k8s.io/v1",
  kind: "Gateway",
  metadata: { name: "pleey", namespace: "traefik" },
  spec: {
    gatewayClassName: "traefik",
    listeners: [
      {
        name: "https",
        protocol: "HTTPS",
        port: 8443,
        tls: {
          mode: "Terminate",
          certificateRefs: [{ name: "pleey-test-tls" }],
        },
        allowedRoutes: {
          namespaces: { from: "Selector", selector: { matchLabels: { "pleey.io/gateway-access": "true" } } },
        },
      },
    ],
  },
});
function image(role) {
  const reference = process.env[`PLEEY_${role.toUpperCase().replaceAll("-", "_")}_IMAGE`];
  if (!reference) throw new Error(`Missing ${role} test image.`);
  const at = reference.lastIndexOf("@");
  if (at >= 0)
    return { repository: reference.slice(0, at), digest: reference.slice(at + 1), tag: "", pullPolicy: "IfNotPresent" };
  const colon = reference.lastIndexOf(":");
  return { repository: reference.slice(0, colon), tag: reference.slice(colon + 1), digest: "", pullPolicy: "Never" };
}
writeFileSync(
  join(directory, "values.json"),
  JSON.stringify(
    {
      backend: {
        imagePullSecrets,
        config: {
          environment: {
            FRONTEND_URL: "https://pleey.test",
            PLEEY_CAPABILITY_EMAIL: "true",
            PLEEY_CAPABILITY_MEDIA: "true",
            PLEEY_CAPABILITY_IMPORTS: "true",
            PLEEY_CAPABILITY_CAPTCHA: "true",
            FILE_STORAGE_S3_PUBLIC_ENDPOINT: "https://pleey.test",
            TRUSTED_PROXY_CIDRS: "10.244.0.0/16",
            FEEDBACK_URL: "https://example.com/feedback",
          },
          secrets: Object.fromEntries(
            ["CAP_SECRET", "VALKEY_URL", "FILE_STORAGE_S3_ACCESS_KEY_ID", "FILE_STORAGE_S3_SECRET_ACCESS_KEY"].map(
              (key) => [key, { name: "pleey-runtime", key }],
            ),
          ),
          caBundleSecret: { name: "pleey-postgresql-ca", key: "ca.crt" },
        },
        roles: Object.fromEntries(
          ["http", "realtime", "worker", "bundle", "admin", "upgrade", "coordination", "fleet-control"].map((role) => [
            role,
            {
              image: image(role === "upgrade" ? role : `backend-${role}`),
              ...(role === "worker"
                ? {
                    pools: {
                      email: { queues: ["email"], replicas: 1, concurrency: { email: 2 } },
                      imports: { queues: ["imports"], replicas: 1, concurrency: { imports: 1 } },
                      media: {
                        queues: ["media"],
                        replicas: 1,
                        concurrency: { media: 1 },
                        resources: {
                          requests: { cpu: "100m", memory: "256Mi" },
                          limits: { cpu: "2", memory: "2Gi" },
                        },
                      },
                    },
                  }
                : {}),
            },
          ]),
        ),
      },
      "frontend-web": { image: image("frontend-web"), imagePullSecrets },
      valkey: { enabled: true },
      seaweedfs: { enabled: true },
      routing: { hostname: "pleey.test", media: { enabled: true } },
    },
    null,
    2,
  ),
);
