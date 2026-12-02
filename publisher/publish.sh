#!/bin/sh
# Uploads the public copy of the collection to Cloudflare (Workers static assets) whenever the
# app has written a new one. The app writes /export/site-<hash>/ and then /export/current with
# that <hash>; this only reads them (the folder is mounted read-only).
set -u

EXPORT="${EXPORT:-/export}"
NAME="${PUBLIC_SITE_NAME:-our-games}"
EVERY=$(( ${PUBLISH_EVERY_MINUTES:-10} * 60 ))
deployed=""
warned=""

while true; do
  if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
    [ -n "$warned" ] || echo "CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are not set: nothing is published."
    warned=1
  else
    current=$(cat "$EXPORT/current" 2>/dev/null | tr -d '[:space:]')
    case "$current" in
      "" ) [ -n "$warned" ] || echo "No export yet in $EXPORT: is PUBLIC_SITE=on set for the app?"; warned=1 ;;
      *[!0-9a-f]* ) echo "Ignoring a bad $EXPORT/current: $current" ;;
      "$deployed" ) ;;
      * )
        warned=""
        echo "$(date -Is) Publishing site-$current to Cloudflare as $NAME"
        if wrangler deploy --name "$NAME" --assets "$EXPORT/site-$current" \
             --compatibility-date 2026-11-01 --message "site-$current"; then
          deployed="$current"
        else
          echo "$(date -Is) Publishing failed; trying again in ${EVERY}s"
        fi ;;
    esac
  fi
  sleep "$EVERY"
done
