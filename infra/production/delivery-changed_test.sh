#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
detector="$script_dir/delivery-changed.sh"

fail() {
    printf 'delivery-changed_test: %s\n' "$1" >&2
    exit 1
}

[[ $(printf 'docs/product/prd-thai.md\ninfra/README.md\napps/backend/README.md\n' | "$detector") == false ]] ||
    fail 'documentation-only changes requested a production delivery'
[[ $(printf 'apps/backend/internal/platform/health/health.go\n' | "$detector") == true ]] ||
    fail 'Backend source change did not request delivery'
[[ $(printf 'apps/frontend/lib/api/health.ts\n' | "$detector") == true ]] ||
    fail 'Frontend source change did not request delivery'
[[ $(printf 'infra/production/deploy.sh\n' | "$detector") == true ]] ||
    fail 'production configuration change did not request delivery'
[[ $(printf '.github/workflows/ci.yml\n' | "$detector") == true ]] ||
    fail 'delivery workflow change did not request delivery'

printf 'production delivery path detection passed.\n'
