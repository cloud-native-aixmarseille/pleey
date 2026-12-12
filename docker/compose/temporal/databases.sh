#!/bin/sh
set -eu

# Native Temporal stores have their own restricted role, even on the shared server.
if [ -n "${PGPASSWORD_FILE:-}" ]; then
	PGPASSWORD="$(cat "$PGPASSWORD_FILE")"
	export PGPASSWORD
fi
if [ -n "${TEMPORAL_DB_PASSWORD_FILE:-}" ]; then
	TEMPORAL_DB_PASSWORD="$(cat "$TEMPORAL_DB_PASSWORD_FILE")"
	export TEMPORAL_DB_PASSWORD
fi
: "${TEMPORAL_DB_PASSWORD:?Provide the Temporal database password}"
TEMPORAL_DB_USER="${TEMPORAL_DB_USER:-pleey_temporal}"
TEMPORAL_DATABASE="${TEMPORAL_DATABASE:-temporal}"
TEMPORAL_VISIBILITY_DATABASE="${TEMPORAL_VISIBILITY_DATABASE:-temporal_visibility}"
export TEMPORAL_DB_USER TEMPORAL_DATABASE TEMPORAL_VISIBILITY_DATABASE
psql --set=ON_ERROR_STOP=1 <<'SQL'
\getenv temporal_password TEMPORAL_DB_PASSWORD
\getenv temporal_user TEMPORAL_DB_USER
\getenv temporal_database TEMPORAL_DATABASE
\getenv visibility_database TEMPORAL_VISIBILITY_DATABASE
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'temporal_user', :'temporal_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'temporal_user') \gexec
SELECT format('ALTER ROLE %I NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'temporal_user', :'temporal_password') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'temporal_database', :'temporal_user')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'temporal_database') \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'visibility_database', :'temporal_user')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'visibility_database') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'temporal_database') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'visibility_database') \gexec
SQL
