#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
mkdir -p .cache/metrics-rule-tests
directory="$(mktemp -d "$PWD/.cache/metrics-rule-tests/run.XXXXXXXX")"
container="pleey-metrics-rules-$(basename "$directory")"
cleanup() {
	docker rm -f "$container" >/dev/null 2>&1 || true
	rm -rf -- "$directory"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker run --rm --name "$container" --read-only --network none --user "$(id -u):$(id -g)" \
	--cap-drop ALL --security-opt no-new-privileges \
	--entrypoint /bin/promtool \
	--env TMPDIR=/scratch --mount "type=bind,src=$directory,dst=/scratch" \
	--mount "type=bind,src=$PWD/charts/prerequisites,dst=/rules,readonly" \
	--mount "type=bind,src=$PWD/scripts/test-utils/fixtures,dst=/fixtures,readonly" \
	prom/prometheus:v3.17.0@sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c \
	test rules /fixtures/autoscaling-rules.test.yaml
