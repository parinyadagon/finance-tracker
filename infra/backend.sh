#!/usr/bin/env bash
set -euo pipefail
((BASH_VERSINFO[0] >= 4)) || { printf 'Bash 4 or newer is required. Use Git Bash on Windows.\n' >&2; exit 1; }

infra_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
repo_root=$(cd -- "$infra_dir/.." && pwd -P)
api_root="$repo_root/apps/backend"
state_dir="$infra_dir/.state"
env_file="$infra_dir/.env.local"
lock_dir="$state_dir/dev-runner.lock"
ca_file="$state_dir/caddy-root.crt"
project=finance-tracker-backend
windows=false
case "$(uname -s)" in MINGW*|MSYS*) windows=true ;; esac
secret_keys=(DEV_DB_ADMIN_PASSWORD DEV_DB_PASSWORD PREVIEW_DB_ADMIN_PASSWORD PREVIEW_DB_PASSWORD)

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

usage() {
    cat <<'HELP'
Usage: bash infra/backend.sh <command> [options]

  init                  Create local database credentials without overwriting them
  infra                 Start Caddy and the development PostgreSQL container
  dev                   Start infrastructure and Air; Ctrl+C stops the Go runner
  preview               Build and start the production image and preview database
  logs                  Follow Docker service logs (Air logs appear in dev's terminal)
  check [--database]    Run formatting, vet, tests and build; optionally use the dev DB
  smoke [--mode MODE]   Verify HTTPS health and routing; MODE: dev, preview, both (default)
  cert-export           Export only the public Caddy root certificate
  trust                 Explicitly trust that CA in Windows Current User (Git Bash)
  stop-dev              Stop the owned Air/API runner and development database
  stop-preview          Stop the preview API and database
  down                  Stop both modes and Caddy; preserve database and CA volumes
  help                  Show this help

Run this script in Git Bash on Windows. Go and Docker Desktop must be on PATH.
Dev can be accessed directly at http://127.0.0.1:8080/api/health/ready.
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
            DEV_DB_ADMIN_PASSWORD|DEV_DB_PASSWORD|PREVIEW_DB_ADMIN_PASSWORD|PREVIEW_DB_PASSWORD)
                [[ "$value" =~ ^[0-9a-f]{64}$ ]] || fail "Invalid $key; expected 64 hexadecimal characters."
                saved[$key]=$value
                ;;
            *) fail 'Unsupported entry in infra/.env.local; only database credential keys are allowed.' ;;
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
        "$windows" && owner=$(cygpath -u "$owner")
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

start_infrastructure() {
    assert_port 8443 caddy
    assert_port 5433 postgres-dev
    compose --profile dev up -d caddy postgres-dev
}

process_start() {
    local stat
    local -a fields
    [[ "$1" =~ ^[1-9][0-9]*$ && -r "/proc/$1/stat" ]] || return 1
    IFS= read -r stat < "/proc/$1/stat" || return 1
    read -r -a fields <<< "${stat##*) }"
    printf '%s\n' "${fields[19]}" # Linux/MSYS /proc start time, field 22.
}

owner_alive() {
    local owner_pid owner_started current
    [[ -f "$lock_dir/owner" ]] || return 1
    read -r owner_pid owner_started < "$lock_dir/owner" || return 1
    current=$(process_start "$owner_pid") || return 1
    [[ "$current" == "$owner_started" ]]
}

clear_lock() {
    # Delete only the two files we own, never recursively remove a computed path.
    [[ "$lock_dir" == "$infra_dir/.state/dev-runner.lock" && ! -L "$lock_dir" ]] ||
        fail 'Unexpected development lock location.'
    rm -f -- "$lock_dir/owner" "$lock_dir/stop"
    rmdir -- "$lock_dir"
}

stop_child() {
    local child=$1 running native_pid
    [[ -n "$child" ]] || return 0
    # Only terminate a job still owned by this Bash invocation, never an image name.
    running=$(jobs -pr)
    if [[ $'\n'"$running"$'\n' == *$'\n'"$child"$'\n'* ]]; then
        if "$windows"; then
            native_pid=$(ps -p "$child" | awk 'NR == 2 {print $4}')
            if [[ "$native_pid" =~ ^[1-9][0-9]*$ ]]; then
                MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' taskkill.exe /PID "$native_pid" /T /F >/dev/null 2>&1 || true
            fi
        else
            kill -TERM -- "-$child" 2>/dev/null || true
        fi
    fi
    wait "$child" 2>/dev/null || true
}

start_dev() {
    require go
    require tail
    require ps
    [[ -r "/proc/$$/stat" ]] || fail 'Dev process ownership requires Git Bash on Windows or Linux /proc.'
    "$windows" && require taskkill.exe
    if ! mkdir -- "$lock_dir" 2>/dev/null; then
        if owner_alive; then
            fail 'A dev runner is already starting or running in this checkout.'
        fi
        fail 'A previous dev lock remains. Run stop-dev to clear an inactive runner before retrying.'
    fi
    local api_pid='' docker_pid='' tail_pid='' result=0 started
    # shellcheck disable=SC2329 # Invoked by the EXIT trap while locals remain in scope.
    cleanup_dev() {
        local status=$?
        trap - EXIT INT TERM HUP
        stop_child "$api_pid"
        stop_child "$docker_pid"
        stop_child "$tail_pid"
        clear_lock
        exit "$status"
    }
    trap cleanup_dev EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    trap 'exit 129' HUP
    started=$(process_start "$$")
    printf '%s %s\n' "$$" "$started" > "$lock_dir/owner"
    assert_port 8080
    start_infrastructure
    [[ ! -e "$lock_dir/stop" ]] || exit 0
    cd -- "$api_root"
    # Separate process groups on Linux; taskkill /T handles native Windows descendants.
    set -m
    : > "$state_dir/dev-api.log"
    : > "$state_dir/dev-docker.log"
    HTTP_ADDR=127.0.0.1:8080 \
        DATABASE_URL="postgres://finance_dev:$DEV_DB_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable" \
        go tool -modfile=tools/go.mod air -c .air.toml > "$state_dir/dev-api.log" 2>&1 &
    api_pid=$!
    # Invoke the native CLI directly so this tracked job is the logs process.
    MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
        docker compose --project-name "$project" --file "$(native_path "$infra_dir/compose.yaml")" \
        --env-file "$(native_path "$env_file")" logs --follow --tail 10 caddy postgres-dev \
        > "$state_dir/dev-docker.log" 2>&1 &
    docker_pid=$!
    tail -n +1 -f "$state_dir/dev-api.log" "$state_dir/dev-docker.log" &
    tail_pid=$!
    printf '[dev] HTTP: http://127.0.0.1:8080/api/health/ready\n'
    printf '[dev] Optional HTTPS: https://dev.finance-tracker.localhost:8443/api/health/ready\n'
    printf '[dev] Ctrl+C stops Air/API and log followers; Docker infrastructure stays available.\n'
    while kill -0 "$api_pid" 2>/dev/null && [[ ! -e "$lock_dir/stop" ]]; do sleep 0.2; done
    if [[ ! -e "$lock_dir/stop" ]]; then
        wait "$api_pid" || result=$?
        [[ "$result" == 0 ]] || fail 'The Go development runner failed. See the dev-api.log output above.'
    fi
    # Run EXIT cleanup while this function's local child job IDs are still in scope.
    exit 0
}

stop_dev() {
    if [[ -d "$lock_dir" ]]; then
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
            clear_lock
        fi
    fi
    compose --profile dev stop postgres-dev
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
    cd -- "$api_root"
    if "$database"; then
        initialize
        load_settings
        assert_docker
        export TEST_DATABASE_URL="postgres://finance_dev:$DEV_DB_PASSWORD@127.0.0.1:5433/finance_dev?sslmode=disable"
    fi
    local unformatted suffix=''
    "$windows" && suffix=.exe
    unformatted=$(gofmt -l cmd internal)
    [[ -z "$unformatted" ]] || { printf '%s\n' "$unformatted"; fail 'Run gofmt on the listed files.'; }
    go vet ./...
    go test -count=1 ./...
    mkdir -p bin
    go build -trimpath -o "bin/api$suffix" ./cmd/api
}

action=${1:-help}
[[ $# == 0 ]] || shift
mode=both
database=false
while [[ $# -gt 0 ]]; do
    case "$1" in
        --mode)
            [[ "$action" == smoke && $# -ge 2 ]] || fail '--mode requires smoke and a value.'
            mode=$2; shift 2 ;;
        --database)
            [[ "$action" == check ]] || fail '--database is valid only with check.'
            database=true; shift ;;
        *) fail "Unknown option: $1. Run bash infra/backend.sh help." ;;
    esac
done
case "$mode" in dev|preview|both) ;; *) fail '--mode must be dev, preview or both.' ;; esac
case "$action" in
    help|-h|--help) usage; exit 0 ;;
    check) checks; exit 0 ;;
    init|infra|dev|preview|logs|smoke|cert-export|trust|stop-dev|stop-preview|down) ;;
    *) fail "Unknown command: $action. Run bash infra/backend.sh help." ;;
esac
initialize
load_settings
[[ "$action" != init ]] || { printf '[setup] Local configuration is ready.\n'; exit 0; }
assert_docker
case "$action" in
    infra) start_infrastructure ;;
    dev) start_dev ;;
    preview)
        assert_port 8443 caddy
        compose --profile preview up --build -d caddy postgres-preview api-preview
        printf '[preview] https://preview.finance-tracker.localhost:8443/api/health/ready\n' ;;
    logs) compose --profile dev --profile preview logs --follow --tail 50 ;;
    stop-dev) stop_dev ;;
    stop-preview) compose --profile preview stop api-preview postgres-preview ;;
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
        assert_port 8443 caddy
        compose up -d caddy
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
