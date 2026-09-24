#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
deploy="$script_dir/deploy.sh"

fail() {
    printf 'deploy_test: %s\n' "$1" >&2
    exit 1
}

tmp=$(mktemp -d)
cleanup() {
    rm -rf -- "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/bin" "$tmp/root"
printf '#!/usr/bin/env bash\nexit 99\n' > "$tmp/bin/docker"
chmod +x "$tmp/bin/docker"
printf 'DATABASE_URL=postgres://runtime:secret@db:5432/finance_tracker\nMIGRATION_DATABASE_URL=postgres://migrator:secret@db:5432/finance_tracker\nDATABASE_RUNTIME_ROLE=finance_tracker_runtime\nAUTH_RATE_LIMIT_HMAC_SECRET=%064d\n' 3 > "$tmp/root/.runtime.env"
chmod 600 "$tmp/root/.runtime.env"
cp "$script_dir/compose.yaml" "$tmp/root/compose.yaml" 2>/dev/null || :

set +e
output=$(printf 'token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/root" "$deploy" invalid ref ref invalid 2>&1)
status=$?
set -e

[[ $status -eq 2 ]] || fail "invalid arguments returned $status instead of 2"
[[ "$output" == *'expected a 40-character lowercase commit SHA'* ]] || fail 'invalid SHA error is missing'

cat > "$tmp/bin/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$FAKE_DOCKER_LOG"
if [[ " $* " == *' login '* ]]; then
    read -r token
    [[ "$token" == 'workflow-token' ]]
fi
if [[ " $* " == *' compose '* && " $* " == *' run --rm migrate up '* ]]; then
    exit "${FAKE_MIGRATION_STATUS:-0}"
fi
exit 0
FAKE_DOCKER
chmod +x "$tmp/bin/docker"

cat > "$tmp/bin/curl" <<'FAKE_CURL'
#!/usr/bin/env bash
set -euo pipefail
[[ "${FAKE_HEALTH_STATUS:-0}" -eq 0 ]] || exit "$FAKE_HEALTH_STATUS"
case "${*: -1}" in
    */api/health/live|*/api/health/ready) printf '{"status":"ok"}\n' ;;
    */system-status) printf '<main data-testid="system-status-page"></main>\n' ;;
    */api/auth/sign-up)
        if [[ "${DEPLOY_ACCESS_MODE:-live}" == maintenance && "$*" == *'--write-out'* ]]; then
            printf '503'
        else
            printf '{"enabled":true}\n'
        fi
        ;;
    */)
        if [[ "${DEPLOY_ACCESS_MODE:-live}" == maintenance ]]; then printf '503'; else printf '200'; fi
        ;;
    *) exit 22 ;;
esac
FAKE_CURL
chmod +x "$tmp/bin/curl"

api_image="ghcr.io/parinyadagon/finance-tracker-api@sha256:$(printf 'a%.0s' {1..64})"
web_image="ghcr.io/parinyadagon/finance-tracker-web@sha256:$(printf 'b%.0s' {1..64})"
release_sha=$(printf 'c%.0s' {1..40})
export FAKE_DOCKER_LOG="$tmp/docker.log"

set +e
output=$(printf 'workflow-token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/root" "$deploy" \
    "$release_sha" "$api_image" "$web_image" maintenance 2>&1)
status=$?
set -e

[[ $status -eq 0 ]] || fail "valid deployment returned $status: $output"
[[ -f "$tmp/root/.current.env" ]] || fail 'successful deployment did not record the current release'
grep -Fxq "DEPLOY_SHA=$release_sha" "$tmp/root/.current.env" || fail 'current release is missing its commit SHA'
grep -Fxq "API_IMAGE=$api_image" "$tmp/root/.current.env" || fail 'current release is missing its API digest'
grep -Fxq "WEB_IMAGE=$web_image" "$tmp/root/.current.env" || fail 'current release is missing its Web digest'
grep -Fxq 'APP_ACCESS_MODE=maintenance' "$tmp/root/.current.env" || fail 'current release is missing its access mode'
grep -Fxq 'AUTH_SIGNUP_ENABLED=false' "$tmp/root/.current.env" || fail 'maintenance release did not disable Sign Up'
[[ "$output" != *'workflow-token'* ]] || fail 'workflow token leaked to deployment output'

output=$(printf 'workflow-token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/root" "$deploy" \
    "$release_sha" "$api_image" "$web_image" live 2>&1)
[[ $? -eq 0 ]] || fail "live deployment failed: $output"
grep -Fxq 'APP_ACCESS_MODE=live' "$tmp/root/.current.env" || fail 'live release is missing its access mode'
grep -Fxq 'AUTH_SIGNUP_ENABLED=true' "$tmp/root/.current.env" || fail 'live release did not enable Sign Up'

cp "$tmp/root/.current.env" "$tmp/current.before"
: > "$FAKE_DOCKER_LOG"
next_api="ghcr.io/parinyadagon/finance-tracker-api@sha256:$(printf 'd%.0s' {1..64})"
next_web="ghcr.io/parinyadagon/finance-tracker-web@sha256:$(printf 'e%.0s' {1..64})"
next_sha=$(printf 'f%.0s' {1..40})
set +e
output=$(printf 'workflow-token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/root" \
    FAKE_MIGRATION_STATUS=17 "$deploy" "$next_sha" "$next_api" "$next_web" live 2>&1)
status=$?
set -e

[[ $status -ne 0 ]] || fail 'migration failure returned success'
cmp -s "$tmp/current.before" "$tmp/root/.current.env" || fail 'migration failure changed the active release'
[[ "$output" == *'migration failed; active release was not changed'* ]] || fail 'migration failure message is missing'
if grep -q ' up -d ' "$FAKE_DOCKER_LOG"; then
    fail 'migration failure attempted to replace application containers'
fi

: > "$FAKE_DOCKER_LOG"
set +e
output=$(printf 'workflow-token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/root" \
    DEPLOY_HEALTH_ATTEMPTS=1 DEPLOY_HEALTH_INTERVAL=0 FAKE_HEALTH_STATUS=22 \
    "$deploy" "$next_sha" "$next_api" "$next_web" live 2>&1)
status=$?
set -e

[[ $status -ne 0 ]] || fail 'health failure returned success'
cmp -s "$tmp/current.before" "$tmp/root/.current.env" || fail 'health failure changed the active release record'
[[ "$output" == *'health validation failed; previous release restored'* ]] || fail 'rollback result is missing'
candidate_up_count=$(grep -c ' up -d ' "$FAKE_DOCKER_LOG" || :)
[[ $candidate_up_count -eq 2 ]] || fail "health failure expected candidate and rollback starts, got $candidate_up_count"
grep -q -- '--env-file .*/\.current.env up -d ' "$FAKE_DOCKER_LOG" || fail 'health failure did not restart the recorded release'

: > "$FAKE_DOCKER_LOG"
exec 8> "$tmp/root/.deploy.lock"
flock -n 8 || fail 'test could not acquire the deployment lock'
set +e
output=$(printf 'workflow-token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/root" \
    "$deploy" "$next_sha" "$next_api" "$next_web" live 2>&1)
status=$?
set -e
flock -u 8

[[ $status -eq 75 ]] || fail "concurrent deployment returned $status instead of 75"
[[ "$output" == *'another deployment is already running'* ]] || fail 'concurrent deployment message is missing'
[[ ! -s "$FAKE_DOCKER_LOG" ]] || fail 'concurrent deployment invoked Docker'

mkdir -p "$tmp/first"
cp "$tmp/root/.runtime.env" "$tmp/first/.runtime.env"
cp "$script_dir/compose.yaml" "$tmp/first/compose.yaml"
: > "$FAKE_DOCKER_LOG"
set +e
output=$(printf 'workflow-token\n' | PATH="$tmp/bin:$PATH" DEPLOY_ROOT="$tmp/first" \
    DEPLOY_HEALTH_ATTEMPTS=1 DEPLOY_HEALTH_INTERVAL=0 FAKE_HEALTH_STATUS=22 \
    "$deploy" "$next_sha" "$next_api" "$next_web" live 2>&1)
status=$?
set -e

[[ $status -ne 0 ]] || fail 'first deployment health failure returned success'
[[ "$output" == *'health validation failed; first release stopped'* ]] || fail 'first deployment cleanup result is missing'
grep -q ' stop api web' "$FAKE_DOCKER_LOG" || fail 'first deployment failure did not stop its application containers'
[[ ! -e "$tmp/first/.current.env" ]] || fail 'first deployment failure recorded an active release'

printf 'deploy CLI validation, success, failure, rollback, concurrency and first-release paths passed.\n'
