#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

fail() {
    printf 'bootstrap_integration_test: %s\n' "$1" >&2
    exit 1
}

for network in finance-tracker-edge finance-tracker-data; do
    if docker network inspect "$network" >/dev/null 2>&1; then
        printf 'production bootstrap integration skipped: network %s already exists.\n' "$network"
        exit 0
    fi
done

test_id="finance-tracker-bootstrap-test-${GITHUB_RUN_ID:-$$}-${GITHUB_RUN_ATTEMPT:-0}"
[[ "$test_id" =~ ^finance-tracker-bootstrap-test-[0-9]+-[0-9]+$ ]] || fail 'unexpected test resource name'
postgres_container="$test_id-postgres"
caddy_container="$test_id-caddy"
tmp=$(mktemp -d)
cleanup() {
    docker rm -fv "$postgres_container" "$caddy_container" >/dev/null 2>&1 || true
    docker network rm finance-tracker-edge finance-tracker-data >/dev/null 2>&1 || true
    rm -rf -- "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/root" "$tmp/home"
cp -- "$script_dir/compose.yaml" "$script_dir/deploy.sh" "$script_dir/deploy-ssh.sh" "$tmp/root/"
chmod +x "$tmp/root/deploy.sh" "$tmp/root/deploy-ssh.sh"
ssh-keygen -q -t ed25519 -N '' -f "$tmp/deploy-key"
admin_password=$(printf '9%.0s' {1..64})
admin_role=shared_database_admin

docker run -d --name "$postgres_container" \
    --env "POSTGRES_USER=$admin_role" --env "POSTGRES_PASSWORD=$admin_password" \
    postgres:17-alpine >/dev/null
docker run -d --name "$caddy_container" alpine:3.22 sleep 300 >/dev/null
for ((attempt = 1; attempt <= 60; attempt++)); do
    if docker exec "$postgres_container" pg_isready --username "$admin_role" >/dev/null 2>&1; then
        break
    fi
    (( attempt < 60 )) || fail 'PostgreSQL did not become ready'
    sleep 0.5
done

run_bootstrap() {
    HOME="$tmp/home" DEPLOY_ROOT="$tmp/root" "$script_dir/bootstrap.sh" \
        "$postgres_container" "$caddy_container" "$admin_role" "$tmp/deploy-key.pub"
}

output=$(run_bootstrap)
first_auth_secret=$(sed -n 's|^AUTH_RATE_LIMIT_HMAC_SECRET=||p' "$tmp/root/.runtime.env")
[[ "$first_auth_secret" =~ ^[0-9a-f]{64}$ ]] || fail 'rate-limit HMAC secret has an unexpected shape'
grep -Fxq 'AUTH_SIGNUP_ENABLED=true' "$tmp/root/.runtime.env" || fail 'Sign Up toggle default is missing'
grep -Fxq 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=5' "$tmp/root/.runtime.env" || fail 'Sign Up attempts default is missing'
grep -Fxq 'AUTH_SIGNUP_RATE_LIMIT_WINDOW=1h' "$tmp/root/.runtime.env" || fail 'Sign Up window default is missing'
grep -Fxq 'AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=20' "$tmp/root/.runtime.env" || fail 'Login IP attempts default is missing'
grep -Fxq 'AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=15m' "$tmp/root/.runtime.env" || fail 'Login IP window default is missing'
grep -Fxq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=5' "$tmp/root/.runtime.env" || fail 'Login account attempts default is missing'
grep -Fxq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=15m' "$tmp/root/.runtime.env" || fail 'Login account window default is missing'
grep -Fxq 'AUTH_LOGIN_DELAY_BASE=250ms' "$tmp/root/.runtime.env" || fail 'Login delay base default is missing'
grep -Fxq 'AUTH_LOGIN_DELAY_MAX=2s' "$tmp/root/.runtime.env" || fail 'Login delay max default is missing'
grep -v '^AUTH_' "$tmp/root/.runtime.env" > "$tmp/runtime.legacy"
mv "$tmp/runtime.legacy" "$tmp/root/.runtime.env"
database_before=$(grep -E '^(DATABASE_URL|MIGRATION_DATABASE_URL|DATABASE_RUNTIME_ROLE)=' "$tmp/root/.runtime.env")
output+=$(run_bootstrap)
database_after=$(grep -E '^(DATABASE_URL|MIGRATION_DATABASE_URL|DATABASE_RUNTIME_ROLE)=' "$tmp/root/.runtime.env")
[[ "$database_after" == "$database_before" ]] || fail 'HMAC upgrade changed database configuration'
auth_secret=$(sed -n 's|^AUTH_RATE_LIMIT_HMAC_SECRET=||p' "$tmp/root/.runtime.env")
[[ "$auth_secret" =~ ^[0-9a-f]{64}$ ]] || fail 'HMAC upgrade did not add a valid secret'
grep -Fxq 'AUTH_SIGNUP_ENABLED=true' "$tmp/root/.runtime.env" || fail 'upgrade did not add the Sign Up toggle'
grep -Fxq 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=5' "$tmp/root/.runtime.env" || fail 'upgrade did not add Sign Up attempts'
grep -Fxq 'AUTH_SIGNUP_RATE_LIMIT_WINDOW=1h' "$tmp/root/.runtime.env" || fail 'upgrade did not add the Sign Up window'
grep -Fxq 'AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=20' "$tmp/root/.runtime.env" || fail 'upgrade did not add Login IP attempts'
grep -Fxq 'AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=15m' "$tmp/root/.runtime.env" || fail 'upgrade did not add Login IP window'
grep -Fxq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=5' "$tmp/root/.runtime.env" || fail 'upgrade did not add Login account attempts'
grep -Fxq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=15m' "$tmp/root/.runtime.env" || fail 'upgrade did not add Login account window'
grep -Fxq 'AUTH_LOGIN_DELAY_BASE=250ms' "$tmp/root/.runtime.env" || fail 'upgrade did not add Login delay base'
grep -Fxq 'AUTH_LOGIN_DELAY_MAX=2s' "$tmp/root/.runtime.env" || fail 'upgrade did not add Login delay max'
cp -- "$tmp/root/.runtime.env" "$tmp/runtime.before"
output+=$(run_bootstrap)
cmp -s "$tmp/runtime.before" "$tmp/root/.runtime.env" || fail 'bootstrap rotated existing credentials'
[[ "$output" != *"$admin_password"* ]] || fail 'database credential leaked to output'
[[ "$output" != *"$admin_role"* ]] || fail 'shared PostgreSQL admin role leaked to output'
[[ "$output" != *"$first_auth_secret"* && "$output" != *"$auth_secret"* ]] || fail 'rate-limit HMAC secret leaked to output'

runtime_password=$(sed -n 's|^DATABASE_URL=postgres://finance_tracker_runtime:\([^@]*\)@.*|\1|p' "$tmp/root/.runtime.env")
migrator_password=$(sed -n 's|^MIGRATION_DATABASE_URL=postgres://finance_tracker_migrator:\([^@]*\)@.*|\1|p' "$tmp/root/.runtime.env")
[[ "$runtime_password" =~ ^[0-9a-f]{64}$ && "$migrator_password" =~ ^[0-9a-f]{64}$ ]] ||
    fail 'generated credentials have an unexpected shape'

role_state=$(docker exec "$postgres_container" psql --username "$admin_role" --dbname postgres \
    --tuples-only --no-align --field-separator='|' --command \
    "SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolreplication, rolbypassrls, rolconnlimit FROM pg_roles WHERE rolname IN ('finance_tracker_runtime','finance_tracker_migrator') ORDER BY rolname;")
[[ "$role_state" == $'finance_tracker_migrator|f|f|f|f|f|f|5\nfinance_tracker_runtime|f|f|f|f|f|f|20' ]] ||
    fail 'database roles do not have the expected defensive attributes'

docker exec --env "PGPASSWORD=$migrator_password" "$postgres_container" \
    psql --host 127.0.0.1 --username finance_tracker_migrator --dbname finance_tracker \
    --set=ON_ERROR_STOP=1 --command 'CREATE TABLE bootstrap_privilege_probe (id integer);' >/dev/null
set +e
docker exec --env "PGPASSWORD=$runtime_password" "$postgres_container" \
    psql --host 127.0.0.1 --username finance_tracker_runtime --dbname finance_tracker \
    --set=ON_ERROR_STOP=1 --command 'CREATE TABLE runtime_must_not_create (id integer);' >/dev/null 2>&1
runtime_create_status=$?
set -e
[[ $runtime_create_status -ne 0 ]] || fail 'runtime role created a table'
docker exec --env "PGPASSWORD=$migrator_password" "$postgres_container" \
    psql --host 127.0.0.1 --username finance_tracker_migrator --dbname finance_tracker \
    --set=ON_ERROR_STOP=1 --command 'DROP TABLE bootstrap_privilege_probe;' >/dev/null

for network in finance-tracker-edge finance-tracker-data; do
    owner=$(docker network inspect --format '{{index .Labels "com.parinx.finance-tracker.owner"}}' "$network")
    [[ "$owner" == production ]] || fail "$network is missing its ownership label"
done

unset admin_password admin_role runtime_password migrator_password role_state
printf 'production bootstrap PostgreSQL roles and isolation passed.\n'
