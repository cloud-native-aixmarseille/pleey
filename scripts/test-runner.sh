#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
scope="${1:-all}"
mode="${2:-default}"
case "$mode" in
default | all | '') script="test" ;;
watch | --watch) script=test:watch ;;
ci | coverage | --coverage | --cov) script=test:ci ;;
smoke) script=test:smoke ;;
ui) script=test:ui ;;
*)
	printf 'Unsupported test mode: %s\n' "$mode" >&2
	exit 2
	;;
esac
case "$scope" in
backend) pnpm --filter '@pleey/backend-*' --if-present "$script" ;;
frontend) pnpm --filter @pleey/frontend-web "$script" ;;
e2e) ./scripts/run-browser-tests.sh e2e "$script" ;;
smoke) ./scripts/run-browser-tests.sh e2e test:smoke ;;
all)
	if [[ "$mode" == watch ]]; then
		echo 'Choose backend or frontend for watch mode.' >&2
		exit 2
	fi
	pnpm test:ci
	./scripts/run-browser-tests.sh e2e "$script"
	;;
coverage | cov) pnpm test:ci ;;
help | --help | -h) echo 'Usage: scripts/test-runner.sh [all|backend|frontend|e2e] [default|watch|ci|smoke|ui]' ;;
*)
	printf 'Unsupported test scope: %s\n' "$scope" >&2
	exit 2
	;;
esac
