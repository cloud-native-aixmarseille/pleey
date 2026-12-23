#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
case "${1:-check}" in
capture) export USAGE_CAPTURE=1 ;;
check) export USAGE_CAPTURE=0 ;;
*)
	echo 'Usage: scripts/run-usage-docs.sh [capture|check]' >&2
	exit 2
	;;
esac
exec ./scripts/run-browser-tests.sh guides
