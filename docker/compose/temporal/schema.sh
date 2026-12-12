#!/bin/sh
set -eu
if [ -n "${SQL_PASSWORD_FILE:-}" ]; then
	SQL_PASSWORD="$(cat "$SQL_PASSWORD_FILE")"
	export SQL_PASSWORD
fi
for store in temporal visibility; do
	if [ "$store" = temporal ]; then SQL_DATABASE="${TEMPORAL_DATABASE:-temporal}"; else SQL_DATABASE="${TEMPORAL_VISIBILITY_DATABASE:-temporal_visibility}"; fi
	export SQL_DATABASE
	temporal-sql-tool setup-schema --version 0.0
	temporal-sql-tool update-schema --schema-dir "/etc/temporal/schema/postgresql/v12/$store/versioned"
done
