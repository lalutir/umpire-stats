#!/usr/bin/env bash
# Run on the droplet from anywhere: updates the app to the latest main.
set -euo pipefail

cd "$(dirname "$0")/.."
git fetch origin main
git merge --ff-only origin/main

# Snapshot first, so a bad migration can always be rolled back.
./deploy/backup.sh

docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml ps
