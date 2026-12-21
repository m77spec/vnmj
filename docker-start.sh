#!/bin/sh
set -e

BRIDGE_PID=
if [ "${ADMIN_SURFACE:-0}" = "1" ]; then
    /usr/local/bin/whatsapp-bridge &
    BRIDGE_PID=$!
fi

npx prisma generate
npx prisma migrate deploy

node dist/main.js &
API_PID=$!

shutdown() {
    kill -TERM "$API_PID" 2>/dev/null || true
    if [ -n "$BRIDGE_PID" ]; then
        kill -TERM "$BRIDGE_PID" 2>/dev/null || true
    fi
}
trap shutdown TERM INT

set +e
wait "$API_PID"
STATUS=$?
set -e

if [ -n "$BRIDGE_PID" ]; then
    kill -TERM "$BRIDGE_PID" 2>/dev/null || true
    wait "$BRIDGE_PID" 2>/dev/null || true
fi
exit "$STATUS"
