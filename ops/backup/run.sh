#!/bin/sh
set -eu
umask 077

if [ "$#" -gt 0 ]; then
  exec node --import tsx /app/scripts/backup-daily.ts "$@"
fi

for attempt in 1 2 3; do
  status=0
  timeout -k 15 900 node --import tsx /app/scripts/backup-daily.ts || status=$?
  case "$status" in
    0) exit 0 ;;
    1)
      if [ "$attempt" -eq 3 ]; then
        exit 1
      fi
      sleep "$((attempt * 30))"
      ;;
    *) exit "$status" ;;
  esac
done
