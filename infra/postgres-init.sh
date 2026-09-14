#!/bin/sh
set -eu

# Values are psql variables quoted as SQL identifiers/literals, never interpolated SQL.
# This script is safe to rerun against existing volumes and rotates local role passwords.
set -- --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=ON_ERROR_STOP=1
if [ -n "${POSTGRES_HOST:-}" ]; then
  set -- "$@" --host "$POSTGRES_HOST"
fi

PGPASSWORD="${POSTGRES_PASSWORD:-}" psql "$@" \
  --set=app_user="$APP_DB_USER" --set=app_password="$APP_DB_PASSWORD" \
  --set=migrator_user="$APP_MIGRATOR_USER" --set=migrator_password="$APP_MIGRATOR_PASSWORD" \
  --set=app_db="$POSTGRES_DB" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
              :'app_user', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_user') \gexec
SELECT format('ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
              :'app_user', :'app_password') \gexec
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
              :'migrator_user', :'migrator_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'migrator_user') \gexec
SELECT format('ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
              :'migrator_user', :'migrator_password') \gexec

GRANT CONNECT ON DATABASE :"app_db" TO :"app_user";
GRANT CONNECT, CREATE ON DATABASE :"app_db" TO :"migrator_user";
GRANT USAGE ON SCHEMA public TO :"app_user";
GRANT USAGE, CREATE ON SCHEMA public TO :"migrator_user";
REVOKE CREATE ON SCHEMA public FROM :"app_user";
SQL
