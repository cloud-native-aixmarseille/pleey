#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if (($# == 0)); then
	echo 'Provide the native test command to run with PostgreSQL, Valkey, Temporal and TLS routing.' >&2
	exit 2
fi
mkdir -p .cache/distributed-tests
directory="$(mktemp -d "$PWD/.cache/distributed-tests/run.XXXXXXXX")"
project="pleey-distributed-$(basename "$directory" | tr '[:upper:].' '[:lower:]-')"
export PLEEY_TEST_SERVICE_DIRECTORY="$directory"
export PLEEY_TEST_ROUTES_DIRECTORY="$directory/routes"
# Test services never inherit an operator's external Temporal or database settings.
export PLEEY_TEMPORAL_POSTGRES_HOST=postgres PLEEY_TEMPORAL_POSTGRES_PORT=5432
export PLEEY_TEMPORAL_POSTGRES_USER=pleey_temporal PLEEY_TEMPORAL_DATABASE=temporal
export PLEEY_TEMPORAL_VISIBILITY_DATABASE=temporal_visibility PLEEY_TEMPORAL_TLS=false
mkdir -m 755 "$PLEEY_TEST_ROUTES_DIRECTORY"
compose=(docker compose --project-name "$project" --project-directory "$PWD/docker/compose"
	-f "$PWD/docker/compose/temporal.yaml" -f "$PWD/scripts/test-utils/fixtures/distributed-services.compose.yaml")
if [[ "${PLEEY_TEST_DEDICATED_TEMPORAL_DB:-false}" == true ]]; then
	export PLEEY_TEMPORAL_POSTGRES_HOST=temporal-postgres
	compose+=(-f "$PWD/scripts/test-utils/fixtures/distributed-temporal-database.compose.yaml")
fi
cleanup() {
	status=$?
	if ((status != 0)); then "${compose[@]}" logs --no-color >"$directory/services.log" 2>&1 || true; fi
	if ! "${compose[@]}" down --volumes --remove-orphans --timeout 20 >/dev/null; then
		printf 'Could not remove test project %s; diagnostics: %s\n' "$project" "$directory" >&2
		exit 1
	fi
	if ((status == 0)); then rm -rf -- "$directory"; fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
openssl rand -hex 24 >"$directory/postgres-password"
openssl rand -hex 24 >"$directory/temporal-password"
# Container UIDs differ. The parent directory remains private on the host.
chmod 644 "$directory/postgres-password" "$directory/temporal-password"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=localhost' \
	-addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
	-keyout "$PLEEY_TEST_ROUTES_DIRECTORY/qualification.key" \
	-out "$PLEEY_TEST_ROUTES_DIRECTORY/qualification.crt" >"$directory/certificate.log" 2>&1
chmod 644 "$PLEEY_TEST_ROUTES_DIRECTORY/qualification.key"
cat >"$PLEEY_TEST_ROUTES_DIRECTORY/qualification-tls.yaml" <<'YAML'
tls:
  certificates:
    - certFile: /routes/qualification.crt
      keyFile: /routes/qualification.key
YAML
PLEEY_TEST_PROXY_PORT="$(
	node --input-type=module <<'JS'
import { createServer } from 'node:net';
const server = createServer();
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(String(server.address().port));
  server.close();
});
JS
)"
export PLEEY_TEST_PROXY_PORT
"${compose[@]}" up --detach --wait --wait-timeout 180 postgres valkey temporal traefik
"${compose[@]}" run --rm --no-deps temporal-namespace
postgres_port="$("${compose[@]}" port postgres 5432)"
valkey_port="$("${compose[@]}" port valkey 6379)"
temporal_port="$("${compose[@]}" port temporal 7233)"
PLEEY_TEST_DATABASE_URL="postgresql://postgres:$(cat "$directory/postgres-password")@127.0.0.1:${postgres_port##*:}/postgres"
export PLEEY_TEST_DATABASE_URL
export PLEEY_TEST_VALKEY_URL="redis://127.0.0.1:${valkey_port##*:}"
export CAPTCHA_TEST_VALKEY_URL="$PLEEY_TEST_VALKEY_URL"
export PLEEY_TEST_TEMPORAL_ADDRESS="127.0.0.1:${temporal_port##*:}"
export PLEEY_TEST_PROXY_ORIGIN="https://localhost:$PLEEY_TEST_PROXY_PORT"
export NODE_EXTRA_CA_CERTS="$PLEEY_TEST_ROUTES_DIRECTORY/qualification.crt"
node --input-type=module <<'JS'
import { setTimeout } from 'node:timers/promises';
for (let attempt = 0; attempt < 120; attempt++) {
  try {
    const response = await fetch(process.env.PLEEY_TEST_PROXY_ORIGIN, { signal: AbortSignal.timeout(1000) });
    await response.body?.cancel();
    if (response.status === 404) process.exit(0);
  } catch { /* Wait for the native proxy's validated TLS listener. */ }
  await setTimeout(250);
}
throw Error('Isolated distributed TLS routing did not become ready.');
JS
"$@"
if [[ "$PLEEY_TEMPORAL_POSTGRES_HOST" == temporal-postgres ]]; then
	# These are cumulative counters for this run, not samples of peak utilization.
	"${compose[@]}" exec -T temporal-postgres psql -U postgres -XAt -v ON_ERROR_STOP=1 -c "
		SELECT json_build_object('database', datname, 'transactions', xact_commit,
			'rollbacks', xact_rollback, 'deadlocks', deadlocks, 'temporaryBytes', temp_bytes,
			'maxConnections', current_setting('max_connections')::int)
		FROM pg_stat_database WHERE datname IN ('temporal', 'temporal_visibility');"
fi
