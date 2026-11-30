#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
  printf '%s\n' 'Set TEST_DATABASE_URL to a dedicated local PostgreSQL test database.' >&2
  exit 1
fi

container_image=${CONTAINER_IMAGE_TAG:-lamarr:smoke}
container_name="lamarr-smoke-$$"
container_port=${CONTAINER_SMOKE_PORT:-3001}

cleanup() {
  local result=$?
  trap - EXIT
  if (( result != 0 )); then
    docker logs "$container_name" >&2 2>/dev/null || true
  fi
  docker rm -f "$container_name" >/dev/null 2>&1 || true
  exit "$result"
}
trap cleanup EXIT

# The runner's PostgreSQL service is reachable from the container over Linux host networking.
docker build --tag "$container_image" .
export DATABASE_URL="$TEST_DATABASE_URL"
export PASSWORD_RESET_DELIVERY_URL="${PASSWORD_RESET_DELIVERY_URL:-https://example.invalid/password-reset}"
docker run --rm --network host --env DATABASE_URL \
  "$container_image" node lib/server/migrate.js

docker run --detach --name "$container_name" --network host \
  --env DATABASE_URL \
  --env PASSWORD_RESET_DELIVERY_URL \
  --env "PORT=$container_port" \
  --env "APP_ORIGIN=http://localhost:$container_port" \
  --env OPENAI_API_KEY=health-smoke-placeholder-not-a-real-key \
  "$container_image" >/dev/null

curl --fail --silent --show-error \
  --retry 20 --retry-all-errors --retry-delay 1 \
  --connect-timeout 2 --max-time 5 \
  "http://127.0.0.1:$container_port/api/health"
curl --fail --silent --show-error --max-time 5 \
  --output /dev/null "http://127.0.0.1:$container_port/"
printf '\n%s\n' 'Container migration, health and frontend smoke passed; no AI generation was requested.'
