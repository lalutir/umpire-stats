#!/usr/bin/env bash
# Dated, consistent local snapshot of the SQLite database. Never prunes anything.
# Belt and braces next to Litestream and droplet backups.
# Cron example (daily 03:15):  15 3 * * * /opt/knhb-statistieken/deploy/backup.sh
set -euo pipefail

VOLUME="${VOLUME:-knhb-statistieken_appdata}"
DEST="${DEST:-/var/backups/knhb-statistieken}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"

mkdir -p "$DEST"
# VACUUM INTO produces a consistent copy even while the app is writing.
docker run --rm -v "$VOLUME":/data:ro -v "$DEST":/out alpine:3 sh -c \
  "apk add --no-cache sqlite >/dev/null && sqlite3 /data/app.db \"VACUUM INTO '/out/app-$STAMP.db'\" && gzip /out/app-$STAMP.db"

echo "Wrote $DEST/app-$STAMP.db.gz"
