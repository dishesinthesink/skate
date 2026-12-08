#!/usr/bin/env bash
# (Re)start the static server + Cloudflare quick tunnel and write the public URL to ../URL.txt
# NOTE: a quick-tunnel URL changes every restart; an iPhone Home Screen shortcut tied to the old URL stops working.
set -u
APP="$(cd "$(dirname "$0")" && pwd)"; OUT="$(dirname "$APP")"; PORT="${PORT:-8765}"
RUN="$OUT/run"; mkdir -p "$RUN" "$HOME/bin"
CF="$(command -v cloudflared || echo "$HOME/bin/cloudflared")"
if [ ! -x "$CF" ]; then
  echo "downloading cloudflared..."; curl -fsSL -o "$HOME/bin/cloudflared" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && chmod +x "$HOME/bin/cloudflared"; CF="$HOME/bin/cloudflared"
fi
for n in server tunnel; do [ -f "$RUN/$n.pid" ] && kill "$(cat "$RUN/$n.pid")" 2>/dev/null; done; sleep 1
PORT=$PORT setsid nohup node "$APP/server.js" > "$RUN/server.log" 2>&1 < /dev/null & echo $! > "$RUN/server.pid"
sleep 1
URL=""
for attempt in 1 2 3 4 5 6; do   # quick tunnels sometimes answer 429; retry with backoff
  : > "$RUN/tunnel.log"
  setsid nohup "$CF" tunnel --no-autoupdate --url "http://localhost:$PORT" > "$RUN/tunnel.log" 2>&1 < /dev/null & echo $! > "$RUN/tunnel.pid"
  for i in $(seq 1 20); do
    URL="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$RUN/tunnel.log" | grep -v '^https://api\.' | head -1)"
    [ -n "$URL" ] && break
    grep -q 'failed with status' "$RUN/tunnel.log" && break
    sleep 1
  done
  [ -n "$URL" ] && break
  kill "$(cat "$RUN/tunnel.pid")" 2>/dev/null; sleep $((attempt*15))
done
if [ -z "${URL:-}" ]; then echo "tunnel URL not found, see $RUN/tunnel.log"; exit 1; fi
echo "$URL" > "$OUT/URL.txt"; echo "$URL"
