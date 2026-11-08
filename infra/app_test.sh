#!/usr/bin/env bash
set -euo pipefail

infra_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
repo_root=$(cd -- "$infra_dir/.." && pwd -P)
mkdir -p -- "$repo_root/.audit/dev-startup"
fixture=$(mktemp -d "$repo_root/.audit/dev-startup/app-test.XXXXXX")
mkdir -p -- "$fixture/infra/.state" "$fixture/apps/backend" "$fixture/apps/frontend"
awk '/^action=/{exit} {print}' "$infra_dir/app.sh" > "$fixture/infra/app-functions.sh"

fail() {
    printf 'app_test: %s\n' "$*" >&2
    exit 1
}

cleanup() {
    local child native_pid
    [[ -s "$fixture/child-pid" ]] || return 0
    read -r child < "$fixture/child-pid"
    kill -0 "$child" 2>/dev/null || return 0
    case "$(uname -s)" in
        MINGW*|MSYS*)
            native_pid=$(ps -p "$child" | awk 'NR == 2 {print $4}')
            [[ "$native_pid" =~ ^[1-9][0-9]*$ ]] || return 0
            MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' taskkill.exe /PID "$native_pid" /T /F >/dev/null 2>&1 || true
            ;;
        *) kill -TERM -- "-$child" 2>/dev/null || true ;;
    esac
}
trap cleanup EXIT

cat > "$fixture/air" <<'AIR'
#!/usr/bin/env bash
while :; do sleep 1; done
AIR
chmod +x "$fixture/air"

cat > "$fixture/run.sh" <<'RUN'
#!/usr/bin/env bash
set -euo pipefail
fixture=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source "$fixture/infra/app-functions.sh"
scenario=$1
require() { :; }
assert_port() { :; }
start_infrastructure() { :; }
go_tool_path() { printf '%s\n' "$fixture/air"; }
corepack() {
    if [[ "$scenario" == install-failure ]]; then
        printf 'fixture: dependency install failed\n' >&2
        return 17
    fi
}
eval "$(declare -f record_child | sed '1s/record_child/record_owned_child/')"
record_child() {
    printf '%s\n' "$2" > "$fixture/child-pid"
    case "$scenario" in
        child-record-failure) return 29 ;;
        recorded-child-failure) record_owned_child "$@"; return 31 ;;
        signal) kill -TERM "$$" ;;
    esac
}
DEV_AUTH_RATE_LIMIT_HMAC_SECRET=fixture
DEV_DB_PASSWORD=fixture
start_dev
RUN

for scenario in install-failure child-record-failure recorded-child-failure signal; do
    set +e
    bash "$fixture/run.sh" "$scenario" > "$fixture/$scenario.log" 2>&1
    status=$?
    set -e
    case "$scenario" in
        install-failure)
            [[ "$status" -eq 17 ]] || fail "install failure returned $status instead of 17; see $fixture/$scenario.log"
            grep -Fq 'fixture: dependency install failed' "$fixture/$scenario.log" || fail 'original dependency error was lost'
            ;;
        *)
            case "$scenario" in
                child-record-failure) expected=29 ;;
                recorded-child-failure) expected=31 ;;
                signal) expected=143 ;;
            esac
            [[ "$status" -eq "$expected" ]] || fail "$scenario returned $status instead of $expected; see $fixture/$scenario.log"
            [[ -s "$fixture/child-pid" ]] || fail 'child failure did not reach a spawned process'
            read -r child < "$fixture/child-pid"
            if kill -0 "$child" 2>/dev/null; then
                fail "development child $child survived cleanup"
            fi
            ;;
    esac
    [[ ! -e "$fixture/infra/.state/dev-runner.lock" ]] || fail "$scenario left a development lock; see $fixture/$scenario.log"
    if grep -Fq 'unbound variable' "$fixture/$scenario.log"; then
        fail "$scenario lost cleanup state; see $fixture/$scenario.log"
    fi
    printf 'app_test: %s preserved status %s and cleaned owned state.\n' "$scenario" "$status"
done
