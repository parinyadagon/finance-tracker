#!/usr/bin/env bash
set -euo pipefail

[[ "${DOCKER_HOST:-}" == unix:///run/finance-tracker-docker/docker.sock ]] || {
    printf 'cleanup refused: unexpected Docker endpoint\n' >&2
    exit 1
}
engine_labels=$(docker info --format '{{json .Labels}}')
jq -e 'index("finance-tracker-ci-dind-v1=true") != null' <<< "$engine_labels" >/dev/null || {
    printf 'cleanup refused: DinD ownership marker is missing\n' >&2
    exit 1
}

containers=$(docker ps -aq)
for id in $containers; do
    project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$id")
    name=$(docker inspect --format '{{.Name}}' "$id")
    if [[ "$project" =~ ^finance-tracker-ci-[0-9]+-[0-9]+$ ]] ||
       [[ "$name" =~ ^/finance-tracker-bootstrap-test-[0-9]+-[0-9]+-(postgres|caddy)$ ]]; then
        docker rm -fv "$id" >/dev/null
    fi
done

volumes=$(docker volume ls -q)
for name in $volumes; do
    project=$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$name")
    if [[ "$project" =~ ^finance-tracker-ci-[0-9]+-[0-9]+$ ]]; then
        docker volume rm "$name" >/dev/null
    fi
done

networks=$(docker network ls -q)
for id in $networks; do
    project=$(docker network inspect --format '{{index .Labels "com.docker.compose.project"}}' "$id")
    name=$(docker network inspect --format '{{.Name}}' "$id")
    owner=$(docker network inspect --format '{{index .Labels "com.parinx.finance-tracker.owner"}}' "$id")
    if [[ "$project" =~ ^finance-tracker-ci-[0-9]+-[0-9]+$ ]] ||
       [[ "$owner" == production && ( "$name" == finance-tracker-edge || "$name" == finance-tracker-data ) ]]; then
        docker network rm "$id" >/dev/null
    fi
done
printf 'owned CI Docker fixtures cleaned\n'
