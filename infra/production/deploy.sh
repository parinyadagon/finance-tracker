#!/usr/bin/env bash
set -euo pipefail

fail_usage() {
    printf 'deploy: %s\n' "$1" >&2
    exit 2
}

[[ $# -eq 3 ]] || fail_usage 'usage: deploy.sh <commit-sha> <api-image-digest> <web-image-digest>'

release_sha=$1
api_image=$2
web_image=$3

[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || fail_usage 'expected a 40-character lowercase commit SHA'
[[ "$api_image" =~ ^ghcr\.io/parinyadagon/finance-tracker-api@sha256:[0-9a-f]{64}$ ]] ||
    fail_usage 'expected the Finance Tracker API image pinned by sha256 digest'
[[ "$web_image" =~ ^ghcr\.io/parinyadagon/finance-tracker-web@sha256:[0-9a-f]{64}$ ]] ||
    fail_usage 'expected the Finance Tracker Web image pinned by sha256 digest'

deploy_root=${DEPLOY_ROOT:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)}
compose_file="$deploy_root/compose.yaml"
runtime_env="$deploy_root/.runtime.env"
current_env="$deploy_root/.current.env"
previous_env="$deploy_root/.previous.env"
lock_file="$deploy_root/.deploy.lock"

[[ -f "$compose_file" ]] || fail_usage 'production Compose file is missing'
[[ -f "$runtime_env" ]] || fail_usage 'production runtime environment is missing'

runtime_mode=$(stat -c '%a' "$runtime_env")
(( (8#$runtime_mode & 077) == 0 )) || fail_usage 'production runtime environment must not be group/world accessible'

exec 9> "$lock_file"
if ! flock -n 9; then
    printf 'deploy: another deployment is already running\n' >&2
    exit 75
fi

registry_dir=$(mktemp -d "$deploy_root/.registry.XXXXXX")
candidate_env=$(mktemp "$deploy_root/.candidate.XXXXXX")
cleanup() {
    rm -f -- "$candidate_env"
    rm -rf -- "$registry_dir"
}
trap cleanup EXIT
chmod 700 "$registry_dir"
chmod 600 "$candidate_env"
printf 'DEPLOY_SHA=%s\nAPI_IMAGE=%s\nWEB_IMAGE=%s\n' \
    "$release_sha" "$api_image" "$web_image" > "$candidate_env"

IFS= read -r registry_token
[[ -n "$registry_token" ]] || fail_usage 'registry token is required on standard input'
printf '%s\n' "$registry_token" |
    docker --config "$registry_dir" login ghcr.io --username parinyadagon --password-stdin >/dev/null
unset registry_token

docker --config "$registry_dir" pull "$api_image" >/dev/null
docker --config "$registry_dir" pull "$web_image" >/dev/null

compose() {
    docker --config "$registry_dir" compose --project-name finance-tracker \
        --file "$compose_file" --env-file "$runtime_env" --env-file "$1" "${@:2}"
}

if ! compose "$candidate_env" run --rm migrate up; then
    printf 'deploy: migration failed; active release was not changed\n' >&2
    exit 1
fi

restore_previous() {
    local reason=$1
    if [[ -f "$current_env" ]]; then
        if compose "$current_env" up -d --no-deps --pull never api web; then
            printf 'deploy: %s; previous release restored\n' "$reason" >&2
        else
            printf 'deploy: %s; previous release rollback failed\n' "$reason" >&2
        fi
    else
        compose "$candidate_env" stop api web >/dev/null 2>&1 || true
        printf 'deploy: %s; first release stopped\n' "$reason" >&2
    fi
    return 1
}

if ! compose "$candidate_env" up -d --no-deps --pull never api web; then
    restore_previous 'application start failed'
    exit 1
fi

check_health() {
    local live ready page
    live=$(curl --silent --show-error --fail --proto '=https' --tlsv1.2 --max-time 10 \
        https://finance-tracker.parinx.dev/api/health/live) || return 1
    ready=$(curl --silent --show-error --fail --proto '=https' --tlsv1.2 --max-time 10 \
        https://finance-tracker.parinx.dev/api/health/ready) || return 1
    page=$(curl --silent --show-error --fail --proto '=https' --tlsv1.2 --max-time 10 \
        https://finance-tracker.parinx.dev/system-status) || return 1
    [[ "$live" == '{"status":"ok"}' && "$ready" == '{"status":"ok"}' &&
        "$page" == *'data-testid="system-status-page"'* ]]
}

health_attempts=${DEPLOY_HEALTH_ATTEMPTS:-30}
health_interval=${DEPLOY_HEALTH_INTERVAL:-2}
healthy=false
for ((attempt = 1; attempt <= health_attempts; attempt++)); do
    if check_health; then
        healthy=true
        break
    fi
    (( attempt == health_attempts )) || sleep "$health_interval"
done
if [[ "$healthy" != true ]]; then
    restore_previous 'health validation failed'
    exit 1
fi

if [[ -f "$current_env" ]]; then
    previous_tmp=$(mktemp "$deploy_root/.previous.XXXXXX")
    chmod 600 "$previous_tmp"
    cp -- "$current_env" "$previous_tmp"
    mv -f -- "$previous_tmp" "$previous_env"
fi
mv -f -- "$candidate_env" "$current_env"
candidate_env="$deploy_root/.candidate.completed"
printf 'deploy: release %s is healthy\n' "$release_sha"
