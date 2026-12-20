#!/usr/bin/env bash
set -euo pipefail

usage() {
  printf 'Usage: %s <backup.dump>\n' "$0"
}

wait_for_postgres() {
  docker exec "$1" sh -ec '
    for attempt in $(seq 1 60); do
      pg_isready -h 127.0.0.1 -U postgres -d "$POSTGRES_DB" -q && exit 0
      sleep 1
    done
    exit 1
  '
}

restore_dump() {
  # Dumping only the service schemas excludes database-wide extensions.
  docker exec "$1" psql --username=postgres --dbname="$database" -v ON_ERROR_STOP=1 \
    -c 'CREATE SCHEMA IF NOT EXISTS extensions' \
    -c 'CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions' \
    -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions'
  docker exec -i "$1" pg_restore --username=postgres --dbname="$database" \
    --no-owner --no-privileges --single-transaction < "$2"
}

remove_failed_container() {
  if [[ -n "$container_id" ]]; then
    docker rm -f "$container_id" >/dev/null
  fi
}

if [[ $# -eq 1 && $1 == --help ]]; then
  usage
  exit 0
fi
if [[ $# -ne 1 ]]; then
  usage >&2
  exit 2
fi
if [[ ! -f "$1" || ! -r "$1" || ! -s "$1" ]]; then
  printf 'Cannot read a non-empty dump file at %s.\n' "$1" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  printf 'Docker is unavailable. Start Docker and check that your user can run it.\n' >&2
  exit 1
fi

database=cinema_restore
container_name="cinema-restore-$(date +%s)-$$"
container_id=
trap remove_failed_container EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf 'Starting Postgres 17 in %s...\n' "$container_name"
container_id=$(docker run -d --rm --name "$container_name" --network none \
  --env POSTGRES_PASSWORD=local-restore --env POSTGRES_DB="$database" postgres:17)
if ! wait_for_postgres "$container_id"; then
  printf 'Postgres did not start in %s. Container logs:\n' "$container_name" >&2
  docker logs "$container_id" >&2
  exit 1
fi

printf 'Restoring %s...\n' "$1"
restore_dump "$container_id" "$1"
trap - EXIT INT TERM

printf 'Backup restored to %s.\n' "$database"
printf 'Open psql: docker exec -it %s psql -U postgres -d %s\n' "$container_name" "$database"
printf 'Stop and remove: docker stop %s\n' "$container_name"
