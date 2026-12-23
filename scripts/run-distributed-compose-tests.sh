#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
for role in BACKEND_HTTP BACKEND_REALTIME BACKEND_WORKER BACKEND_COORDINATION BACKEND_FLEET_CONTROL UPGRADE FRONTEND_WEB E2E; do
	variable="PLEEY_${role}_IMAGE"
	if [[ -z "${!variable:-}" ]]; then
		printf 'Missing candidate image %s\n' "$variable" >&2
		exit 2
	fi
done
command -v flock >/dev/null
# Image acquisition is fixture setup, not part of the browser startup deadline.
if ! docker image inspect "$PLEEY_E2E_IMAGE" >/dev/null 2>&1; then
	docker pull "$PLEEY_E2E_IMAGE"
fi
mkdir -p .cache/compose-tests
directory="$(mktemp -d "$PWD/.cache/compose-tests/run.XXXXXXXX")"
project="pleey-compose-$(basename "$directory" | tr '[:upper:].' '[:lower:]-')"
export PLEEY_TEST_COMPOSE_DISTRIBUTED="$directory"
export COMPOSE_PROJECT_NAME="$project"
compose=(docker compose --env-file "$directory/compose.env"
	-f docker/compose/production.yaml -f docker/compose/production.distributed.yaml
	-f scripts/test-utils/fixtures/distributed-production.compose.yaml -f "$directory/qualification.json")
cleanup() {
	status=$?
	if ((status != 0)); then
		"${compose[@]}" logs --no-color --tail=100 >"$directory/services.log" 2>&1 || true
		"${compose[@]}" logs --no-color temporal >"$directory/temporal.log" 2>&1 || true
		"${compose[@]}" ps --all --format json >"$directory/containers.json" 2>&1 || true
		printf 'Distributed Compose diagnostics retained in %s\n' "$directory" >&2
	fi
	# Fault tests can leave active parties. Force-remove only this disposable project's
	# exact containers before deleting its volumes; never wait for production drain here.
	mapfile -t containers < <(docker ps -aq --filter "label=com.docker.compose.project=$project")
	if ((${#containers[@]})); then docker rm -f "${containers[@]}" >/dev/null; fi
	if ! "${compose[@]}" down --volumes --remove-orphans --timeout 20 >/dev/null; then
		printf 'Cleanup failed for project %s; retained %s.\n' "$project" "$directory" >&2
		exit 1
	fi
	# A restore changes volume bindings; Compose no longer references the original
	# route cache. Remove any remaining volume owned by this disposable project.
	mapfile -t volumes < <(docker volume ls -q --filter "label=com.docker.compose.project=$project")
	if ((${#volumes[@]})); then docker volume rm "${volumes[@]}" >/dev/null; fi
	rm -rf -- "${directory:?}/secrets" "${directory:?}/media"
	if ((status == 0)); then rm -rf -- "$directory"; fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node scripts/test-utils/provision-production-fixture.mjs "$directory"
node --input-type=module <<'JS'
import { randomUUID } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
const directory = process.env.PLEEY_TEST_COMPOSE_DISTRIBUTED;
const path = join(directory, 'compose.env');
const settings = Object.fromEntries((await readFile(path, 'utf8')).trim().split('\n').map(line => line.split('=')));
const listener = createServer();
await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
Object.assign(settings, {
  COMPOSE_PROJECT_NAME: process.env.COMPOSE_PROJECT_NAME,
  PLEEY_TEMPORAL_DEPLOYMENT_NAME: `${process.env.COMPOSE_PROJECT_NAME}-native-coordination`,
  PLEEY_RELEASE_VERSION: `qualification-${randomUUID()}`,
  PLEEY_HOST: 'localhost',
  PLEEY_PUBLIC_ORIGIN: `https://localhost:${port}`,
  PLEEY_HTTP_PORT: '127.0.0.1:0',
  PLEEY_HTTPS_PORT: `127.0.0.1:${port}`,
  PLEEY_CAPABILITY_IMPORTS: 'false',
  PLEEY_DOCKER_SOCKET_GID: String((await stat('/var/run/docker.sock')).gid),
});
await writeFile(path, Object.entries(settings).map(([key,value]) => `${key}=${value}\n`).join(''));
await writeFile(join(directory, 'qualification.json'), JSON.stringify({name: settings.COMPOSE_PROJECT_NAME, services: {}}));
JS
# Native automatic subnet allocation avoids conflicts between independent fixtures.
# No process starts until its exact proxy subnet is used for trusted-proxy settings.
"${compose[@]}" create
PLEEY_TRUSTED_PROXY_CIDRS="$(docker network inspect "${project}_proxy" --format '{{(index .IPAM.Config 0).Subnet}}')"
export PLEEY_TRUSTED_PROXY_CIDRS
"${compose[@]}" up -d
node docker/compose/distributed.mjs coordination "$directory/state" "${compose[@]:2}"
"${compose[@]}" up -d --wait --wait-timeout 240
export NODE_EXTRA_CA_CERTS="$directory/secrets/tls.crt"
(
	cd e2e
	node node_modules/vitest/vitest.mjs run contracts/distributed-compose.spec.ts "$@"
)
# Successful party fixtures finish their parties. Verify ordinary maintenance
# shutdown keeps lifecycle dependencies available until native drain hooks finish.
"${compose[@]}" down --remove-orphans --timeout 20
