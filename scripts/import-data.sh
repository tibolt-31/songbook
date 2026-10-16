#!/bin/sh
# Copy an existing data folder (songs.db + songs/) into the Docker volume.
#   usage: scripts/import-data.sh [path/to/data]     (default: backend/data, the local-dev folder)
set -e
SRC="${1:-backend/data}"
[ -f "$SRC/songs.db" ] || { echo "No songs.db in $SRC"; exit 1; }
docker compose up -d backend   # local stack (on Dokploy, use its Volume Backups / restore instead)
docker compose cp "$SRC/songs.db" backend:/data/songs.db
docker compose cp "$SRC/songs" backend:/data/
docker compose exec -u root backend chown -R app:app /data
docker compose restart backend
echo "Imported $SRC into the scorecap-data volume."
