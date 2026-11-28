#!/bin/sh
# Nimmt einen Screenshot einer laufenden Seite auf (Chromium headless). Aufruf: screenshots.sh <URL> <Ausgabedatei.png>
set -eu
[ $# -eq 2 ] || { echo "Aufruf: $0 <URL> <Datei.png>" >&2; exit 2; }
chromium --headless --no-sandbox --window-size=1024,768 --screenshot="$2" "$1"
