#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mode="${1:-e2e}"
selection="${2:-test}"
case "$mode" in e2e | guides) ;; *)
	echo 'Expected e2e or guides.' >&2
	exit 2
	;;
esac
mkdir -p .cache/browser-tests e2e/test-results e2e/playwright-report
fixture="$(mktemp -d "$PWD/.cache/browser-tests/run.XXXXXXXX")"
project="pleey-browser-$(basename "$fixture" | tr '[:upper:]' '[:lower:]' | tr . -)"
PLEEY_TEST_UID="$(id -u)"
PLEEY_TEST_GID="$(id -g)"
export PLEEY_TEST_UID PLEEY_TEST_GID
node scripts/test-utils/provision-production-fixture.mjs "$fixture"
compose=(docker compose --env-file "$fixture/compose.env" -p "$project" -f docker/compose/production.yaml -f docker/compose/production.media.yaml -f docker/compose/production.email.yaml -f docker/compose/production.captcha.yaml -f e2e/compose.production.yaml)
cleanup() {
	status=$?
	if ((status != 0)); then
		"${compose[@]}" logs --no-color --tail=80 >"$fixture/services.log"
		printf 'Service diagnostics retained in %s/services.log\n' "$fixture" >&2
	fi
	# This is the invocation's private media directory, never an installation's data.
	if ! "${compose[@]}" run --rm --no-deps --user 0:0 --cap-add CHOWN --cap-add DAC_OVERRIDE --entrypoint chown media-storage -R "$PLEEY_TEST_UID:$PLEEY_TEST_GID" /data >/dev/null; then
		status=1
	fi
	if ! "${compose[@]}" down --volumes --remove-orphans; then
		printf 'Cleanup failed. Retained %s and project %s.\n' "$fixture" "$project" >&2
		exit 1
	fi
	rm -rf -- "${fixture:?}/secrets" "${fixture:?}/media"
	if ((status == 0)); then rm -rf -- "$fixture"; fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ -z "${PLEEY_BACKEND_HTTP_IMAGE:-}" ]]; then
	for role in backend-http backend-realtime backend-worker backend-migrate frontend-web; do
		docker build -f docker/images/Dockerfile --target "$role" --build-arg APP_VERSION=test --tag "pleey-test/$role:local" .
	done
fi
if [[ -z "${PLEEY_E2E_IMAGE:-}" ]]; then
	docker build -f docker/images/Dockerfile --target e2e --tag pleey-test/e2e:local .
fi
"${compose[@]}" up -d --wait --wait-timeout 240
"${compose[@]}" exec -T valkey valkey-cli GET unauthorized-probe | node -e '
let response = "";
process.stdin.on("data", chunk => response += chunk).on("end", () => {
  if (!response.includes("NOPERM")) throw Error("Unauthenticated Valkey commands must be denied");
});
'
# shellcheck disable=SC2016 # The quoted script expands inside the container.
# Production contains no seed executable. The development fixture lives in the test image.
"${compose[@]}" run --rm --no-deps --user 0:0 \
	--volume "$fixture/secrets/database-url:/run/secrets/database-url:ro" \
	--entrypoint sh e2e-tests -ec \
	'export DATABASE_URL="$(cat /run/secrets/database-url)"; NODE_ENV=development PLEEY_ALLOW_DEVELOPMENT_SEED=true NODE_OPTIONS= node /workspace/application/backend/src/runtimes/migrate/dist/seed/seed.js'
arguments=(test)
run_options=()
if [[ "$mode" == guides ]]; then
	arguments+=(--config usage.config.ts)
else
	case "$selection" in
	test | test:ci) ;;
	test:smoke) arguments+=(--grep @smoke) ;;
	test:ui)
		arguments+=(--ui --ui-host=0.0.0.0 --ui-port=9323)
		run_options+=(--publish 127.0.0.1:9323:9323)
		;;
	*)
		printf 'Unsupported isolated browser selection: %s\n' "$selection" >&2
		exit 2
		;;
	esac
fi
arguments+=("${@:3}")
"${compose[@]}" run --rm --no-deps "${run_options[@]}" e2e-tests "${arguments[@]}"

# Exercise the real process owner after browser sockets and background work existed.
for role in backend-http backend-realtime backend-worker; do
	"${compose[@]}" stop "$role"
	backend_container="$("${compose[@]}" ps -a -q "$role")"
	docker inspect --format '{{json .State}}' "$backend_container" | node -e '
let state = "";
process.stdin.on("data", chunk => state += chunk).on("end", () => {
  const { Running, ExitCode, OOMKilled } = JSON.parse(state);
  if (Running || ExitCode !== 0 || OOMKilled) throw Error("Backend did not shut down cleanly");
});
'
done
