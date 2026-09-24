#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

for script in "$script_dir"/*.sh; do
    bash -n "$script"
done
case "$(uname -s)" in
    MINGW*|MSYS*)
        printf 'production deployment Bash syntax passed; Linux behavior tests run in integration CI.\n'
        exit 0
        ;;
esac
bash "$script_dir/bootstrap_test.sh"
bash "$script_dir/deploy-ssh_test.sh"
bash "$script_dir/deploy_test.sh"

if [[ "${1:-}" == --compose ]]; then
    [[ $# -eq 1 ]] || { printf 'production_check: usage: check.sh [--compose]\n' >&2; exit 2; }
    command -v docker >/dev/null 2>&1 || { printf 'production_check: Docker is required for --compose\n' >&2; exit 2; }
    tmp=$(mktemp -d)
    cleanup() {
        rm -rf -- "$tmp"
    }
    trap cleanup EXIT
    chmod 700 "$tmp"
    runtime_password=$(printf '1%.0s' {1..64})
    migrator_password=$(printf '2%.0s' {1..64})
    auth_rate_limit_secret=$(printf '3%.0s' {1..64})
    digest=$(printf 'a%.0s' {1..64})
    cat > "$tmp/runtime.env" <<EOF
DATABASE_URL=postgres://finance_tracker_runtime:${runtime_password}@finance-tracker-postgres:5432/finance_tracker?sslmode=disable
MIGRATION_DATABASE_URL=postgres://finance_tracker_migrator:${migrator_password}@finance-tracker-postgres:5432/finance_tracker?sslmode=disable
DATABASE_RUNTIME_ROLE=finance_tracker_runtime
AUTH_RATE_LIMIT_HMAC_SECRET=${auth_rate_limit_secret}
AUTH_SIGNUP_ENABLED=false
AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=7
AUTH_SIGNUP_RATE_LIMIT_WINDOW=30m
AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=30
AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=20m
AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=7
AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=25m
AUTH_LOGIN_DELAY_BASE=100ms
AUTH_LOGIN_DELAY_MAX=1500ms
EOF
    cat > "$tmp/release.env" <<EOF
DEPLOY_SHA=1111111111111111111111111111111111111111
API_IMAGE=ghcr.io/parinyadagon/finance-tracker-api@sha256:${digest}
WEB_IMAGE=ghcr.io/parinyadagon/finance-tracker-web@sha256:${digest}
APP_ACCESS_MODE=maintenance
AUTH_SIGNUP_ENABLED=false
EOF
    rendered=$(docker compose --project-name finance-tracker-production-check \
        --file "$script_dir/compose.yaml" --env-file "$tmp/runtime.env" \
        --env-file "$tmp/release.env" config)
    grep -Eq 'AUTH_SIGNUP_ENABLED: "?false"?' <<< "$rendered" ||
        { printf 'production_check: Sign Up toggle override was not rendered\n' >&2; exit 1; }
    grep -Eq 'APP_ACCESS_MODE: "?maintenance"?' <<< "$rendered" ||
        { printf 'production_check: access mode was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS: "?7"?' <<< "$rendered" ||
        { printf 'production_check: Sign Up attempts override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_SIGNUP_RATE_LIMIT_WINDOW: "?30m"?' <<< "$rendered" ||
        { printf 'production_check: Sign Up window override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS: "?30"?' <<< "$rendered" ||
        { printf 'production_check: Login IP attempts override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_LOGIN_IP_RATE_LIMIT_WINDOW: "?20m"?' <<< "$rendered" ||
        { printf 'production_check: Login IP window override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS: "?7"?' <<< "$rendered" ||
        { printf 'production_check: Login account attempts override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW: "?25m"?' <<< "$rendered" ||
        { printf 'production_check: Login account window override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_LOGIN_DELAY_BASE: "?100ms"?' <<< "$rendered" ||
        { printf 'production_check: Login delay base override was not rendered\n' >&2; exit 1; }
    grep -Eq 'AUTH_LOGIN_DELAY_MAX: "?1500ms"?' <<< "$rendered" ||
        { printf 'production_check: Login delay max override was not rendered\n' >&2; exit 1; }
    unset runtime_password migrator_password auth_rate_limit_secret digest
elif [[ $# -ne 0 ]]; then
    printf 'production_check: usage: check.sh [--compose]\n' >&2
    exit 2
fi

printf 'production deployment checks passed.\n'
