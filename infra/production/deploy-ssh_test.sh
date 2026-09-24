#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
entrypoint="$script_dir/deploy-ssh.sh"

fail() {
    printf 'deploy-ssh_test: %s\n' "$1" >&2
    exit 1
}

tmp=$(mktemp -d)
cleanup() {
    rm -rf -- "$tmp"
}
trap cleanup EXIT

cp -- "$entrypoint" "$tmp/deploy-ssh.sh"
cat > "$tmp/deploy.sh" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$@" > "${DEPLOY_SSH_CAPTURE:?}"
SH
chmod +x "$tmp/deploy.sh" "$tmp/deploy-ssh.sh"

sha=1111111111111111111111111111111111111111
api=ghcr.io/parinyadagon/finance-tracker-api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
web=ghcr.io/parinyadagon/finance-tracker-web@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
capture="$tmp/capture"

DEPLOY_SSH_CAPTURE="$capture" SSH_ORIGINAL_COMMAND="deploy-v2 $sha $api $web maintenance" \
    "$tmp/deploy-ssh.sh"
mapfile -t args < "$capture"
[[ ${#args[@]} -eq 4 && "${args[0]}" == "$sha" && "${args[1]}" == "$api" && "${args[2]}" == "$web" && "${args[3]}" == maintenance ]] ||
    fail 'allowed command was not passed to deploy.sh exactly'

DEPLOY_SSH_CAPTURE="$capture" SSH_ORIGINAL_COMMAND="deploy-v2 $sha $api $web live" \
    "$tmp/deploy-ssh.sh"
mapfile -t args < "$capture"
[[ ${#args[@]} -eq 4 && "${args[3]}" == live ]] || fail 'live mode was not passed to deploy.sh'

invalid_commands=(
    "deploy $sha $api $web maintenance"
    "deploy-v1 $sha $api $web maintenance"
    "deploy-v2 $sha $api $web"
    "deploy-v2 $sha $api $web preview"
    "deploy-v2 $sha $api; id $web live"
    "status"
    ""
)
for command in "${invalid_commands[@]}"; do
    rm -f -- "$capture"
    set +e
    output=$(DEPLOY_SSH_CAPTURE="$capture" SSH_ORIGINAL_COMMAND="$command" \
        "$tmp/deploy-ssh.sh" 2>&1)
    status=$?
    set -e
    [[ $status -eq 2 ]] || fail "invalid command returned $status instead of 2"
    [[ "$output" == 'deploy: SSH command is not allowed' ]] || fail 'invalid command returned an unexpected message'
    [[ ! -e "$capture" ]] || fail 'invalid command invoked deploy.sh'
done

printf 'restricted SSH deploy command validation passed.\n'
