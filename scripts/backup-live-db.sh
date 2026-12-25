#!/usr/bin/env bash
# Saves a full copy of the live database to ~/Downloads/fieldtrack-backups. It only reads; nothing on the server changes.
# Usage: bash scripts/backup-live-db.sh [settings file, default .env.godaddy]
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE="${1:-.env.godaddy}"
get() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
HOST=$(get DB_HOST); PORT=$(get DB_PORT); USER_=$(get DB_USER); PASS=$(get DB_PASSWORD); NAME=$(get DB_NAME)
[ -n "$HOST" ] && [ -n "$USER_" ] && [ -n "$NAME" ] || { echo "DB_HOST, DB_USER or DB_NAME is missing in $ENV_FILE"; exit 1; }

umask 077
DIR="$HOME/Downloads/fieldtrack-backups"; mkdir -p "$DIR"
OUT="$DIR/$NAME-$(date +%Y%m%d-%H%M%S).sql"
CNF=$(mktemp); trap 'rm -f "$CNF"' EXIT
# The password goes in a private temporary file, so it never shows on screen or in the process list.
printf '[client]\nhost="%s"\nport=%s\nuser="%s"\npassword="%s"\n' "$HOST" "${PORT:-3306}" "$USER_" "${PASS//\\/\\\\}" > "$CNF"
SSL=(); [ "$(get DB_SSL)" = "true" ] && SSL=(--ssl-mode=REQUIRED)

if ! mysqldump --defaults-extra-file="$CNF" ${SSL[@]+"${SSL[@]}"} --get-server-public-key --single-transaction --quick --routines --triggers \
  --no-tablespaces --set-gtid-purged=OFF --hex-blob --default-character-set=utf8mb4 "$NAME" > "$OUT"; then
  rm -f "$OUT"; echo "BACKUP FAILED. Do not update the live site until this works."; exit 1
fi
tail -1 "$OUT" | grep -q "Dump completed" || { echo "BACKUP INCOMPLETE: $OUT. Do not update the live site."; exit 1; }
TABLES=$(grep -c '^CREATE TABLE' "$OUT")
gzip "$OUT"; gzip -t "$OUT.gz"
echo "Backup saved: $OUT.gz ($(du -h "$OUT.gz" | cut -f1), $TABLES tables)"
