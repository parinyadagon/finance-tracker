#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
bootstrap="$script_dir/bootstrap.sh"

fail() {
    printf 'bootstrap_test: %s\n' "$1" >&2
    exit 1
}

tmp=$(mktemp -d)
cleanup() {
    rm -rf -- "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/bin" "$tmp/home/.ssh" "$tmp/root" "$tmp/state"
printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/root/deploy.sh"
printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/root/deploy-ssh.sh"
chmod +x "$tmp/root/deploy.sh" "$tmp/root/deploy-ssh.sh"
printf 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestFinanceTrackerKey\n' > "$tmp/deploy.pub"

cat > "$tmp/bin/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$FAKE_DOCKER_LOG"
if [[ "$1 $2" == 'network inspect' ]]; then
    [[ -f "$FAKE_DOCKER_STATE/network-$3" ]]
    exit
fi
if [[ "$1 $2" == 'network create' ]]; then
    touch "$FAKE_DOCKER_STATE/network-${*: -1}"
    exit 0
fi
if [[ "$1" == inspect && "$2" == --format ]]; then
    container=${*: -1}
    printf '{'
    for marker in "$FAKE_DOCKER_STATE"/attached-*-$container; do
        [[ -e "$marker" ]] || continue
        network=${marker#"$FAKE_DOCKER_STATE/attached-"}
        network=${network%-$container}
        printf '"%s":{}' "$network"
    done
    printf '}\n'
    exit 0
fi
if [[ "$1 $2" == 'network connect' ]]; then
    network=${*: -2:1}
    container=${*: -1}
    touch "$FAKE_DOCKER_STATE/attached-$network-$container"
    exit 0
fi
if [[ "$1" == exec ]]; then
    cat >> "$FAKE_SQL_LOG"
    exit 0
fi
exit 88
FAKE_DOCKER
chmod +x "$tmp/bin/docker"

export FAKE_DOCKER_LOG="$tmp/docker.log"
export FAKE_DOCKER_STATE="$tmp/state"
export FAKE_SQL_LOG="$tmp/sql.log"
run_bootstrap() {
    printf '%s\n' "$(PATH="$tmp/bin:$PATH" HOME="$tmp/home" DEPLOY_ROOT="$tmp/root" \
        "$bootstrap" postgres-service caddy-service database_admin "$tmp/deploy.pub")"
}

output=$(run_bootstrap)
[[ -f "$tmp/root/.runtime.env" ]] || fail 'runtime environment was not created'
[[ "$(stat -c '%a' "$tmp/root/.runtime.env")" == 600 ]] || fail 'runtime environment mode is not 600'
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

# An existing installation may predate the Auth settings. Upgrade it without
# replacing either database credential, then keep the completed file stable.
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
cp "$tmp/root/.runtime.env" "$tmp/runtime.before"

output+=$(run_bootstrap)
cmp -s "$tmp/runtime.before" "$tmp/root/.runtime.env" || fail 'idempotent bootstrap rotated runtime credentials'

sed -i 's/^AUTH_SIGNUP_ENABLED=.*/AUTH_SIGNUP_ENABLED=false/; s/^AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=.*/AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=7/; s/^AUTH_SIGNUP_RATE_LIMIT_WINDOW=.*/AUTH_SIGNUP_RATE_LIMIT_WINDOW=30m/' "$tmp/root/.runtime.env"
output+=$(run_bootstrap)
grep -Fxq 'AUTH_SIGNUP_ENABLED=false' "$tmp/root/.runtime.env" || fail 'bootstrap replaced the Sign Up toggle override'
grep -Fxq 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=7' "$tmp/root/.runtime.env" || fail 'bootstrap replaced the attempts override'
grep -Fxq 'AUTH_SIGNUP_RATE_LIMIT_WINDOW=30m' "$tmp/root/.runtime.env" || fail 'bootstrap replaced the window override'
sed -i 's/^AUTH_LOGIN_DELAY_BASE=.*/AUTH_LOGIN_DELAY_BASE=1500ms/; s/^AUTH_LOGIN_DELAY_MAX=.*/AUTH_LOGIN_DELAY_MAX=2s/' "$tmp/root/.runtime.env"
output+=$(run_bootstrap)
grep -Fxq 'AUTH_LOGIN_DELAY_BASE=1500ms' "$tmp/root/.runtime.env" || fail 'bootstrap replaced the Login delay base override'
grep -Fxq 'AUTH_LOGIN_DELAY_MAX=2s' "$tmp/root/.runtime.env" || fail 'bootstrap replaced the Login delay max override'
cp "$tmp/root/.runtime.env" "$tmp/runtime.valid"
assert_invalid_runtime_setting() {
    local key=$1 value=$2
    cp "$tmp/runtime.valid" "$tmp/root/.runtime.env"
    sed -i "s/^${key}=.*/${key}=${value}/" "$tmp/root/.runtime.env"
    if PATH="$tmp/bin:$PATH" HOME="$tmp/home" DEPLOY_ROOT="$tmp/root" \
        "$bootstrap" postgres-service caddy-service database_admin "$tmp/deploy.pub" >/dev/null 2>&1; then
        fail "bootstrap accepted invalid $key"
    fi
}
assert_invalid_runtime_setting AUTH_SIGNUP_ENABLED invalid
assert_invalid_runtime_setting AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS 0
assert_invalid_runtime_setting AUTH_SIGNUP_RATE_LIMIT_WINDOW 0h
assert_invalid_runtime_setting AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS 0
assert_invalid_runtime_setting AUTH_LOGIN_IP_RATE_LIMIT_WINDOW 0m
assert_invalid_runtime_setting AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS 0
assert_invalid_runtime_setting AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW 0m
assert_invalid_runtime_setting AUTH_LOGIN_DELAY_BASE 0s
assert_invalid_runtime_setting AUTH_LOGIN_DELAY_MAX 0s
cp "$tmp/runtime.valid" "$tmp/root/.runtime.env"
sed -i 's/^AUTH_LOGIN_DELAY_BASE=.*/AUTH_LOGIN_DELAY_BASE=2s/; s/^AUTH_LOGIN_DELAY_MAX=.*/AUTH_LOGIN_DELAY_MAX=1s/' "$tmp/root/.runtime.env"
if PATH="$tmp/bin:$PATH" HOME="$tmp/home" DEPLOY_ROOT="$tmp/root" \
    "$bootstrap" postgres-service caddy-service database_admin "$tmp/deploy.pub" >/dev/null 2>&1; then
    fail 'bootstrap accepted Login delay max below its base'
fi
mv "$tmp/runtime.valid" "$tmp/root/.runtime.env"
[[ $(grep -c '^network create ' "$FAKE_DOCKER_LOG" || :) -eq 2 ]] || fail 'networks were not created exactly once'
[[ $(grep -c '^network connect ' "$FAKE_DOCKER_LOG" || :) -eq 2 ]] || fail 'containers were not attached exactly once'
grep -q 'CREATE DATABASE' "$FAKE_SQL_LOG" || fail 'database provisioning SQL is missing'
grep -q 'exec -i postgres-service psql --quiet --username database_admin --dbname postgres' "$FAKE_DOCKER_LOG" ||
    fail 'configured PostgreSQL admin role was not used'
grep -q 'finance_tracker_runtime' "$FAKE_SQL_LOG" || fail 'runtime role provisioning is missing'
grep -q 'finance_tracker_migrator' "$FAKE_SQL_LOG" || fail 'migrator role provisioning is missing'
grep -q 'GRANT CONNECT ON DATABASE finance_tracker TO finance_tracker_migrator' "$FAKE_SQL_LOG" ||
    fail 'migrator database access is missing'
if grep -q 'GRANT CONNECT, CREATE ON DATABASE' "$FAKE_SQL_LOG"; then
    fail 'migrator received unnecessary database-level CREATE privilege'
fi
grep -q 'REVOKE ALL ON SCHEMA public FROM finance_tracker_runtime' "$FAKE_SQL_LOG" ||
    fail 'runtime schema privileges are not reset before least-privilege grants'
grep -q 'NOINHERIT NOREPLICATION NOBYPASSRLS' "$FAKE_SQL_LOG" ||
    fail 'production roles are missing defensive attributes'
grep -q 'restrict,command=".*/deploy-ssh.sh" ssh-ed25519 .* finance-tracker-ci$' \
    "$tmp/home/.ssh/authorized_keys" || fail 'restricted deploy key was not installed'
runtime_secret=$(sed -n 's|.*runtime:\([^@]*\)@.*|\1|p' "$tmp/root/.runtime.env")
[[ -n "$runtime_secret" && "$output" != *"$runtime_secret"* ]] || fail 'runtime secret leaked to output'
[[ "$output" != *"$first_auth_secret"* && "$output" != *"$auth_secret"* ]] || fail 'rate-limit HMAC secret leaked to output'
[[ "$output" != *'database_admin'* ]] || fail 'shared PostgreSQL admin role leaked to output'

printf 'production bootstrap idempotency and secret handling passed.\n'
