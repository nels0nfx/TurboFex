#!/bin/sh
# Copies the bot's login (session), settings (data) and config.env into ~/turbofex-backups, and keeps the newest 14 copies.
# Run it once by hand to test:   sh tools/backup.sh
# Then every night at 03:00:     (crontab -e)   0 3 * * * sh $HOME/turbofex/tools/backup.sh >/dev/null 2>&1
# These files are the login of the bot: keep the backups private (they are created readable by you only).
set -e
BOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${BACKUP_DIR:-$HOME/turbofex-backups}"
mkdir -p "$OUT"
umask 077
NAME="turbofex-$(date +%Y%m%d-%H%M%S).tar.gz"
cd "$BOT"
LIST=""
for f in session data config.env; do [ -e "$f" ] && LIST="$LIST $f"; done
[ -n "$LIST" ] || { echo "Nothing to back up in $BOT"; exit 1; }
tar -czf "$OUT/$NAME" $LIST
ls -1t "$OUT"/turbofex-*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
echo "Backup written: $OUT/$NAME ($(du -h "$OUT/$NAME" | cut -f1))"
