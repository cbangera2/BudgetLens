#!/bin/sh
# Install the BudgetLens self-hosted server on this Mac.
#
#   sh scripts/self-hosted/install.sh --owner <tailscale login> --host <machine>.<tailnet>.ts.net[:port] \
#     [--data <dir>] [--launch-agent]
#
# It creates the data folder, builds the app into it and prints the claim code.
# With --launch-agent it also installs a LaunchAgent that starts the server at
# login. It never changes the Tailscale configuration or system settings: the
# `tailscale serve` command to run is printed at the end.

set -eu

OWNER=""
HOST=""
DATA="$HOME/Library/Application Support/BudgetLens-Server"
AGENT=0
LABEL="com.budgetlens.server"

usage() {
  sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-1}"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --owner) OWNER="${2:-}"; shift 2 ;;
    --host) HOST="${2:-}"; shift 2 ;;
    --data) DATA="${2:-}"; shift 2 ;;
    --launch-agent) AGENT=1; shift ;;
    -h|--help) usage 0 ;;
    *) echo "Unknown option: $1" >&2; usage ;;
  esac
done

[ -n "$OWNER" ] && [ -n "$HOST" ] || usage

if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)'; then
  echo "BudgetLens server needs Node 22.18 or later (found $(node -v))." >&2
  exit 1
fi

REPO=$(cd "$(dirname "$0")/../.." && pwd)
NODE=$(command -v node)
MAIN="$REPO/server/self-hosted/main.ts"

echo "1. Data folder: $DATA"
if [ -f "$DATA/config.json" ]; then
  echo "   Keeping the existing configuration."
else
  "$NODE" "$MAIN" init --data "$DATA" --owner "$OWNER" --host "$HOST"
fi

echo "2. Building the app into $DATA/app"
"$NODE" "$REPO/scripts/self-hosted/update.mjs" --data "$DATA" --no-pull

if [ "$AGENT" = 1 ]; then
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  mkdir -p "$HOME/Library/LaunchAgents" "$DATA/logs"
  echo "3. Writing $PLIST"
  cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$MAIN</string>
    <string>serve</string>
    <string>--data</string>
    <string>$DATA</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DATA/logs/server.log</string>
  <key>StandardErrorPath</key><string>$DATA/logs/server.log</string>
</dict>
</plist>
PLIST
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  echo "   The server starts now and at every login."
else
  echo "3. Start the server (keep this running):"
  echo "     node \"$MAIN\" serve --data \"$DATA\""
fi

# A host with a port gets its own HTTPS listener, leaving any other serve entry alone.
case "$HOST" in
  *:*) PORT=${HOST##*:} ;;
  *) PORT=443 ;;
esac

cat <<NEXT

Next steps
- Expose it on your tailnet (HTTPS, tailnet only; never use funnel).
  This replaces whatever "tailscale serve status" already lists on port $PORT:
    tailscale serve --bg --https=$PORT "unix:$DATA/budgetlens.sock"
  If your Tailscale client cannot reach the socket, serve on loopback instead
  (any local user can then reach it; see docs/SELF_HOSTED.md):
    node "$MAIN" serve --data "$DATA" --tcp 127.0.0.1:8787
    tailscale serve --bg --https=$PORT 8787
- Open https://$HOST on this Mac, go to Settings > Server and enter the claim
  code printed above (new code: node "$MAIN" claim-code --data "$DATA").
- On the phone, open the same address and add it to the Home Screen.
- Update later with: pnpm self-hosted:update --data "$DATA"
NEXT
