#!/usr/bin/env bash
set -euo pipefail
((BASH_VERSINFO[0] >= 4)) || { printf 'Bash 4 or newer is required. Use Git Bash on Windows.\n' >&2; exit 1; }

infra_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
repo_root=$(cd -- "$infra_dir/.." && pwd -P)
api_root="$repo_root/apps/backend"
web_root="$repo_root/apps/frontend"
state_dir="$infra_dir/.state"
env_file="$infra_dir/.env.local"
lock_dir="$state_dir/dev-runner.lock"
ca_file="$state_dir/caddy-root.crt"
project=finance-tracker-backend
windows=false
case "$(uname -s)" in MINGW*|MSYS*) windows=true ;; esac
secret_keys=(DEV_DB_ADMIN_PASSWORD DEV_DB_PASSWORD DEV_DB_MIGRATOR_PASSWORD DEV_AUTH_RATE_LIMIT_HMAC_SECRET PREVIEW_DB_ADMIN_PASSWORD PREVIEW_DB_PASSWORD PREVIEW_DB_MIGRATOR_PASSWORD PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET)

fail() { printf '[error] %s\n' "$*" >&2; exit 1; }
require() { command -v "$1" >/dev/null 2>&1 || fail "Missing $1. See infra/README.md."; }
native_path() {
    if "$windows"; then cygpath -am "$1"; else printf '%s\n' "$1"; fi
}
docker_cli() {
    # Container paths and /PID flags must not be rewritten by Git Bash.
    MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker "$@"
}
compose() {
    docker_cli compose --project-name "$project" --file "$(native_path "$infra_dir/compose.yaml")" \
        --env-file "$(native_path "$env_file")" "$@"
}
go_tool_path() {
    local path
    path=$(cd -- "$api_root/tools" && go tool -n "$1")
    "$windows" && path=$(cygpath -u "$path")
    printf '%s\n' "$path"
}

usage() {
    cat <<'HELP'
Usage: bash infra/app.sh <command> [options]

  init                  Create local database credentials without overwriting them
  generate-contracts    Generate Frontend TypeScript contracts from Go DTOs
  infra                 Start Caddy and the development PostgreSQL container
  dev                   Start PostgreSQL, Caddy, Air and Next.js; Ctrl+C stops local runners
  preview               Build and start the production Frontend, API and preview database
  logs                  Follow Docker service logs (local Dev logs appear in dev's terminal)
  check [--database]    Check Backend and Frontend; optionally use the Dev database
  smoke [--mode MODE]   Verify HTTPS web, health and routing; MODE: dev, preview, both (default)
  db-stop --mode MODE   Stop only the selected database; MODE: dev or preview
  db-start --mode MODE  Start only the selected database; MODE: dev or preview
  cert-export           Export only the public Caddy root certificate
  trust                 Explicitly trust that CA in Windows Current User (Git Bash)
  stop-dev              Stop the owned Air/API runner and development database
  stop-preview          Stop the preview Frontend, API and database
  down                  Stop both modes and Caddy; preserve database and CA volumes
  help                  Show this help

Run this script in Git Bash on Windows. Go, Node.js/Corepack and Docker Desktop must be on PATH.
Dev can be accessed at http://127.0.0.1:3000/system-status.
Certificate trust is optional and is changed only by the trust command.
HELP
}

initialize() {
    require openssl
    umask 077
    mkdir -p -- "$state_dir"
    if [[ ! -e "$env_file" ]]; then
        # noclobber provides exclusive creation; never replace existing credentials.
        (
            set -o noclobber
            for key in "${secret_keys[@]}"; do
                value=$(openssl rand -hex 32)
                printf '%s=%s\n' "$key" "$value"
            done > "$env_file"
        ) || fail 'Could not create local settings; inspect infra/.env.local before retrying.'
        printf '[setup] Created local credentials.\n'
    else
        local key value
        local -A present=()
        while IFS='=' read -r key value || [[ -n "$key" ]]; do
            key=${key%$'\r'}
            [[ -z "$key" || "$key" == \#* ]] && continue
            [[ -z "${present[$key]:-}" ]] || fail "Duplicate $key in infra/.env.local."
            case "$key" in
                DEV_DB_ADMIN_PASSWORD|DEV_DB_PASSWORD|DEV_DB_MIGRATOR_PASSWORD|DEV_AUTH_RATE_LIMIT_HMAC_SECRET|PREVIEW_DB_ADMIN_PASSWORD|PREVIEW_DB_PASSWORD|PREVIEW_DB_MIGRATOR_PASSWORD|PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET)
                    present[$key]=1 ;;
                *) fail 'Unsupported entry in infra/.env.local; only supported credential keys are allowed.' ;;
            esac
        done < "$env_file"
        for key in "${secret_keys[@]}"; do
            if [[ -z "${present[$key]:-}" ]]; then
                printf '%s=%s\n' "$key" "$(openssl rand -hex 32)" >> "$env_file"
                printf '[setup] Added %s to local credentials.\n' "$key"
            fi
        done
    fi
}

load_settings() {
    local key value
    local -A saved=()
    while IFS='=' read -r key value || [[ -n "$key" ]]; do
        value=${value%$'\r'}
        key=${key%$'\r'}
        [[ -z "$key" || "$key" == \#* ]] && continue
        case "$key" in
            DEV_DB_ADMIN_PASSWORD|DEV_DB_PASSWORD|DEV_DB_MIGRATOR_PASSWORD|DEV_AUTH_RATE_LIMIT_HMAC_SECRET|PREVIEW_DB_ADMIN_PASSWORD|PREVIEW_DB_PASSWORD|PREVIEW_DB_MIGRATOR_PASSWORD|PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET)
                [[ "$value" =~ ^[0-9a-f]{64}$ ]] || fail "Invalid $key; expected 64 hexadecimal characters."
                saved[$key]=$value
                ;;
            *) fail 'Unsupported entry in infra/.env.local; only supported credential keys are allowed.' ;;
        esac
    done < "$env_file"
    for key in "${secret_keys[@]}"; do
        # Match Compose's environment-over-file precedence, without sourcing shell code.
        value=${!key:-${saved[$key]:-}}
        [[ "$value" =~ ^[0-9a-f]{64}$ ]] || fail "Missing or invalid $key in local configuration."
        printf -v "$key" '%s' "$value"
        export "${key?}"
    done
}

assert_docker() {
    require docker
    docker_cli version --format '{{.Server.Version}}' >/dev/null 2>&1 ||
        fail 'Docker Engine is unavailable. Open Docker Desktop and wait for its Linux engine, then retry.'
    local ids id owner actual
    ids=$(docker_cli ps -a --filter "label=com.docker.compose.project=$project" --format '{{.ID}}')
    for id in $ids; do
        owner=$(docker_cli inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")
        if "$windows" && [[ "$owner" =~ ^/mnt/([A-Za-z])/(.*)$ ]]; then
            owner="/${BASH_REMATCH[1]}/${BASH_REMATCH[2]}"
        elif "$windows"; then
            owner=$(cygpath -u "$owner")
        fi
        if [[ "$owner" =~ ^[A-Za-z]:\\ ]] && command -v wslpath >/dev/null 2>&1; then
            owner=$(wslpath -u "$owner")
        fi
        actual=$(cd -- "$owner" 2>/dev/null && pwd -P) ||
            fail 'Cannot verify the existing Compose project checkout.'
        [[ "$actual" == "$infra_dir" ]] ||
            fail 'This Compose project belongs to another checkout. Stop that checkout explicitly first.'
    done
}

assert_port() {
    local port=$1 service=${2:-} running
    if [[ -n "$service" ]]; then
        running=$(compose ps --status running -q "$service")
        [[ -n "$running" ]] && return 0
    fi
    require timeout
    # Open and close without sending data to a potentially unrelated listener.
    # shellcheck disable=SC2016 # $1 is expanded by the child Bash, not this shell.
    if timeout 2 bash -c 'exec 3<>"/dev/tcp/127.0.0.1/$1"' _ "$port" 2>/dev/null; then
        fail "Local port $port is in use. Stop its owner before starting this mode."
    fi
}

start_caddy() {
    # Caddy has its admin API disabled, so recreate it to load the current file.
    # Its certificate authority remains in the persistent caddy-data volume.
    compose up -d --force-recreate caddy
}

start_infrastructure() {
    assert_port 443 caddy
    assert_port 5433 postgres-dev
    start_caddy
    compose --profile dev up -d --wait postgres-dev
    compose --profile dev run --rm --no-deps db-provision-dev
    (cd -- "$api_root" && \
        MIGRATION_DATABASE_URL="postgres://finance_dev_migrator:$DEV_DB_MIGRATOR_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable" \
        DATABASE_RUNTIME_ROLE=finance_dev go run ./cmd/migrate up)
}

generate_contracts() {
    require go
    local tygo
    tygo=$(go_tool_path tygo)
    (cd -- "$api_root" && "$tygo" --config tygo.yaml generate)
}

process_start() {
    local stat
    local -a fields
    [[ "$1" =~ ^[1-9][0-9]*$ && -r "/proc/$1/stat" ]] || return 1
    IFS= read -r stat < "/proc/$1/stat" || return 1
    read -r -a fields <<< "${stat##*) }"
    printf '%s\n' "${fields[19]}" # Linux/MSYS /proc start time, field 22.
}

native_process_start() {
    local native_pid=$1 started
    [[ "$native_pid" =~ ^[1-9][0-9]*$ ]] || return 1
    started=$(powershell.exe -NoProfile -NonInteractive -Command \
        "try { [Console]::Out.Write([Diagnostics.Process]::GetProcessById($native_pid).StartTime.ToUniversalTime().Ticks) } catch { exit 1 }") || return 1
    started=${started//$'\r'/}
    [[ "$started" =~ ^[1-9][0-9]*$ ]] || return 1
    printf '%s\n' "$started"
}

record_child() {
    local label=$1 child=$2 native_pid started
    [[ "$label" =~ ^[a-z-]+$ ]] || fail 'Invalid development child label.'
    if "$windows"; then
        native_pid=$(ps -p "$child" | awk 'NR == 2 {print $4}')
        [[ "$native_pid" =~ ^[1-9][0-9]*$ ]] || fail "Cannot identify the $label Windows process."
        started=$(native_process_start "$native_pid") || fail "Cannot identify when the $label Windows process started."
    else
        native_pid=$child
        started=$(process_start "$child") || fail "Cannot identify when the $label process started."
    fi
    printf '%s %s %s %s\n' "$label" "$child" "$native_pid" "$started" >> "$lock_dir/children"
}

stop_recorded_children() {
    local label child native_pid started current remaining failed=''
    [[ -f "$lock_dir/children" ]] || return 0
    while read -r label child native_pid started || [[ -n "$label" ]]; do
        [[ -n "$label" ]] || continue
        if [[ ! "$label" =~ ^[a-z-]+$ || ! "$child" =~ ^[1-9][0-9]*$ ||
              ! "$native_pid" =~ ^[1-9][0-9]*$ || ! "$started" =~ ^[1-9][0-9]*$ ]]; then
            printf '[error] Invalid saved identity for a development child process.\n' >&2
            failed=1
            continue
        fi
        if "$windows"; then
            current=$(native_process_start "$native_pid") || continue
            if [[ "$current" != "$started" ]]; then
                printf '[error] Refusing to stop reused Windows PID %s for %s.\n' "$native_pid" "$label" >&2
                failed=1
                continue
            fi
            MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
                taskkill.exe /PID "$native_pid" /T /F >/dev/null 2>&1 || true
        else
            current=$(process_start "$child") || continue
            if [[ "$current" != "$started" ]]; then
                printf '[error] Refusing to stop reused PID %s for %s.\n' "$child" "$label" >&2
                failed=1
                continue
            fi
            kill -TERM -- "-$child" 2>/dev/null || true
        fi
    done < "$lock_dir/children"

    for ((attempt=0; attempt<50; attempt++)); do
        remaining=''
        while read -r label child native_pid started || [[ -n "$label" ]]; do
            [[ -n "$label" ]] || continue
            if "$windows"; then
                current=$(native_process_start "$native_pid") || continue
            else
                current=$(process_start "$child") || continue
            fi
            [[ "$current" != "$started" ]] || remaining=1
        done < "$lock_dir/children"
        [[ -z "$remaining" ]] && break
        sleep 0.1
    done

    while read -r label child native_pid started || [[ -n "$label" ]]; do
        [[ -n "$label" ]] || continue
        if "$windows"; then
            current=$(native_process_start "$native_pid") || continue
        else
            current=$(process_start "$child") || continue
        fi
        if [[ "$current" == "$started" ]]; then
            printf '[error] The %s development process did not stop.\n' "$label" >&2
            failed=1
        fi
    done < "$lock_dir/children"
    [[ -z "$failed" ]]
}

stop_unrecorded_child() {
    local child=$1 running native_pid
    [[ -n "$child" ]] || return 0
    if [[ -f "$lock_dir/children" ]] &&
        awk -v child="$child" '$2 == child { found=1 } END { exit !found }' "$lock_dir/children"; then
        return 0
    fi
    running=$(jobs -pr)
    [[ $'\n'"$running"$'\n' == *$'\n'"$child"$'\n'* ]] || return 0
    if "$windows"; then
        native_pid=$(ps -p "$child" | awk 'NR == 2 {print $4}')
        if [[ "$native_pid" =~ ^[1-9][0-9]*$ ]]; then
            MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
                taskkill.exe /PID "$native_pid" /T /F >/dev/null 2>&1 || true
        fi
    else
        kill -TERM -- "-$child" 2>/dev/null || true
    fi
}

follow_docker_logs() {
    # Keep a Bash wrapper alive so its stable Windows PID can own the native Docker process tree.
    MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
        docker compose --project-name "$project" --file "$(native_path "$infra_dir/compose.yaml")" \
        --env-file "$(native_path "$env_file")" logs --follow --tail 10 caddy postgres-dev &
    local follower=$!
    wait "$follower"
}

follow_dev_logs() {
    # Keep the same ownership shape as the native Docker log follower on Windows.
    tail -n +1 -f "$state_dir/dev-api.log" "$state_dir/dev-web.log" "$state_dir/dev-docker.log" &
    local follower=$!
    wait "$follower"
}

owner_alive() {
    local owner_pid owner_started current
    [[ -f "$lock_dir/owner" ]] || return 1
    read -r owner_pid owner_started < "$lock_dir/owner" || return 1
    current=$(process_start "$owner_pid") || return 1
    [[ "$current" == "$owner_started" ]]
}

clear_lock() {
    # Delete only the files we own, never recursively remove a computed path.
    [[ "$lock_dir" == "$infra_dir/.state/dev-runner.lock" && ! -L "$lock_dir" ]] ||
        fail 'Unexpected development lock location.'
    rm -f -- "$lock_dir/owner" "$lock_dir/children" "$lock_dir/stop"
    rmdir -- "$lock_dir"
}

start_dev() {
    require go
    require node
    require corepack
    require tail
    require ps
    [[ -r "/proc/$$/stat" ]] || fail 'Dev process ownership requires Git Bash on Windows or Linux /proc.'
    if "$windows"; then
        require taskkill.exe
        require powershell.exe
    fi
    if ! mkdir -- "$lock_dir" 2>/dev/null; then
        if owner_alive; then
            fail 'A dev runner is already starting or running in this checkout.'
        fi
        fail 'A previous dev lock remains. Run stop-dev to clear an inactive runner before retrying.'
    fi
    local api_pid='' web_pid='' docker_pid='' tail_pid='' started failed='' air
    # shellcheck disable=SC2329 # Invoked by the EXIT trap while locals remain in scope.
    cleanup_dev() {
        local status=$? cleanup_failed=''
        trap - EXIT INT TERM HUP
        stop_recorded_children || cleanup_failed=1
        stop_unrecorded_child "$web_pid"
        stop_unrecorded_child "$api_pid"
        stop_unrecorded_child "$docker_pid"
        stop_unrecorded_child "$tail_pid"
        local child
        for child in "$web_pid" "$api_pid" "$docker_pid" "$tail_pid"; do
            [[ -z "$child" ]] || wait "$child" 2>/dev/null || true
        done
        if [[ -z "$cleanup_failed" ]]; then
            clear_lock
        else
            printf '[error] Development cleanup was incomplete; ownership metadata was preserved for stop-dev.\n' >&2
            status=1
        fi
        exit "$status"
    }
    trap cleanup_dev EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    trap 'exit 129' HUP
    started=$(process_start "$$")
    printf '%s %s\n' "$$" "$started" > "$lock_dir/owner"
    : > "$lock_dir/children"
    printf '[dev] Installing Frontend dependencies from the lockfile.\n'
    (cd -- "$web_root" && corepack pnpm install --frozen-lockfile)
    [[ ! -e "$lock_dir/stop" ]] || exit 0
    assert_port 8080
    assert_port 3000
    start_infrastructure
    [[ ! -e "$lock_dir/stop" ]] || exit 0
    cd -- "$api_root"
    air=$(go_tool_path air)
    # Separate process groups on Linux; taskkill /T handles native Windows descendants.
    set -m
    : > "$state_dir/dev-api.log"
    : > "$state_dir/dev-web.log"
    : > "$state_dir/dev-docker.log"
    APP_ENV=development \
        TRUSTED_ORIGINS=http://127.0.0.1:3000,https://dev.finance-tracker.localhost \
        AUTH_RATE_LIMIT_HMAC_SECRET="$DEV_AUTH_RATE_LIMIT_HMAC_SECRET" \
        AUTH_SIGNUP_ENABLED="${AUTH_SIGNUP_ENABLED:-true}" \
        AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS="${AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS:-5}" \
        AUTH_SIGNUP_RATE_LIMIT_WINDOW="${AUTH_SIGNUP_RATE_LIMIT_WINDOW:-1h}" \
        AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS="${AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS:-20}" \
        AUTH_LOGIN_IP_RATE_LIMIT_WINDOW="${AUTH_LOGIN_IP_RATE_LIMIT_WINDOW:-15m}" \
        AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS="${AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS:-5}" \
        AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW="${AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW:-15m}" \
        AUTH_LOGIN_DELAY_BASE="${AUTH_LOGIN_DELAY_BASE:-250ms}" \
        AUTH_LOGIN_DELAY_MAX="${AUTH_LOGIN_DELAY_MAX:-2s}" \
        HTTP_ADDR=127.0.0.1:8080 \
        DATABASE_URL="postgres://finance_dev:$DEV_DB_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable" \
        "$air" -c .air.toml > "$state_dir/dev-api.log" 2>&1 &
    api_pid=$!
    record_child api "$api_pid"
    cd -- "$web_root"
    API_INTERNAL_URL=http://127.0.0.1:8080 corepack pnpm dev > "$state_dir/dev-web.log" 2>&1 &
    web_pid=$!
    record_child web "$web_pid"
    follow_docker_logs > "$state_dir/dev-docker.log" 2>&1 &
    docker_pid=$!
    record_child docker-logs "$docker_pid"
    follow_dev_logs &
    tail_pid=$!
    record_child log-tail "$tail_pid"
    printf '[dev] HTTP: http://127.0.0.1:3000/system-status\n'
    printf '[dev] Optional HTTPS: https://dev.finance-tracker.localhost/system-status\n'
    printf '[dev] Ctrl+C stops Air/API, Next.js and log followers; Docker infrastructure stays available.\n'
    while [[ ! -e "$lock_dir/stop" ]]; do
        kill -0 "$api_pid" 2>/dev/null || { failed='Go development runner'; break; }
        kill -0 "$web_pid" 2>/dev/null || { failed='Next.js development runner'; break; }
        sleep 0.2
    done
    if [[ ! -e "$lock_dir/stop" ]]; then
        fail "$failed stopped unexpectedly. See the Dev logs above."
    fi
    # Run EXIT cleanup while this function's local child job IDs are still in scope.
    exit 0
}

stop_dev() {
    local managed_runner=false
    if [[ -d "$lock_dir" ]]; then
        managed_runner=true
        if [[ ! -f "$lock_dir/owner" ]]; then
            fail 'The dev runner is starting or its lock is incomplete. Inspect its terminal before retrying.'
        fi
        if owner_alive; then
            printf 'stop\n' > "$lock_dir/stop"
            for ((attempt=0; attempt<150; attempt++)); do
                [[ -d "$lock_dir" ]] || break
                sleep 0.1
            done
            [[ ! -d "$lock_dir" ]] ||
                fail 'The dev runner did not stop within 15 seconds. Inspect its terminal.'
        else
            stop_recorded_children ||
                fail 'Could not stop every orphaned development process; ownership metadata was preserved.'
            clear_lock
        fi
    fi
    compose --profile dev stop postgres-dev
    if "$managed_runner"; then
        assert_port 3000
        assert_port 8080
    fi
}

export_ca() {
    for ((attempt=0; attempt<40; attempt++)); do
        if compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$(native_path "$ca_file")" 2>/dev/null; then
            return 0
        fi
        sleep 0.5
    done
    fail 'Cannot export the Caddy root certificate. Start infra or preview and inspect Caddy logs.'
}

checks() {
    require go
    require gofmt
    require node
    require corepack
    require sha256sum
    bash "$infra_dir/production/check.sh"
    if "$database"; then
        initialize
        load_settings
        assert_docker
        start_infrastructure
        export TEST_DATABASE_URL="postgres://finance_dev:$DEV_DB_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable"
        export TEST_MIGRATION_DATABASE_URL="postgres://finance_dev_migrator:$DEV_DB_MIGRATOR_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable"
        export TEST_DATABASE_RUNTIME_ROLE=finance_dev
    fi
    local unformatted staticcheck suffix='' before_platform_contract after_platform_contract
    local before_auth_contract after_auth_contract before_ledger_contract after_ledger_contract
    "$windows" && suffix=.exe
    cd -- "$api_root"
    unformatted=$(gofmt -l cmd internal migrations tools/cmd)
    [[ -z "$unformatted" ]] || { printf '%s\n' "$unformatted"; fail 'Run gofmt on the listed files.'; }
    go run ./cmd/archcheck
    go -C tools vet ./cmd/deprecatedcheck
    go -C tools test -count=1 ./cmd/deprecatedcheck
    staticcheck=$(go_tool_path deprecatedcheck)
    "$staticcheck" -checks=SA1019,DEPR1001,DEPR1002 -show-ignored -fail=all ./...
    (cd -- tools && "$staticcheck" -checks=SA1019,DEPR1001,DEPR1002 -show-ignored -fail=all ./cmd/...)
    go vet ./...
    go test -count=1 ./...
    mkdir -p bin
    go build -trimpath -o "bin/api$suffix" ./cmd/api
    go build -trimpath -o "bin/migrate$suffix" ./cmd/migrate
    before_platform_contract=$(sha256sum "$web_root/lib/api/generated/platform.ts")
    before_auth_contract=$(sha256sum "$web_root/lib/api/generated/auth.ts")
    before_ledger_contract=$(sha256sum "$web_root/lib/api/generated/ledger.ts")
    generate_contracts
    after_platform_contract=$(sha256sum "$web_root/lib/api/generated/platform.ts")
    after_auth_contract=$(sha256sum "$web_root/lib/api/generated/auth.ts")
    after_ledger_contract=$(sha256sum "$web_root/lib/api/generated/ledger.ts")
    [[ "$before_platform_contract" == "$after_platform_contract" ]] || fail 'Generated Platform TypeScript contract drifted; commit the regenerated file.'
    [[ "$before_auth_contract" == "$after_auth_contract" ]] || fail 'Generated Auth TypeScript contract drifted; commit the regenerated file.'
    [[ "$before_ledger_contract" == "$after_ledger_contract" ]] || fail 'Generated Ledger TypeScript contract drifted; commit the regenerated file.'
    cd -- "$web_root"
    corepack pnpm install --frozen-lockfile
    corepack pnpm lint
    corepack pnpm typecheck
    corepack pnpm test
    corepack pnpm build
    [[ -f .next/standalone/server.js ]] || fail 'Next.js standalone output was not created.'
}

database_service() {
    case "$mode" in
        dev) printf 'postgres-dev\n' ;;
        preview) printf 'postgres-preview\n' ;;
        *) fail '--mode must be dev or preview.' ;;
    esac
}

database_stop() {
    local service
    service=$(database_service)
    compose --profile "$mode" stop "$service"
    printf '[database] Stopped %s; application processes remain running.\n' "$service"
}

database_start() {
    local service
    service=$(database_service)
    compose --profile "$mode" up -d --wait "$service"
    compose --profile "$mode" run --rm --no-deps "db-provision-$mode"
    if [[ "$mode" == dev ]]; then
        (cd -- "$api_root" && \
            MIGRATION_DATABASE_URL="postgres://finance_dev_migrator:$DEV_DB_MIGRATOR_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable" \
            DATABASE_RUNTIME_ROLE=finance_dev go run ./cmd/migrate up)
    else
        compose --profile preview run --rm --no-deps migrate-preview
    fi
    printf '[database] Started %s.\n' "$service"
}

action=${1:-help}
[[ $# == 0 ]] || shift
mode=both
mode_set=false
database=false
while [[ $# -gt 0 ]]; do
    case "$1" in
        --mode)
            case "$action" in smoke|db-stop|db-start) ;; *) fail '--mode is valid only with smoke, db-stop or db-start.' ;; esac
            [[ $# -ge 2 ]] || fail '--mode requires a value.'
            mode=$2; mode_set=true; shift 2 ;;
        --database)
            [[ "$action" == check ]] || fail '--database is valid only with check.'
            database=true; shift ;;
        *) fail "Unknown option: $1. Run bash infra/app.sh help." ;;
    esac
done
case "$mode" in dev|preview|both) ;; *) fail '--mode must be dev, preview or both.' ;; esac
if [[ "$action" == db-stop || "$action" == db-start ]]; then
    "$mode_set" || fail '--mode is required with db-stop and db-start.'
    [[ "$mode" != both ]] || fail '--mode must be dev or preview for database lifecycle commands.'
fi
case "$action" in
    help|-h|--help) usage; exit 0 ;;
    check) checks; exit 0 ;;
    generate-contracts) generate_contracts; exit 0 ;;
    init|infra|dev|preview|logs|smoke|db-stop|db-start|cert-export|trust|stop-dev|stop-preview|down) ;;
    *) fail "Unknown command: $action. Run bash infra/app.sh help." ;;
esac
initialize
load_settings
[[ "$action" != init ]] || { printf '[setup] Local configuration is ready.\n'; exit 0; }
assert_docker
case "$action" in
    infra) start_infrastructure ;;
    dev) start_dev ;;
    preview)
        assert_port 443 caddy
        start_caddy
        compose --profile preview up --build -d --wait postgres-preview api-preview web-preview
        printf '[preview] https://preview.finance-tracker.localhost/system-status\n' ;;
    logs) compose --profile dev --profile preview logs --follow --tail 50 ;;
    stop-dev) stop_dev ;;
    stop-preview) compose --profile preview stop web-preview api-preview postgres-preview ;;
    db-stop) database_stop ;;
    db-start) database_start ;;
    down)
        stop_dev
        compose --profile dev --profile preview down
        printf '[stop] Containers stopped; database and CA volumes retained.\n' ;;
    cert-export)
        export_ca
        printf '[certificate] Public root certificate: %s\n' "$ca_file" ;;
    trust)
        "$windows" || fail 'Automatic trust is supported only in Git Bash on Windows. Use cert-export with your OS trust store.'
        require certutil.exe
        assert_port 443 caddy
        start_caddy
        export_ca
        fingerprint=$(openssl x509 -in "$ca_file" -noout -fingerprint -sha1)
        fingerprint=${fingerprint#*=}
        fingerprint=${fingerprint//:/}
        if ! MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' certutil.exe -user -store Root "$fingerprint" >/dev/null 2>&1; then
            MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' certutil.exe -user -addstore Root "$(native_path "$ca_file")"
        fi
        printf '[trust] Windows Current User trusts this Caddy CA. Private keys remain in Docker.\n' ;;
    smoke)
        require go
        export_ca
        cd -- "$api_root"
        go run ./cmd/smoke -ca "$(native_path "$ca_file")" -mode "$mode" ;;
esac
