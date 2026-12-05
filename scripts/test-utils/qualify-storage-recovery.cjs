const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");

// Used only with the test cluster's synthetic files, never as an operator backup command.
assert.equal(process.env.PLEEY_ISOLATED_STORAGE_TEST, "true");
const load = createRequire(require.resolve("@pleey/backend-worker/runtime"));
const { createFileStorage, FileStorageProvider } = load("@pleey/backend-file-storage/infrastructure");
const { FileReference } = load("@pleey/backend-file-storage/contracts");
const action = process.argv[2];
assert(["capture", "verify", "restore"].includes(action));
const objects = JSON.parse(readFileSync("/fixture/objects.json", "utf8"));

async function main() {
  const storage = await createFileStorage({
    provider: FileStorageProvider.S3,
    endpoint: process.env.FILE_STORAGE_S3_ENDPOINT,
    publicEndpoint: process.env.FILE_STORAGE_S3_ENDPOINT,
    bucket: process.env.FILE_STORAGE_S3_BUCKET,
    region: "us-east-1",
    accessKeyId: process.env.FILE_STORAGE_S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.FILE_STORAGE_S3_SECRET_ACCESS_KEY,
    virtualHostStyle: false,
    timeoutMs: 30000,
  });
  assert(objects.length > 0);
  const snapshot = [];
  for (const object of objects) {
    const reference = new FileReference(object.reference);
    if (action === "restore") {
      assert(reference.value.startsWith("staging/"));
      await storage.delete(reference);
      assert.equal(await storage.stat(reference), null);
      const bytes = Buffer.from(object.content, "base64");
      const restored = await storage.create(
        reference,
        (async function* () {
          yield bytes;
        })(),
        {
          contentType: object.contentType,
          maximumBytes: bytes.length,
        },
      );
      assert.equal(restored.sha256, object.sha256);
    }
    const metadata = await storage.stat(reference);
    assert(metadata && metadata.size <= 5 * 1024 * 1024);
    const chunks = [];
    for await (const chunk of storage.read(reference)) chunks.push(chunk);
    const content = Buffer.concat(chunks);
    assert.equal(content.length, metadata.size);
    const sha256 = createHash("sha256").update(content).digest("hex");
    if (action !== "capture") assert.equal(sha256, object.sha256);
    snapshot.push({
      reference: reference.value,
      contentType: object.contentType,
      sha256,
      content: content.toString("base64"),
    });
  }
  const encoded = JSON.stringify(snapshot);
  assert(encoded.length < 512 * 1024, "Keep the synthetic recovery fixture bounded");
  process.stdout.write(`PLEEY_STORAGE_RECOVERY=${encoded}\n`);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
