#!/usr/bin/env bash
set -euo pipefail
: "${PLEEY_BACKEND_HTTP_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_MIGRATE_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_REALTIME_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_WORKER_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_BUNDLE_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_ADMIN_IMAGE:?Provide the qualified candidate reference}"
case "$(uname -m)" in
x86_64) architecture=x64 ;;
aarch64 | arm64) architecture=arm64 ;;
*)
	echo 'Unsupported native validation architecture.' >&2
	exit 1
	;;
esac
printf 'Checking HTTP native dependencies.\n'
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
	--tmpfs /tmp:rw,noexec,nosuid,size=64m \
	--env "EXPECTED_ARCHITECTURE=$architecture" --entrypoint node "$PLEEY_BACKEND_HTTP_IMAGE" -e '
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { existsSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
assert.equal(process.arch, process.env.EXPECTED_ARCHITECTURE);
assert.equal(process.getuid(), 1000);
for (const path of ["/bin/sh", "/bin/bash", "/usr/bin/npm", "/usr/bin/apt-get"]) assert.equal(existsSync(path), false, path);
for (const path of ["/usr/share/doc/ffmpeg/copyright", "/usr/share/doc/dumb-init/copyright"]) assert.ok(existsSync(path), path);
const http = createRequire(require.resolve("@pleey/backend-http/runtime"));
assert.throws(() => http.resolve("@pleey/backend-media/testing"));
const media = createRequire(http.resolve("@pleey/backend-media/infrastructure"));
Promise.resolve().then(async () => {
  const image = await media("sharp")({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer();
  assert.ok(image.length > 0);
  execFileSync("/usr/bin/ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=c=red:s=16x16:d=0.1",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "/tmp/qualification.mp4"], { stdio: "inherit" });
  const probe = JSON.parse(execFileSync("/usr/bin/ffprobe", ["-v", "error", "-show_format", "-of", "json",
    "/tmp/qualification.mp4"], { encoding: "utf8" }));
  assert.ok(Number(probe.format.duration) > 0);
  execFileSync("/usr/bin/prlimit", ["--version"], { stdio: "ignore" });
}).catch(error => { process.stderr.write(String(error) + "\n"); process.exitCode = 1; });
'
printf 'Checking migration image.\n'
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
	--env "EXPECTED_ARCHITECTURE=$architecture" --entrypoint node "$PLEEY_BACKEND_MIGRATE_IMAGE" -e '
const assert = require("node:assert/strict");
assert.equal(process.arch, process.env.EXPECTED_ARCHITECTURE);
assert.equal(process.getuid(), 1000);
const migrate = require("node:module").createRequire(require.resolve("@pleey/backend-migrate/main"));
const catalog = migrate("@pleey/backend-database/migrations");
assert.ok(catalog.readNativeMigrationCatalog().length > 0);
assert.ok(catalog.readPreviousMigrationCatalog().length > 0);
assert.throws(() => migrate.resolve("prisma"));
assert.throws(() => migrate.resolve("@pleey/backend-database/testing"));
assert.ok(migrate.resolve("@pleey/backend-identity/application"));
const { dirname, join } = require("node:path");
assert.equal(require("node:fs").existsSync(join(dirname(require.resolve("@pleey/backend-migrate/main")), "seed/seed.js")), false);
'
for role in realtime worker bundle admin; do
	variable="PLEEY_BACKEND_${role^^}_IMAGE"
	printf 'Checking %s image.\n' "$role"
	docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
		--env "EXPECTED_ARCHITECTURE=$architecture" --env "ROLE=$role" --entrypoint node "${!variable}" -e '
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { existsSync } = require("node:fs");
assert.equal(process.arch, process.env.EXPECTED_ARCHITECTURE);
assert.equal(process.getuid(), 1000);
for (const path of ["/bin/sh", "/bin/bash", "/usr/bin/npm", "/usr/bin/apt-get"]) assert.equal(existsSync(path), false, path);
const role = process.env.ROLE;
const moduleRole = role === "bundle" ? "http" : role;
const entry = role === "admin" ? "main" : "runtime";
const runtime = createRequire(require.resolve(`@pleey/backend-${moduleRole}/${entry}`));
assert.throws(() => runtime.resolve("@pleey/backend-database/testing"));
assert.throws(() => runtime.resolve("@prisma/client"));
assert.throws(() => runtime.resolve("socket.io"));
if (role !== "admin") assert.ok(existsSync("/usr/bin/dumb-init"));
if (["realtime", "bundle"].includes(role)) {
  const realtime = createRequire(require.resolve("@pleey/backend-realtime/runtime"));
  const core = createRequire(realtime.resolve("@colyseus/core"));
  const codec = core("msgpackr");
  assert.deepEqual(codec.unpack(codec.pack({ command: "answer", revision: 1 })), { command: "answer", revision: 1 });
}
if (role === "worker") {
  assert.ok(runtime.resolve("@nestjs/mail"));
  assert.throws(() => runtime.resolve("@colyseus/core"));
}
if (role === "admin") assert.ok(runtime.resolve("auth/api"));
'
done
printf 'Native production dependencies verified on %s.\n' "$architecture"
