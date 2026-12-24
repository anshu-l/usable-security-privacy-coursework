#!/bin/sh
# Housekeeping loop for the pxp-jobs container: the Docker stand-in for the two
# cron lines in deploy/RUNBOOK.md section 9. Runs as the image's pixelproof
# user with no network, against the same data volume as the registry.
#
#   every PURGE_EVERY seconds (default 600)   pxp-admin purge
#   when no backup is younger than 24 hours   pxp-admin backup --keep 7
#
# The "younger than 24 hours" test reads the backup files themselves rather
# than a timer, so a restarted container neither skips a day nor backs up twice.
set -u
umask 077

DB=${DB_PATH:-/var/lib/pixelproof/pixelproof.db}
OUT=${BACKUP_DIR:-/var/lib/pixelproof/backups}
KEEP=${BACKUP_KEEP:-7}
PURGE_EVERY=${PURGE_EVERY:-600}
BACKUP_MAX_AGE_MIN=${BACKUP_MAX_AGE_MIN:-1440}

stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }

recent_backup() {
  [ -d "$OUT" ] && find "$OUT" -maxdepth 1 -name 'pixelproof-*.db' -mmin "-$BACKUP_MAX_AGE_MIN" | grep -q .
}

while :; do
  # purge prints one "table: purged N" line per rule; counts only, no row data.
  if out=$(pxp-admin --db "$DB" purge 2>&1); then
    echo "$(stamp) purge ok: $(echo "$out" | tr '\n' ' ')"
  else
    echo "$(stamp) purge FAILED: $out" >&2
  fi

  if ! recent_backup; then
    # A failed integrity_check removes the copy and exits 1; the next loop retries.
    if out=$(pxp-admin --db "$DB" backup --out "$OUT" --keep "$KEEP" 2>&1); then
      echo "$(stamp) $out"
    else
      echo "$(stamp) backup FAILED: $out" >&2
    fi
  fi

  sleep "$PURGE_EVERY"
done
