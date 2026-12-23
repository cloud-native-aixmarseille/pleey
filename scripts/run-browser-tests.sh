#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mode="${1:-e2e}"
selection="${2:-test}"
storage_provider="${PLEEY_TEST_STORAGE_PROVIDER:-s3}"
case "$storage_provider" in s3 | filesystem) ;; *)
	echo 'Expected s3 or filesystem for PLEEY_TEST_STORAGE_PROVIDER.' >&2
	exit 2
	;;
esac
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
storage_overlay=docker/compose/production.storage.yaml
if [[ "$storage_provider" == filesystem ]]; then
	storage_overlay=docker/compose/storage.filesystem.yaml
	export PLEEY_FILES_DIRECTORY="$fixture/media"
fi
compose=(docker compose --env-file "$fixture/compose.env" -p "$project" -f docker/compose/production.yaml -f "$storage_overlay" -f docker/compose/production.media.yaml -f docker/compose/production.imports.yaml -f docker/compose/production.email.yaml -f docker/compose/production.captcha.yaml -f e2e/compose.production.yaml)
cleanup() {
	status=$?
	if ((status != 0)); then
		"${compose[@]}" logs --no-color --tail=80 >"$fixture/services.log"
		printf 'Service diagnostics retained in %s/services.log\n' "$fixture" >&2
	fi
	if ! "${compose[@]}" down --volumes --remove-orphans; then
		printf 'Cleanup failed. Retained %s and project %s.\n' "$fixture" "$project" >&2
		exit 1
	fi
	# Both providers create files as container users. All writers are now stopped.
	# Restore only this invocation's private fixture, never an installation's data.
	if ! docker run --rm --network none --read-only --user 0:0 --cap-drop ALL \
		--cap-add CHOWN --cap-add DAC_OVERRIDE --volume "$fixture/media:/data" \
		--entrypoint chown "${PLEEY_E2E_IMAGE:-pleey-test/e2e:local}" \
		-R "$PLEEY_TEST_UID:$PLEEY_TEST_GID" /data; then
		printf 'Fixture ownership cleanup failed. Retained %s.\n' "$fixture" >&2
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
	for role in backend-http backend-realtime backend-worker upgrade frontend-web; do
		docker build -f docker/images/Dockerfile --target "$role" --build-arg APP_VERSION=test --tag "pleey-test/$role:local" .
	done
fi
if [[ -z "${PLEEY_E2E_IMAGE:-}" ]]; then
	docker build -f docker/images/Dockerfile --target e2e --tag pleey-test/e2e:local .
fi
"${compose[@]}" up -d --wait --wait-timeout 240
if [[ "$storage_provider" == filesystem ]]; then
	"${compose[@]}" config --services | node -e '
let names = "";
process.stdin.on("data", chunk => names += chunk).on("end", () => {
  if (names.split("\n").some(name => ["media-storage", "media-delivery"].includes(name))) {
    throw Error("Filesystem storage must not provision an S3 service");
  }
});
'
fi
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
	'export DATABASE_URL="$(cat /run/secrets/database-url)"; NODE_ENV=development PLEEY_ALLOW_DEVELOPMENT_SEED=true NODE_OPTIONS= node /workspace/application/upgrade/dist/seed/seed.js'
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
