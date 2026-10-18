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
for key in DEV_DB_ADMIN_PASSWORD DEV_DB_PASSWORD DEV_DB_MIGRATOR_PASSWORD DEV_AUTH_RATE_LIMIT_HMAC_SECRET PREVIEW_DB_ADMIN_PASSWORD PREVIEW_DB_PASSWORD PREVIEW_DB_MIGRATOR_PASSWORD PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET; do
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
preview_config=$(AUTH_SIGNUP_ENABLED=false AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=7 \
  AUTH_SIGNUP_RATE_LIMIT_WINDOW=30m AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS=30 \
  AUTH_LOGIN_IP_RATE_LIMIT_WINDOW=20m AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS=7 \
  AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW=25m AUTH_LOGIN_DELAY_BASE=100ms \
  AUTH_LOGIN_DELAY_MAX=1500ms "${compose[@]}" config)
grep -Eq 'AUTH_SIGNUP_ENABLED: "?false"?' <<< "$preview_config"
grep -Eq 'AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS: "?7"?' <<< "$preview_config"
grep -Eq 'AUTH_SIGNUP_RATE_LIMIT_WINDOW: "?30m"?' <<< "$preview_config"
grep -Eq 'AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS: "?30"?' <<< "$preview_config"
grep -Eq 'AUTH_LOGIN_IP_RATE_LIMIT_WINDOW: "?20m"?' <<< "$preview_config"
grep -Eq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS: "?7"?' <<< "$preview_config"
grep -Eq 'AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW: "?25m"?' <<< "$preview_config"
grep -Eq 'AUTH_LOGIN_DELAY_BASE: "?100ms"?' <<< "$preview_config"
grep -Eq 'AUTH_LOGIN_DELAY_MAX: "?1500ms"?' <<< "$preview_config"
unset preview_config
"${compose[@]}" up -d --wait caddy postgres-dev
"${compose[@]}" run --rm --no-deps db-provision-dev
export TEST_DATABASE_URL="postgres://finance_dev:${DEV_DB_PASSWORD}@127.0.0.1:5433/finance_dev?sslmode=disable"
export TEST_MIGRATION_DATABASE_URL="postgres://finance_dev_migrator:${DEV_DB_MIGRATOR_PASSWORD}@127.0.0.1:5433/finance_dev?sslmode=disable"
export TEST_DATABASE_RUNTIME_ROLE=finance_dev
(
  cd apps/backend
  MIGRATION_DATABASE_URL="$TEST_MIGRATION_DATABASE_URL" DATABASE_RUNTIME_ROLE="$TEST_DATABASE_RUNTIME_ROLE" \
    go run ./cmd/migrate up
)
(
  cd apps/backend
  CGO_ENABLED=1 go test -race -count=1 ./...
  go build -o ../../infra/.state/smoke ./cmd/smoke
)
unset TEST_DATABASE_URL TEST_MIGRATION_DATABASE_URL TEST_DATABASE_RUNTIME_ROLE

build_args=()
if [[ "${FINANCE_CI_RESOURCE_MODE:-}" == desktop ]]; then
  build_args+=(--build-arg FINANCE_CI_RESOURCE_MODE=desktop)
fi
"${compose[@]}" build "${build_args[@]}" api-preview migrate-preview web-preview
# Start the production applications before their database exists. The status page
# must still render while readiness reports that PostgreSQL is unavailable.
"${compose[@]}" up -d --no-deps api-preview web-preview
for ((attempt=0; attempt<20; attempt++)); do
  if "${compose[@]}" cp caddy:/data/caddy/pki/authorities/local/root.crt infra/.state/ci-root.crt; then
    break
  fi
  sleep 1
done
test -s infra/.state/ci-root.crt
smoke=(infra/.state/smoke -ca infra/.state/ci-root.crt -mode preview)
"${smoke[@]}" -ready-code 503
(cd apps/frontend && EXPECTED_DATABASE_STATUS=unavailable SIGNUP_E2E_MODE=skip pnpm test:e2e)
"${compose[@]}" up -d --wait postgres-preview
"${compose[@]}" run --rm --no-deps db-provision-preview
"${compose[@]}" run --rm --no-deps migrate-preview
"${smoke[@]}"
(cd apps/frontend && EXPECTED_DATABASE_STATUS=available SIGNUP_E2E_MODE=enabled \
  FT12_E2E_DATABASE_FIXTURES=1 FT14_E2E_DATABASE_FIXTURES=1 \
  FT14_E2E_COMPOSE_PROJECT="$COMPOSE_PROJECT_NAME" pnpm test:e2e)

dev_id=$("${compose[@]}" exec -T postgres-dev psql -U postgres -d finance_dev -Atc 'SELECT system_identifier FROM pg_control_system()')
preview_id=$("${compose[@]}" exec -T postgres-preview psql -U postgres -d finance_preview -Atc 'SELECT system_identifier FROM pg_control_system()')
test "$dev_id" != "$preview_id"
"${compose[@]}" stop postgres-preview
"${smoke[@]}" -ready-code 503
(cd apps/frontend && EXPECTED_DATABASE_STATUS=unavailable SIGNUP_E2E_MODE=skip pnpm test:e2e)
"${compose[@]}" start postgres-preview
"${compose[@]}" run --rm --no-deps db-provision-preview
"${compose[@]}" run --rm --no-deps migrate-preview
"${smoke[@]}"
(cd apps/frontend && EXPECTED_DATABASE_STATUS=available SIGNUP_E2E_MODE=skip pnpm test:e2e)
after_restart=$("${compose[@]}" exec -T postgres-preview psql -U postgres -d finance_preview -Atc 'SELECT system_identifier FROM pg_control_system()')
test "$preview_id" = "$after_restart"

api_id=$("${compose[@]}" ps -q api-preview)
web_id=$("${compose[@]}" ps -q web-preview)
caddy_id=$("${compose[@]}" ps -q caddy)
test "$(docker inspect --format '{{.Config.User}}' "$api_id")" = '65532:65532'
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$api_id")" = 'true'
web_user=$(docker inspect --format '{{.Config.User}}' "$web_id")
test -n "$web_user"
test "$web_user" != root
test "$web_user" != 0
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$web_id")" = 'true'
docker exec -d "$caddy_id" sh -c \
  'sleep 40 | nc -w 40 web-preview 3000 >/dev/null & echo $! > /tmp/ci-shutdown-nc.pid; wait'
probe_ready=false
for ((attempt=0; attempt<20; attempt++)); do
  if docker exec "$caddy_id" sh -c '
    pid=$(cat /tmp/ci-shutdown-nc.pid 2>/dev/null) || exit 1
    netstat -ntp 2>/dev/null | awk -v owner="$pid/nc" '\''
      $5 ~ /:3000$/ && $6 == "ESTABLISHED" && $7 == owner { found = 1 }
      END { exit !found }
    '\'''; then
    probe_ready=true
    break
  fi
  sleep 0.25
done
if [[ "$probe_ready" != true ]]; then
  echo 'Shutdown regression fixture failed: Caddy-owned unused Web TCP connection was not established.' >&2
  exit 1
fi
echo 'Shutdown regression fixture: Caddy-owned unused Web TCP connection established.'
# Close gateway-owned upstream sockets before asking the Web server to drain.
"${compose[@]}" stop caddy
"${compose[@]}" stop web-preview api-preview
echo 'Expected shutdown exits: caddy=0 api-preview=0 web-preview=0|143'
docker inspect --format 'Shutdown {{index .Config.Labels "com.docker.compose.service"}} state={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}}' \
  "$caddy_id" "$web_id" "$api_id"
test "$(docker inspect --format '{{.State.ExitCode}}' "$caddy_id")" = '0'
test "$(docker inspect --format '{{.State.ExitCode}}' "$api_id")" = '0'
web_exit=$(docker inspect --format '{{.State.ExitCode}}' "$web_id")
test "$web_exit" = '0' || test "$web_exit" = '143'
"${compose[@]}" up -d --no-deps caddy api-preview web-preview
"${smoke[@]}"
echo 'Full-stack HTTPS, browser status, PostgreSQL recovery, isolation, persistence and graceful shutdown passed.'
