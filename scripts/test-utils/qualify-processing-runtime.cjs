const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { dirname, join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { readFile, mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
for (const file of ["/usr/share/doc/ffmpeg/copyright", "/usr/share/doc/util-linux/copyright"])
  assert.ok(existsSync(file), file);
const owner = createRequire(require.resolve(process.env.PLEEY_QUALIFICATION_OWNER ?? "@pleey/backend-worker/runtime"));
const worker = createRequire(owner.resolve("@pleey/backend-worker/processing"));
const { SharpFfmpegMediaProcessor } = worker("@pleey/backend-worker/processing");
const { Media, MediaOutputPolicy } = worker("@pleey/backend-media/contracts");
const { QuestionMediaPolicy } = worker("@pleey/backend-games/domain");
const { createFileStorage, FileStorageProvider } = worker("@pleey/backend-file-storage/infrastructure");
const { FileReference } = worker("@pleey/backend-file-storage/contracts");
const storage = createRequire(worker.resolve("@pleey/backend-file-storage/infrastructure"));
const bindingDirectory = dirname(storage.resolve("opendal"));
for (const notice of ["LICENSE", "LICENSE-MPL-2.0.txt"]) assert.ok(existsSync(join(bindingDirectory, notice)), notice);
(async () => {
  const directory = await mkdtemp(join(tmpdir(), "pleey-native-"));
  try {
    const processor = new SharpFfmpegMediaProcessor(
      { timeoutMs: 30000, concurrency: 1, memoryLimitMb: 1024 },
      new MediaOutputPolicy(),
    );
    const sharp = worker("sharp");
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "white" } })
      .png()
      .toBuffer();
    const image = await processor.process(
      new QuestionMediaPolicy().profile,
      new Media(null, "image/png", png),
      new AbortController().signal,
    );
    assert.equal(image.mimeType, "image/webp");
    for (const [name, source, mime, extra] of [
      ["audio.wav", "sine=frequency=440:duration=1", "audio/wav", []],
      ["video.mp4", "color=c=red:s=64x64:d=1", "video/mp4", ["-c:v", "libx264", "-pix_fmt", "yuv420p"]],
    ]) {
      const path = join(directory, name);
      execFileSync(
        "ffmpeg",
        ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", source, ...extra, "-y", path],
        { timeout: 10000 },
      );
      const result = await processor.process(
        new QuestionMediaPolicy().profile,
        new Media(null, mime, await readFile(path)),
        new AbortController().signal,
      );
      assert.ok(result.content.length > 0);
      assert.ok(result.durationSeconds > 0);
    }
    const storage = await createFileStorage({
      provider: FileStorageProvider.FILESYSTEM,
      root: directory,
      timeoutMs: 1000,
    });
    const reference = new FileReference("native-binding");
    await storage.create(
      reference,
      (async function* () {
        yield png;
      })(),
      { maximumBytes: png.length, contentType: "image/png" },
    );
    assert.equal((await storage.stat(reference)).size, png.length);
    console.log("Hardened worker: native OpenDAL, Sharp, FFmpeg and FFprobe passed.");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
