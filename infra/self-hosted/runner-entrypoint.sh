#!/usr/bin/env bash
set -euo pipefail
cd /opt/actions-runner

if [[ "${1:-}" == configure ]]; then
    shift
    IFS= read -r token
    [[ -n "$token" ]] || { printf 'registration token is empty\n' >&2; exit 1; }
    export ACTIONS_RUNNER_INPUT_TOKEN="$token"
    unset token
    trap 'unset ACTIONS_RUNNER_INPUT_TOKEN' EXIT
    ./config.sh --unattended --disableupdate --work _work "$@"
    exit 0
fi

[[ -f .runner ]] || { printf 'Run Setup to register the Linux runner\n' >&2; exit 1; }
[[ -w /ms-playwright ]] || { printf 'Playwright browser cache must be writable by ci\n' >&2; exit 1; }
exec ./bin/Runner.Listener run
