#!/bin/sh
set -eu
if [ -n "${TEMPORAL_API_KEY_FILE:-}" ]; then
	TEMPORAL_API_KEY="$(cat "$TEMPORAL_API_KEY_FILE")"
	export TEMPORAL_API_KEY
fi
exec temporal "$@"
