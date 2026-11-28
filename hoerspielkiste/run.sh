#!/bin/sh
# Startet die Hörspielkiste. Gibt bewusst keine Optionswerte aus (kein set -x, kein Ausgeben der options.json).
set -eu

export PORT=8099
export HOERSPIELKISTE_OPTIONS=/data/options.json

cd /app
exec node dist/server/index.js
