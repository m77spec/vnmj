#!/bin/sh
set -e

/usr/local/bin/whatsapp-bridge &
BRIDGE_PID=$!

npx prisma generate
npx prisma migrate deploy

node dist/main.js &
API_PID=$!

shutdown() {
    kill -TERM "$API_PID" "$BRIDGE_PID" 2>/dev/null || true
}
trap shutdown TERM INT

set +e
wait "$API_PID"
STATUS=$?
set -e

kill -TERM "$BRIDGE_PID" 2>/dev/null || true
wait "$BRIDGE_PID" 2>/dev/null || true
exit "$STATUS"
