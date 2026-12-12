#!/bin/sh
set -eu
APPLICATION_PASSWORD="$(cat /run/secrets/postgres-password)"
export APPLICATION_PASSWORD
psql --username "$POSTGRES_USER" --dbname postgres --set=ON_ERROR_STOP=1 <<'SQL'
\getenv application_password APPLICATION_PASSWORD
CREATE ROLE pleey LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'application_password';
CREATE DATABASE pleey OWNER pleey;
REVOKE ALL ON DATABASE pleey FROM PUBLIC;
SQL
