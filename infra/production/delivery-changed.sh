#!/usr/bin/env bash
set -euo pipefail

while IFS= read -r path; do
    case "$path" in
        .github/workflows/ci.yml|infra/production/*|apps/backend/*|apps/frontend/*)
            case "$path" in
                *.md) ;;
                *) printf 'true\n'; exit 0 ;;
            esac
            ;;
    esac
done

printf 'false\n'
