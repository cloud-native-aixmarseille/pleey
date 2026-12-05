const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { Readable } = require("node:stream");
const http = require("node:http");
const { createRequire } = require("node:module");
const path = require("node:path");

const repositoryRoot = path.resolve(__dirname, "../../..");
const backendRoot = path.join(repositoryRoot, "application/backend/src/platform/file-storage");
const backendRequire = createRequire(path.join(backendRoot, "package.json"));
const { createFileStorage, FileStorageProvider } = backendRequire("@pleey/backend-file-storage/infrastructure");
const { FileReference, FileReadOperation } = backendRequire("@pleey/backend-file-storage/contracts");

// This smoke check only targets the repository's development Compose services.
const config = {
  provider: FileStorageProvider.S3,
  timeoutMs: 2000,
  endpoint: "http://localhost:8333",
  region: "us-east-1",
  bucket: "pleey-media",
  accessKeyId: "pleey-media-dev",
  secretAccessKey: "pleey-media-development-secret",
  virtualHostStyle: false,
  publicEndpoint: "http://media.pleey.localhost",
};
function serviceAddress(service) {
  const id = execFileSync(
    "docker",
    [
      "compose",
      "-f",
      "docker/compose/development.yaml",
      "-f",
      "docker/compose/development.storage.yaml",
      "ps",
      "-q",
      service,
    ],
    {
      cwd: repositoryRoot,
      encoding: "utf8",
    },
  ).trim();
  assert.ok(id, `Start ${service} with development Compose first`);
  const networks = JSON.parse(
    execFileSync("docker", ["inspect", id, "--format", "{{json .NetworkSettings.Networks}}"], { encoding: "utf8" }),
  );
  return Object.values(networks).find((network) => network.Aliases.includes(service)).IPAddress;
}
const deliveryAddress = serviceAddress("media-delivery");
const storageAddress = serviceAddress("media-storage");
config.endpoint = `http://${storageAddress}:8333`;

function read(uri, { origin = false, method = "GET", range } = {}) {
  const url = new URL(uri);
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: origin ? storageAddress : deliveryAddress,
        port: origin ? 8333 : 8080,
        method,
        path: `${url.pathname}${url.search}`,
        headers: { Host: url.host, ...(range ? { Range: range } : {}) },
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }),
        );
      },
    );
    request.on("error", reject);
    request.setTimeout(10000, () => request.destroy(new Error("Media delivery request timed out")));
    request.end();
  });
}

async function main() {
  const storage = await createFileStorage(config);
  const reference = new FileReference(`staging/${randomUUID()}`);
  const content = Buffer.from("private-media-range-probe");
  try {
    await storage.create(reference, Readable.from([content]), {
      contentType: "image/webp",
      maximumBytes: content.length,
    });
    const grant = await storage.grant(reference, FileReadOperation.CONTENT, 60);
    assert.ok(grant);
    const uri = grant.url;
    const unsigned = new URL(uri);
    unsigned.search = "";
    const full = await read(uri);
    assert.equal(full.status, 200, `Signed delivery failed: ${full.body}`);
    assert.deepEqual(full.body, content);
    assert.equal(full.headers["cache-control"], "private, no-store");
    assert.equal(full.headers["content-type"], "image/webp");
    assert.equal(full.headers["access-control-allow-origin"], "*");
    const range = await read(uri, { range: "bytes=0-6" });
    assert.equal(range.status, 206);
    assert.deepEqual(range.body, content.subarray(0, 7));
    assert.equal(range.headers["cache-control"], "private, no-store");
    const signedOrigin = await read(uri, { origin: true });
    assert.equal(signedOrigin.status, 200);
    const denied = await read(unsigned.href);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers["cache-control"], "private, no-store");
    assert.equal((await read(unsigned.href, { origin: true })).status, 403);
    assert.equal((await read(unsigned.href, { range: "bytes=0-6" })).status, 403);
    assert.equal((await read(uri, { method: "HEAD" })).status, 403);
    const tampered = new URL(uri);
    tampered.searchParams.set("X-Amz-Signature", "0".repeat(64));
    assert.equal((await read(tampered.toString())).status, 403);
    const wrongHost = new URL(uri);
    wrongHost.hostname = "wrong-host.example.test";
    assert.equal((await read(wrongHost.toString())).status, 403);
    const expired = await storage.grant(reference, FileReadOperation.CONTENT, 1);
    assert.ok(expired);
    await delay(1500);
    assert.equal((await read(expired.url)).status, 403);
    assert.equal((await read(expired.url, { origin: true })).status, 403);
    assert.equal((await read(expired.url, { range: "bytes=0-6" })).status, 403);
    assert.equal((await read(unsigned.href, { method: "OPTIONS" })).status, 204);
    process.stdout.write(
      "Signed GET, range, origin privacy, CORS, no-store, tampering, expiry, and HEAD replay checks passed.\n",
    );
  } finally {
    await storage.delete(reference);
  }
}
main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
