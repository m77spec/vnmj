#!/usr/bin/env bash
set -Eeuo pipefail

if ! IFS= read -r ghcr_token; then
  ghcr_token=
fi
if [[ -z "${IMAGE_BACKEND:-}" || -z "${IMAGE_LEARNER:-}" || -z "${IMAGE_ADMIN:-}" || -z "${GHCR_USERNAME:-}" || -z "${RUN_ID:-}" ]]; then
  echo "Deployment credentials or image references are missing." >&2
  exit 2
fi

release_dir=/home/laxalab/vps-release-20261221-1503
project=vps-release-20261221-1503
compose_file="$release_dir/docker-compose.staging.yml"
live_backend="${project}-backend-1"
if [[ ! -f "$compose_file" ]]; then
  echo "Production Compose file was not found at the expected release path." >&2
  exit 1
fi
if ! docker inspect "$live_backend" >/dev/null 2>&1; then
  echo "The active public backend container was not found; refusing deployment." >&2
  exit 1
fi

docker_config="$(mktemp -d)"
cleanup() {
  docker --config "$docker_config" logout ghcr.io >/dev/null 2>&1 || true
  rm -rf -- "$docker_config"
  rm -f -- "/tmp/laxalab-deploy-${RUN_ID}.sh"
}
trap cleanup EXIT

if [[ -n "$ghcr_token" ]]; then
  printf '%s' "$ghcr_token" | docker --config "$docker_config" login ghcr.io \
    --username "$GHCR_USERNAME" --password-stdin >/dev/null
fi
docker --config "$docker_config" pull "$IMAGE_BACKEND"
docker --config "$docker_config" pull "$IMAGE_LEARNER"
docker --config "$docker_config" pull "$IMAGE_ADMIN"

export DB_USER
export DB_PASS
export DB_NAME
DB_USER="$(docker exec "$live_backend" printenv DB_USER)"
DB_PASS="$(docker exec "$live_backend" printenv DB_PASS)"
DB_NAME="$(docker exec "$live_backend" printenv DB_NAME)"
if [[ -z "$DB_USER" || -z "$DB_PASS" || -z "$DB_NAME" ]]; then
  echo "Could not read the active database settings from the running backend." >&2
  exit 1
fi

cd "$release_dir"

services=(backend backend-admin frontend-learner frontend-admin)
declare -A release_images=(
  [backend]="$IMAGE_BACKEND"
  [backend-admin]="$IMAGE_BACKEND"
  [frontend-learner]="$IMAGE_LEARNER"
  [frontend-admin]="$IMAGE_ADMIN"
)

for service in "${services[@]}"; do
  local_image="${project}-${service}:latest"
  rollback_image="${project}-${service}:rollback"
  if ! docker image inspect "$local_image" >/dev/null 2>&1; then
    echo "Current image for $service is missing; refusing deployment without a rollback image." >&2
    exit 1
  fi
  docker tag "$local_image" "$rollback_image"
done

rollback() {
  for service in "${services[@]}"; do
    docker tag "${project}-${service}:rollback" "${project}-${service}:latest"
  done
  docker compose -f "$compose_file" -p "$project" up -d --no-deps --force-recreate "${services[@]}"
}

for service in "${services[@]}"; do
  docker tag "${release_images[$service]}" "${project}-${service}:latest"
done

deploy_service() {
  local service="$1"
  local container="${project}-${service}-1"

  if ! docker compose -f "$compose_file" -p "$project" up -d --no-deps --force-recreate "$service"; then
    return 1
  fi

  for attempt in $(seq 1 36); do
    if [[ "$service" == backend || "$service" == backend-admin ]]; then
      if docker exec "$container" wget -qO- --timeout=4 http://127.0.0.1:3000/health >/dev/null 2>&1; then
        echo "$service health check passed."
        return 0
      fi
    elif docker exec "$container" sh -c 'wget -qO- --timeout=4 "http://$(hostname):3000/" >/dev/null 2>&1'; then
      echo "$service health check passed."
      return 0
    fi
    sleep 5
  done

  echo "$service health check failed." >&2
  return 1
}

for service in "${services[@]}"; do
  if ! deploy_service "$service"; then
    echo "Deployment failed; restoring all four VPS application services to their previous images." >&2
    rollback || true
    exit 1
  fi
done

docker image rm "$IMAGE_BACKEND" "$IMAGE_LEARNER" "$IMAGE_ADMIN" >/dev/null 2>&1 || true
