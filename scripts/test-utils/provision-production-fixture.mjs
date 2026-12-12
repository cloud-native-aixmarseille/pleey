import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const directory = resolve(process.argv[2]);
mkdirSync(directory, { recursive: true, mode: 0o700 });
const secretDirectory = join(directory, "secrets");
mkdirSync(secretDirectory, { mode: 0o700 });
const mediaDirectory = join(directory, "media");
mkdirSync(mediaDirectory);
// The parent stays private. Container UID 1000 needs to initialize this disposable data.
chmodSync(mediaDirectory, 0o777);
const generateSecret = () => randomBytes(32).toString("hex");
function writeSecret(name, value) {
  writeFileSync(join(secretDirectory, name), value, { mode: 0o444 });
}
const databasePassword = generateSecret();
const valkeyPassword = generateSecret();
const storageAccessKey = generateSecret();
const storageSecretKey = generateSecret();
writeSecret("postgres-password", databasePassword);
writeSecret("postgres-admin-password", generateSecret());
writeSecret("database-url", `postgresql://pleey:${databasePassword}@postgres:5432/pleey?schema=public`);
for (const name of ["better-auth-secret", "cap-secret", "fleet-control-token", "temporal-postgresql-password"])
  writeSecret(name, generateSecret());
writeSecret("valkey-password", valkeyPassword);
writeSecret("valkey-url", `redis://pleey:${valkeyPassword}@valkey:6379`);
writeSecret(
  "valkey.conf",
  [
    "bind 0.0.0.0",
    "protected-mode no",
    'save ""',
    "appendonly no",
    "user default reset on nopass -@all +ping",
    `user pleey on >${valkeyPassword} ~* &* +@all`,
    "",
  ].join("\n"),
);
writeSecret("storage-access-key", storageAccessKey);
writeSecret("storage-secret-key", storageSecretKey);
writeSecret(
  "storage.json",
  JSON.stringify({
    identities: [
      {
        name: "pleey",
        credentials: [{ accessKey: storageAccessKey, secretKey: storageSecretKey }],
        actions: ["Admin", "Read", "Write", "List", "Tagging"],
      },
    ],
  }),
);
writeSecret("smtp-user", "test");
writeSecret("smtp-password", generateSecret());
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
    join(secretDirectory, "tls.key"),
    "-out",
    join(secretDirectory, "tls.crt"),
    "-subj",
    "/CN=pleey.test",
    "-addext",
    "subjectAltName=DNS:pleey.test,DNS:localhost,DNS:mailpit,DNS:gateway,IP:127.0.0.1",
  ],
  { stdio: "ignore" },
);
chmodSync(join(secretDirectory, "tls.key"), 0o444);
const environment = {
  PLEEY_BACKEND_HTTP_IMAGE: process.env.PLEEY_BACKEND_HTTP_IMAGE ?? "pleey-test/backend-http:local",
  PLEEY_BACKEND_REALTIME_IMAGE: process.env.PLEEY_BACKEND_REALTIME_IMAGE ?? "pleey-test/backend-realtime:local",
  PLEEY_BACKEND_WORKER_IMAGE: process.env.PLEEY_BACKEND_WORKER_IMAGE ?? "pleey-test/backend-worker:local",
  PLEEY_BACKEND_COORDINATION_IMAGE:
    process.env.PLEEY_BACKEND_COORDINATION_IMAGE ?? "pleey-test/backend-coordination:local",
  PLEEY_BACKEND_FLEET_CONTROL_IMAGE:
    process.env.PLEEY_BACKEND_FLEET_CONTROL_IMAGE ?? "pleey-test/backend-fleet-control:local",
  PLEEY_BACKEND_BUNDLE_IMAGE: process.env.PLEEY_BACKEND_BUNDLE_IMAGE ?? "pleey-test/backend-bundle:local",
  PLEEY_BACKEND_ADMIN_IMAGE: process.env.PLEEY_BACKEND_ADMIN_IMAGE ?? "pleey-test/backend-admin:local",
  PLEEY_UPGRADE_IMAGE: process.env.PLEEY_UPGRADE_IMAGE ?? "pleey-test/upgrade:local",
  PLEEY_FRONTEND_WEB_IMAGE: process.env.PLEEY_FRONTEND_WEB_IMAGE ?? "pleey-test/frontend-web:local",
  PLEEY_E2E_IMAGE: process.env.PLEEY_E2E_IMAGE ?? "pleey-test/e2e:local",
  PLEEY_HOST: "pleey.test",
  PLEEY_CAPABILITY_IMPORTS: "true",
  PLEEY_PUBLIC_ORIGIN: "https://pleey.test:8443",
  PLEEY_FEEDBACK_URL: "https://example.com/fixture-feedback",
  // An unavailable optional collector must not prevent startup or game delivery.
  PLEEY_OTLP_ENDPOINT: "http://127.0.0.1:14318",
  PLEEY_TRUSTED_PROXY_CIDRS: "172.16.0.0/12",
  PLEEY_SMTP_HOST: "mailpit",
  PLEEY_SMTP_PORT: "1025",
  PLEEY_SMTP_FROM: "noreply@pleey.test",
  PLEEY_SECRETS_DIRECTORY: secretDirectory,
  PLEEY_STORAGE_DIRECTORY: mediaDirectory,
};
writeFileSync(
  join(directory, "compose.env"),
  Object.entries(environment)
    .map(([key, value]) => `${key}=${value}\n`)
    .join(""),
);
