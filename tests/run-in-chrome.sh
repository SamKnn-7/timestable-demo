#!/usr/bin/env bash
# Runs tests.html in headless Chrome and fails if any test fails, or if the page never finishes.
# Usage: tests/run-in-chrome.sh   (CHROME=/path/to/chrome to choose the browser, PORT to choose the port)
set -euo pipefail
cd "$(dirname "$0")/.."
port="${PORT:-5173}"
python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1 &
server=$!
trap 'kill $server' EXIT
for _ in $(seq 50); do curl -fs -o /dev/null "http://127.0.0.1:$port/tests.html" && break; sleep 0.1; done

page=$(TZ=Europe/Dublin timeout 90 "${CHROME:-google-chrome}" --headless --no-sandbox --disable-gpu --virtual-time-budget=20000 --dump-dom "http://127.0.0.1:$port/tests.html" 2>/dev/null || true)
summary=$(grep -oE 'id="summary">[0-9]+ of [0-9]+ passed' <<<"$page" | cut -d'>' -f2 || true)
if [ -z "$summary" ]; then echo "The tests did not finish. A script on the page failed to load or run."; exit 1; fi
echo "$summary"
grep -oE '>FAIL</span><span>.*' <<<"$page" | sed 's/<div class="row".*//; s/<[^>]*>/ /g; s/^>//' || true
read -r passed _ total _ <<<"$summary"
[ "$total" -gt 0 ] && [ "$passed" = "$total" ]
