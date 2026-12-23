#!/usr/bin/env bash
set -euo pipefail
: "${PLEEY_BACKEND_HTTP_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_UPGRADE_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_REALTIME_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_WORKER_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_BUNDLE_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_ADMIN_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_COORDINATION_IMAGE:?Provide the qualified candidate reference}"
: "${PLEEY_BACKEND_FLEET_CONTROL_IMAGE:?Provide the qualified candidate reference}"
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
assert.equal(process.arch, process.env.EXPECTED_ARCHITECTURE);
assert.equal(process.getuid(), 1000);
for (const path of ["/bin/sh", "/bin/bash", "/usr/bin/npm", "/usr/bin/apt-get"]) assert.equal(existsSync(path), false, path);
assert.ok(existsSync("/usr/share/doc/dumb-init/copyright"));
for (const path of ["/usr/bin/ffmpeg", "/usr/bin/ffprobe", "/usr/bin/prlimit", "/usr/share/doc/ffmpeg/copyright"]) assert.equal(existsSync(path), false, path);
const http = createRequire(require.resolve("@pleey/backend-http/runtime"));
assert.throws(() => http.resolve("@pleey/backend-media/testing"));
assert.throws(() => http.resolve("@pleey/upgrade/main"));
const database = require("node:path").dirname(http.resolve("@pleey/backend-database/package.json"));
for (const path of ["drizzle", "previous-migrations", "dist/migrate-database.js"]) assert.equal(existsSync(require("node:path").join(database, path)), false);
const media = createRequire(http.resolve("@pleey/backend-media/infrastructure"));
assert.throws(() => media.resolve("sharp"));
'
printf 'Checking release upgrade image.\n'
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
	--env "EXPECTED_ARCHITECTURE=$architecture" --entrypoint node "$PLEEY_UPGRADE_IMAGE" -e '
const assert = require("node:assert/strict");
assert.equal(process.arch, process.env.EXPECTED_ARCHITECTURE);
assert.equal(process.getuid(), 1000);
const migrate = require("node:module").createRequire(require.resolve("@pleey/upgrade/main"));
const catalog = migrate("@pleey/upgrade/migrations");
assert.ok(catalog.readNativeMigrationCatalog().length > 0);
assert.ok(catalog.readPreviousMigrationCatalog().length > 0);
for (const binary of ["/usr/bin/ffmpeg", "/usr/bin/ffprobe", "/usr/bin/prlimit"]) assert.ok(require("node:fs").existsSync(binary));
assert.throws(() => migrate.resolve("prisma"));
assert.throws(() => migrate.resolve("@pleey/backend-database/testing"));
assert.ok(migrate.resolve("@pleey/backend-identity/application"));
const { dirname, join } = require("node:path");
assert.equal(require("node:fs").existsSync(join(dirname(require.resolve("@pleey/upgrade/main")), "seed/seed.js")), false);
'
qualify_processing() {
	docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges:true \
		--network none --memory 2g --cpus 2 --pids-limit 128 \
		--tmpfs /tmp:rw,noexec,nosuid,size=64m \
		--env "PLEEY_QUALIFICATION_OWNER=$2" \
		--volume "$PWD/scripts/test-utils/qualify-processing-runtime.cjs:/app/qualify-processing-runtime.cjs:ro" \
		--entrypoint node "$1" /app/qualify-processing-runtime.cjs
}
qualify_processing "$PLEEY_UPGRADE_IMAGE" '@pleey/upgrade/main'
for role in realtime worker bundle admin coordination fleet-control; do
	role_key="${role//-/_}"
	variable="PLEEY_BACKEND_${role_key^^}_IMAGE"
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
assert.throws(() => runtime.resolve("@pleey/upgrade/main"));
assert.throws(() => runtime.resolve("socket.io"));
if (role !== "admin") assert.ok(existsSync("/usr/bin/dumb-init"));
if (["realtime", "bundle"].includes(role)) {
  const realtime = createRequire(require.resolve("@pleey/backend-realtime/runtime"));
  const core = createRequire(realtime.resolve("@colyseus/core"));
  const codec = core("msgpackr");
  assert.deepEqual(codec.unpack(codec.pack({ command: "answer", revision: 1 })), { command: "answer", revision: 1 });
}
if (role === "realtime") {
  for (const path of ["/usr/bin/ffmpeg", "/usr/bin/ffprobe", "/usr/bin/prlimit"]) assert.equal(existsSync(path), false, path);
  const media = createRequire(runtime.resolve("@pleey/backend-media/infrastructure"));
  assert.throws(() => media.resolve("sharp"));
}
if (role === "worker") {
  assert.ok(runtime.resolve("@nestjs/mail"));
  assert.throws(() => runtime.resolve("@colyseus/core"));
}
if (role === "admin") assert.ok(runtime.resolve("auth/api"));
if (["realtime", "coordination", "bundle"].includes(role)) {
  const consumer = role === "bundle" ? createRequire(require.resolve("@pleey/backend-realtime/runtime")) : runtime;
  const temporal = createRequire(consumer.resolve("@temporalio/worker"));
  const bridge = temporal("@temporalio/core-bridge");
  assert.ok(bridge);
  const { dirname, join } = require("node:path");
  const bridgeRoot = dirname(temporal.resolve("@temporalio/core-bridge"));
  for (const file of ["Cargo.toml", "Cargo.lock", "licenses/sdk-core/LICENSE.txt",
    "licenses/sdk-core/crates/protos/protos/api_cloud_upstream/LICENSE",
    "licenses/sdk-core/crates/protos/protos/api_upstream/LICENSE"]) {
    assert.ok(existsSync(join(bridgeRoot, file)), file);
  }
  assert.equal(existsSync(join(bridgeRoot, "sdk-core")), false);
}
if (role === "coordination") {
  const path = require("node:path");
  assert.ok(existsSync(path.join(path.dirname(runtime.resolve("@pleey/backend-coordination/runtime")), "workflows/bundle.cjs")));
}
if (role === "fleet-control") {
  assert.ok(runtime("@kubernetes/client-node").KubeConfig);
  assert.ok(existsSync("/usr/share/doc/docker/LICENSE.txt"));
  const { execFileSync } = require("node:child_process");
  assert.match(execFileSync("docker", ["--version"], { encoding: "utf8" }), /^Docker version /);
  assert.match(execFileSync("docker", ["compose", "version", "--short"], { encoding: "utf8" }), /^5\./);
} else assert.equal(existsSync("/usr/local/bin/docker"), false);
'
	if [[ "$role" == worker || "$role" == bundle ]]; then
		qualify_processing "${!variable}" '@pleey/backend-worker/runtime'
	fi
done
printf 'Native production dependencies verified on %s.\n' "$architecture"
