#!/usr/bin/env bash
set -euo pipefail

# This fixture owns a uniquely named, disposable CI Compose project.
# Refuse the local project name before any lifecycle command or volume cleanup.
if [[ ! "${COMPOSE_PROJECT_NAME:-}" =~ ^finance-tracker-ci-[0-9]+-[0-9]+$ ]]; then
  echo "COMPOSE_PROJECT_NAME must be finance-tracker-ci-<run-id>-<attempt>" >&2
  exit 1
fi
cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
mkdir -p infra/.state
fixture=infra/.state/ci.env
for key in DEV_DB_ADMIN_PASSWORD DEV_DB_PASSWORD PREVIEW_DB_ADMIN_PASSWORD PREVIEW_DB_PASSWORD; do
  printf '%s=%s\n' "$key" "$(openssl rand -hex 32)"
done > "$fixture"
set -a
# shellcheck source=/dev/null
source "$fixture"
set +a
compose=(docker compose --env-file "$fixture" -f infra/compose.yaml --profile dev --profile preview)

cleanup() {
  result=$?
  trap - EXIT
  if [[ $result -ne 0 ]]; then
    "${compose[@]}" logs --tail 60 || true
  fi
  "${compose[@]}" down --volumes --remove-orphans || true
  exit "$result"
}
trap cleanup EXIT

"${compose[@]}" config --quiet
"${compose[@]}" up -d --wait caddy postgres-dev
export TEST_DATABASE_URL="postgres://finance_dev:${DEV_DB_PASSWORD}@127.0.0.1:5433/finance_dev?sslmode=disable"
(
  cd apps/backend
  go test -race -count=1 ./...
  go build -o ../../infra/.state/smoke ./cmd/smoke
)
unset TEST_DATABASE_URL

"${compose[@]}" build api-preview
# Start the actual production binary before its database exists.
"${compose[@]}" up -d --no-deps api-preview
for ((attempt=0; attempt<20; attempt++)); do
  if "${compose[@]}" cp caddy:/data/caddy/pki/authorities/local/root.crt infra/.state/ci-root.crt; then
    break
  fi
  sleep 1
done
smoke=(infra/.state/smoke -ca infra/.state/ci-root.crt -mode preview)
"${smoke[@]}" -ready-code 503
"${compose[@]}" up -d --wait postgres-preview
"${smoke[@]}"

dev_id=$("${compose[@]}" exec -T postgres-dev psql -U postgres -d finance_dev -Atc 'SELECT system_identifier FROM pg_control_system()')
preview_id=$("${compose[@]}" exec -T postgres-preview psql -U postgres -d finance_preview -Atc 'SELECT system_identifier FROM pg_control_system()')
test "$dev_id" != "$preview_id"
"${compose[@]}" stop postgres-preview
"${smoke[@]}" -ready-code 503
"${compose[@]}" start postgres-preview
"${smoke[@]}"
after_restart=$("${compose[@]}" exec -T postgres-preview psql -U postgres -d finance_preview -Atc 'SELECT system_identifier FROM pg_control_system()')
test "$preview_id" = "$after_restart"

api_id=$("${compose[@]}" ps -q api-preview)
test "$(docker inspect --format '{{.Config.User}}' "$api_id")" = '65532:65532'
"${compose[@]}" stop api-preview
test "$(docker inspect --format '{{.State.ExitCode}}' "$api_id")" = '0'
"${compose[@]}" start api-preview
"${smoke[@]}"
echo 'PostgreSQL integration, race detector, isolation, persistence, HTTPS and graceful shutdown passed.'
