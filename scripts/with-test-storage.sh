#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if (($# == 0)); then
	echo 'Provide the test command to run with isolated private S3 storage.' >&2
	exit 2
fi
mkdir -p .cache/storage-tests
directory="$(mktemp -d "$PWD/.cache/storage-tests/run.XXXXXXXX")"
container="pleey-storage-$(basename "$directory" | tr '[:upper:].' '[:lower:]-')"
cleanup() {
	status=$?
	if ((status != 0)); then docker logs "$container" >"$directory/storage.log" 2>&1 || true; fi
	if ! docker rm --force --volumes "$container" >/dev/null; then
		printf 'Could not remove test storage %s; diagnostics: %s\n' "$container" "$directory" >&2
		exit 1
	fi
	if ((status == 0)); then rm -rf -- "$directory"; fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
image="$(docker compose -f docker/compose/development.yaml -f docker/compose/development.storage.yaml config --format json |
	node -e 'let s="";process.stdin.on("data",x=>s+=x).on("end",()=>process.stdout.write(JSON.parse(s).services["media-storage"].image))')"
docker run --detach --name "$container" --publish 127.0.0.1::8333 \
	--volume "$PWD/docker/compose/media/s3.json:/etc/seaweedfs/s3.json:ro" \
	"$image" mini -dir=/data -s3.config=/etc/seaweedfs/s3.json -bucket=pleey-media \
	-webdav=false -admin.ui=false -s3.port.iceberg=0 -s3.port.lance=0 >/dev/null
port="$(docker port "$container" 8333/tcp)"
export FILE_STORAGE_TEST_S3_ENDPOINT="http://127.0.0.1:${port##*:}"
node --input-type=module <<'JS'
import { setTimeout } from 'node:timers/promises';
for (let attempt = 0; attempt < 120; attempt++) {
  try {
    const response = await fetch(process.env.FILE_STORAGE_TEST_S3_ENDPOINT + '/pleey-media', { signal: AbortSignal.timeout(1000) });
    await response.body?.cancel();
    if (response.status === 403) process.exit(0);
  } catch { /* Wait for private S3 readiness. */ }
  await setTimeout(250);
}
throw Error('Isolated private S3 storage did not become ready.');
JS
"$@"
