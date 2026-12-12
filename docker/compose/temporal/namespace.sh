#!/bin/sh
set -eu
attempt=0
until sh /pleey/cli.sh --command-timeout 5s operator cluster health; do
	attempt=$((attempt + 1))
	if [ "$attempt" -ge 30 ]; then exit 1; fi
	sleep 1
done
if ! sh /pleey/cli.sh --command-timeout 10s operator namespace describe --namespace "$TEMPORAL_NAMESPACE" >/dev/null; then
	sh /pleey/cli.sh --command-timeout 10s operator namespace create --namespace "$TEMPORAL_NAMESPACE" --retention 3d
fi
