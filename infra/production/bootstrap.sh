#!/usr/bin/env bash
set -euo pipefail

fail() {
    printf 'bootstrap: %s\n' "$1" >&2
    exit 2
}

require() {
    command -v "$1" >/dev/null 2>&1 || fail "missing required command: $1"
}

[[ $# -eq 4 ]] || fail 'usage: bootstrap.sh <postgres-container> <caddy-container> <postgres-admin-role> <deploy-public-key-file>'
postgres_container=$1
caddy_container=$2
postgres_admin_role=$3
public_key_file=$4
container_pattern='^[A-Za-z0-9][A-Za-z0-9_.-]*$'
role_pattern='^[A-Za-z_][A-Za-z0-9_]*$'
[[ "$postgres_container" =~ $container_pattern ]] || fail 'invalid PostgreSQL container name'
[[ "$caddy_container" =~ $container_pattern ]] || fail 'invalid Caddy container name'
[[ "$postgres_admin_role" =~ $role_pattern ]] || fail 'invalid PostgreSQL admin role'
[[ -r "$public_key_file" ]] || fail 'deploy public key is unreadable'
for command in docker openssl grep awk mktemp chmod; do
    require "$command"
done

deploy_root=${DEPLOY_ROOT:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)}
[[ "$deploy_root" != *['"',]* ]] || fail 'deployment path contains unsupported characters'
mkdir -p -- "$deploy_root"
chmod 700 "$deploy_root"
[[ -x "$deploy_root/deploy.sh" && -x "$deploy_root/deploy-ssh.sh" ]] ||
    fail 'deployment entrypoints must be installed and executable'

ensure_network() {
    local network=$1
    if ! docker network inspect "$network" >/dev/null 2>&1; then
        docker network create --driver bridge \
            --label com.parinx.finance-tracker.owner=production "$network" >/dev/null
    fi
}

ensure_attachment() {
    local network=$1 alias=$2 container=$3 networks
    networks=$(docker inspect --format '{{json .NetworkSettings.Networks}}' "$container")
    if [[ "$networks" != *\"$network\"* ]]; then
        docker network connect --alias "$alias" "$network" "$container"
    fi
}

ensure_network finance-tracker-edge
ensure_network finance-tracker-data
ensure_attachment finance-tracker-edge finance-tracker-caddy "$caddy_container"
ensure_attachment finance-tracker-data finance-tracker-postgres "$postgres_container"

runtime_env="$deploy_root/.runtime.env"
if [[ ! -e "$runtime_env" ]]; then
    umask 077
    runtime_password=$(openssl rand -hex 32)
    migrator_password=$(openssl rand -hex 32)
    auth_rate_limit_secret=$(openssl rand -hex 32)
    {
        printf 'DATABASE_URL=postgres://finance_tracker_runtime:%s@finance-tracker-postgres:5432/finance_tracker?sslmode=disable\n' \
            "$runtime_password"
        printf 'MIGRATION_DATABASE_URL=postgres://finance_tracker_migrator:%s@finance-tracker-postgres:5432/finance_tracker?sslmode=disable\n' \
            "$migrator_password"
        printf 'DATABASE_RUNTIME_ROLE=finance_tracker_runtime\n'
        printf 'AUTH_RATE_LIMIT_HMAC_SECRET=%s\n' "$auth_rate_limit_secret"
        printf 'AUTH_SIGNUP_ENABLED=true\n'
        printf 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=5\n'
        printf 'AUTH_SIGNUP_RATE_LIMIT_WINDOW=1h\n'
        printf 'AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=20\n'
        printf 'AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=15m\n'
        printf 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=5\n'
        printf 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=15m\n'
        printf 'AUTH_LOGIN_DELAY_BASE=250ms\n'
        printf 'AUTH_LOGIN_DELAY_MAX=2s\n'
    } > "$runtime_env"
fi
chmod 600 "$runtime_env"

runtime_line=$(grep -E '^DATABASE_URL=' "$runtime_env" || :)
migrator_line=$(grep -E '^MIGRATION_DATABASE_URL=' "$runtime_env" || :)
[[ "$runtime_line" =~ ^DATABASE_URL=postgres://finance_tracker_runtime:([0-9a-f]{64})@finance-tracker-postgres:5432/finance_tracker\?sslmode=disable$ ]] ||
    fail 'runtime database URL has an unexpected shape'
runtime_password=${BASH_REMATCH[1]}
[[ "$migrator_line" =~ ^MIGRATION_DATABASE_URL=postgres://finance_tracker_migrator:([0-9a-f]{64})@finance-tracker-postgres:5432/finance_tracker\?sslmode=disable$ ]] ||
    fail 'migration database URL has an unexpected shape'
migrator_password=${BASH_REMATCH[1]}
grep -Fxq 'DATABASE_RUNTIME_ROLE=finance_tracker_runtime' "$runtime_env" || fail 'runtime role is missing'
auth_rate_limit_count=$(grep -c '^AUTH_RATE_LIMIT_HMAC_SECRET=' "$runtime_env" || :)
if [[ "$auth_rate_limit_count" -eq 0 ]]; then
    new_auth_rate_limit_secret=$(openssl rand -hex 32)
    printf 'AUTH_RATE_LIMIT_HMAC_SECRET=%s\n' "$new_auth_rate_limit_secret" >> "$runtime_env"
    unset new_auth_rate_limit_secret
elif [[ "$auth_rate_limit_count" -ne 1 ]]; then
    fail 'rate-limit HMAC secret must appear exactly once'
fi
auth_rate_limit_secret=$(sed -n 's|^AUTH_RATE_LIMIT_HMAC_SECRET=||p' "$runtime_env")
[[ "$auth_rate_limit_secret" =~ ^[0-9a-f]{64}$ ]] || fail 'rate-limit HMAC secret has an unexpected shape'

ensure_runtime_default() {
    local key=$1 fallback=$2 count
    count=$(grep -c "^${key}=" "$runtime_env" || :)
    if [[ "$count" -eq 0 ]]; then
        printf '%s=%s\n' "$key" "$fallback" >> "$runtime_env"
    elif [[ "$count" -ne 1 ]]; then
        fail "$key must appear exactly once"
    fi
}

duration_at_least() {
    local minimum=${1//µs/us} candidate=${2//µs/us}
    awk -v minimum="$minimum" -v candidate="$candidate" '
        function seconds(duration, total, value, length_number, multiplier) {
            total = 0
            while (length(duration) > 0) {
                if (!match(duration, /^[0-9]+([.][0-9]+)?/)) return -1
                length_number = RLENGTH
                value = substr(duration, 1, length_number) + 0
                duration = substr(duration, length_number + 1)
                if (substr(duration, 1, 2) == "ns") {
                    multiplier = 0.000000001
                    duration = substr(duration, 3)
                } else if (substr(duration, 1, 2) == "us") {
                    multiplier = 0.000001
                    duration = substr(duration, 3)
                } else if (substr(duration, 1, 2) == "ms") {
                    multiplier = 0.001
                    duration = substr(duration, 3)
                } else if (substr(duration, 1, 1) == "s") {
                    multiplier = 1
                    duration = substr(duration, 2)
                } else if (substr(duration, 1, 1) == "m") {
                    multiplier = 60
                    duration = substr(duration, 2)
                } else if (substr(duration, 1, 1) == "h") {
                    multiplier = 3600
                    duration = substr(duration, 2)
                } else {
                    return -1
                }
                total += value * multiplier
            }
            return total
        }
        BEGIN {
            minimum_seconds = seconds(minimum)
            candidate_seconds = seconds(candidate)
            exit !(minimum_seconds >= 0 && candidate_seconds >= minimum_seconds)
        }
    '
}

ensure_runtime_default AUTH_SIGNUP_ENABLED true
ensure_runtime_default AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS 5
ensure_runtime_default AUTH_SIGNUP_RATE_LIMIT_WINDOW 1h
ensure_runtime_default AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS 20
ensure_runtime_default AUTH_LOGIN_IP_RATE_LIMIT_WINDOW 15m
ensure_runtime_default AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS 5
ensure_runtime_default AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW 15m
ensure_runtime_default AUTH_LOGIN_DELAY_BASE 250ms
ensure_runtime_default AUTH_LOGIN_DELAY_MAX 2s
auth_signup_enabled=$(sed -n 's|^AUTH_SIGNUP_ENABLED=||p' "$runtime_env")
auth_signup_attempts=$(sed -n 's|^AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=||p' "$runtime_env")
auth_signup_window=$(sed -n 's|^AUTH_SIGNUP_RATE_LIMIT_WINDOW=||p' "$runtime_env")
auth_login_ip_attempts=$(sed -n 's|^AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=||p' "$runtime_env")
auth_login_ip_window=$(sed -n 's|^AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=||p' "$runtime_env")
auth_login_account_attempts=$(sed -n 's|^AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=||p' "$runtime_env")
auth_login_account_window=$(sed -n 's|^AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=||p' "$runtime_env")
auth_login_delay_base=$(sed -n 's|^AUTH_LOGIN_DELAY_BASE=||p' "$runtime_env")
auth_login_delay_max=$(sed -n 's|^AUTH_LOGIN_DELAY_MAX=||p' "$runtime_env")
[[ "$auth_signup_enabled" == true || "$auth_signup_enabled" == false ]] ||
    fail 'AUTH_SIGNUP_ENABLED must be true or false'
[[ "$auth_signup_attempts" =~ ^[1-9][0-9]*$ ]] ||
    fail 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS must be a positive integer'
[[ "$auth_signup_window" =~ ^([0-9]+([.][0-9]+)?(ns|us|µs|ms|s|m|h))+$ && "$auth_signup_window" =~ [1-9] ]] ||
    fail 'AUTH_SIGNUP_RATE_LIMIT_WINDOW must be a positive Go duration'
for login_attempts in "$auth_login_ip_attempts" "$auth_login_account_attempts"; do
    [[ "$login_attempts" =~ ^[1-9][0-9]*$ ]] || fail 'Login rate-limit attempts must be positive integers'
done
for login_duration in "$auth_login_ip_window" "$auth_login_account_window" "$auth_login_delay_base" "$auth_login_delay_max"; do
    [[ "$login_duration" =~ ^([0-9]+([.][0-9]+)?(ns|us|µs|ms|s|m|h))+$ && "$login_duration" =~ [1-9] ]] ||
        fail 'Login rate-limit windows and delays must be positive Go durations'
done
duration_at_least "$auth_login_delay_base" "$auth_login_delay_max" ||
    fail 'AUTH_LOGIN_DELAY_MAX must be greater than or equal to AUTH_LOGIN_DELAY_BASE'

docker exec -i "$postgres_container" psql --quiet --username "$postgres_admin_role" \
    --dbname postgres --set=ON_ERROR_STOP=1 <<SQL
SELECT format('CREATE DATABASE %I', 'finance_tracker')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'finance_tracker') \gexec
SELECT format('CREATE ROLE %I LOGIN NOINHERIT NOREPLICATION NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 20 PASSWORD %L',
              'finance_tracker_runtime', '$runtime_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finance_tracker_runtime') \gexec
SELECT format('ALTER ROLE %I LOGIN NOINHERIT NOREPLICATION NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 20 PASSWORD %L',
              'finance_tracker_runtime', '$runtime_password') \gexec
SELECT format('CREATE ROLE %I LOGIN NOINHERIT NOREPLICATION NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 5 PASSWORD %L',
              'finance_tracker_migrator', '$migrator_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finance_tracker_migrator') \gexec
SELECT format('ALTER ROLE %I LOGIN NOINHERIT NOREPLICATION NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 5 PASSWORD %L',
              'finance_tracker_migrator', '$migrator_password') \gexec
REVOKE ALL ON DATABASE finance_tracker FROM PUBLIC;
REVOKE ALL ON DATABASE finance_tracker FROM finance_tracker_runtime, finance_tracker_migrator;
GRANT CONNECT ON DATABASE finance_tracker TO finance_tracker_runtime;
GRANT CONNECT ON DATABASE finance_tracker TO finance_tracker_migrator;
\connect finance_tracker
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM finance_tracker_runtime, finance_tracker_migrator;
GRANT USAGE ON SCHEMA public TO finance_tracker_runtime;
GRANT USAGE, CREATE ON SCHEMA public TO finance_tracker_migrator;
SQL
unset runtime_password migrator_password auth_rate_limit_secret auth_rate_limit_count runtime_line migrator_line
unset auth_signup_enabled auth_signup_attempts auth_signup_window

read -r key_type key_data _ < "$public_key_file"
[[ "$key_type" == ssh-ed25519 && "$key_data" =~ ^[A-Za-z0-9+/=]+$ ]] || fail 'deploy key must be an Ed25519 public key'
ssh_dir="$HOME/.ssh"
authorized_keys="$ssh_dir/authorized_keys"
mkdir -p -- "$ssh_dir"
chmod 700 "$ssh_dir"
touch "$authorized_keys"
chmod 600 "$authorized_keys"
authorized_tmp=$(mktemp "$ssh_dir/.authorized_keys.XXXXXX")
trap 'rm -f -- "$authorized_tmp"' EXIT
awk '$NF != "finance-tracker-ci"' "$authorized_keys" > "$authorized_tmp"
printf 'restrict,command="%s/deploy-ssh.sh" %s %s finance-tracker-ci\n' \
    "$deploy_root" "$key_type" "$key_data" >> "$authorized_tmp"
chmod 600 "$authorized_tmp"
mv -f -- "$authorized_tmp" "$authorized_keys"
trap - EXIT

printf 'bootstrap: production database, networks and restricted deploy key are ready\n'
