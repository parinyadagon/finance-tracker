#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/bin"

cat > "$tmp/bin/docker" <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$FAKE_LOG"
case "$1 $2" in
    'info --format') printf '%s\n' "$FAKE_ENGINE_LABELS" ;;
    'ps -aq') printf 'ci-container\nbootstrap-postgres\nbootstrap-caddy\nuser-container\n' ;;
    'inspect --format')
        if [[ "$3" == *com.docker.compose.project* ]]; then
            case "$4" in ci-container) printf 'finance-tracker-ci-123-2\n' ;; *) printf 'finance-tracker-backend\n' ;; esac
        else
            case "$4" in
                bootstrap-postgres) printf '/finance-tracker-bootstrap-test-123-2-postgres\n' ;;
                bootstrap-caddy) printf '/finance-tracker-bootstrap-test-123-2-caddy\n' ;;
                *) printf '/user-container\n' ;;
            esac
        fi ;;
    'volume ls') printf 'ci-volume\nuser-volume\n' ;;
    'volume inspect')
        case "${*: -1}" in ci-volume) printf 'finance-tracker-ci-123-2\n' ;; *) printf 'finance-tracker-backend\n' ;; esac ;;
    'network ls') printf 'ci-network\nbootstrap-edge\nbootstrap-data\nuser-network\n' ;;
    'network inspect')
        case "$4" in
            *com.docker.compose.project*)
                case "$5" in ci-network) printf 'finance-tracker-ci-123-2\n' ;; *) printf '\n' ;; esac ;;
            *com.parinx.finance-tracker.owner*)
                case "$5" in bootstrap-*) printf 'production\n' ;; *) printf 'user\n' ;; esac ;;
            *)
                case "$5" in bootstrap-edge) printf 'finance-tracker-edge\n' ;; bootstrap-data) printf 'finance-tracker-data\n' ;; *) printf 'user-network\n' ;; esac ;;
        esac ;;
    'rm -fv'|'volume rm'|'network rm')
        if [[ "${FAKE_DELETE_FAILURE:-0}" == 1 ]]; then exit 9; fi ;;
    *) printf 'unexpected fake Docker command: %s\n' "$*" >&2; exit 1 ;;
esac
DOCKER
cat > "$tmp/bin/jq" <<'JQ'
#!/usr/bin/env bash
set -euo pipefail
IFS= read -r labels
[[ "$labels" == '["finance-tracker-ci-dind-v1=true"]' ]]
JQ
chmod +x "$tmp/bin/docker" "$tmp/bin/jq"
export PATH="$tmp/bin:$PATH" FAKE_LOG="$tmp/docker.log"
export DOCKER_HOST=unix:///run/finance-tracker-docker/docker.sock
export FAKE_ENGINE_LABELS='["finance-tracker-ci-dind-v1=true"]'

bash "$script_dir/runner-cleanup.sh" > "$tmp/output"
for expected in 'rm -fv ci-container' 'rm -fv bootstrap-postgres' 'rm -fv bootstrap-caddy' 'volume rm ci-volume' 'network rm ci-network' 'network rm bootstrap-edge' 'network rm bootstrap-data'; do
    grep -Fxq "$expected" "$FAKE_LOG"
done
if grep -Eq '^(rm -fv|volume rm|network rm) user-' "$FAKE_LOG"; then
    printf 'cleanup deleted a user resource\n' >&2; exit 1
fi

: > "$FAKE_LOG"
export FAKE_ENGINE_LABELS='["desktop-engine"]'
if bash "$script_dir/runner-cleanup.sh" > "$tmp/output" 2>&1; then
    printf 'cleanup accepted an unowned engine\n' >&2; exit 1
fi
[[ $(wc -l < "$FAKE_LOG") -eq 1 ]]

: > "$FAKE_LOG"
export DOCKER_HOST=unix:///var/run/docker.sock
if bash "$script_dir/runner-cleanup.sh" > "$tmp/output" 2>&1; then
    printf 'cleanup accepted the Desktop socket\n' >&2; exit 1
fi
[[ ! -s "$FAKE_LOG" ]]

export DOCKER_HOST=unix:///run/finance-tracker-docker/docker.sock
export FAKE_ENGINE_LABELS='["finance-tracker-ci-dind-v1=true"]' FAKE_DELETE_FAILURE=1
if bash "$script_dir/runner-cleanup.sh" > "$tmp/output" 2>&1; then
    printf 'cleanup hid a deletion failure\n' >&2; exit 1
fi
printf 'cleanup ownership, exact fixtures, endpoint refusal and failure propagation passed\n'
