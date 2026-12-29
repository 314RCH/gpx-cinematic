#!/bin/bash
# Double-click: starts GPX Cinematic and opens it in Chrome.
# Leave the window open while you work; closing it stops the application.
cd "$(dirname "$0")" || exit 1
URL="http://localhost:5178/index.html"
up() { [[ "$(curl -s --max-time 2 "$URL")" == *"<title>GPX Cinematic"* ]]; }
show() { open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL" 2>/dev/null || xdg-open "$URL"; }

if up; then echo "GPX Cinematic is already running."; show; exit 0; fi
if ! command -v python3 >/dev/null; then echo "Python 3 is missing: install it from https://www.python.org/downloads/ then try again."; read -r -p "Press Enter to close."; exit 1; fi

python3 serve.py & server=$!
trap 'kill $server 2>/dev/null' EXIT INT TERM HUP
for _ in $(seq 40); do up && break; kill -0 $server 2>/dev/null || break; sleep 0.25; done
if ! up; then echo "GPX Cinematic did not start. Another program may be using port 5178."; read -r -p "Press Enter to close."; exit 1; fi
show
echo; echo "GPX Cinematic is running. Leave this window open while you work."
wait $server
