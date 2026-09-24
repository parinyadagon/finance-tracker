#!/usr/bin/env bash
set -euo pipefail

command=${SSH_ORIGINAL_COMMAND:-}
pattern='^deploy-v2 ([0-9a-f]{40}) (ghcr\.io/parinyadagon/finance-tracker-api@sha256:[0-9a-f]{64}) (ghcr\.io/parinyadagon/finance-tracker-web@sha256:[0-9a-f]{64}) (maintenance|live)$'
if [[ ! "$command" =~ $pattern ]]; then
    printf 'deploy: SSH command is not allowed\n' >&2
    exit 2
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
exec "$script_dir/deploy.sh" "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"
