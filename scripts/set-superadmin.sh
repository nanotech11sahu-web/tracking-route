#!/usr/bin/env bash
# Creates your super admin password on your own computer, saves it in the live settings file and shows it once.
# Usage: bash scripts/set-superadmin.sh [settings file, default .env.godaddy]
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE="${1:-.env.godaddy}"
EMAIL="pmcyellowpages@gmail.com"
if grep -q '^PLATFORM_ADMIN_PASSWORD=.' "$ENV_FILE"; then
  echo "A super admin password is already in $ENV_FILE:"; grep '^PLATFORM_ADMIN_' "$ENV_FILE"; exit 0
fi
PASS="Pm-$(openssl rand -hex 9)-7"
grep -v '^PLATFORM_ADMIN_' "$ENV_FILE" > "$ENV_FILE.tmp" || true
printf '\nPLATFORM_ADMIN_EMAIL=%s\nPLATFORM_ADMIN_PASSWORD=%s\n' "$EMAIL" "$PASS" >> "$ENV_FILE.tmp"
cat "$ENV_FILE.tmp" > "$ENV_FILE"; rm "$ENV_FILE.tmp"
echo "Add these two settings in GoDaddy, and keep the password somewhere safe:"
echo "PLATFORM_ADMIN_EMAIL=$EMAIL"
echo "PLATFORM_ADMIN_PASSWORD=$PASS"
