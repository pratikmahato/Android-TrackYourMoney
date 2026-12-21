#!/bin/zsh
# Turn automatic re-signing on or off. When on, macOS runs scripts/resign.sh every
# 6 hours while you're logged in; it only does work when the signature is close to expiring.
#
#   scripts/resign-schedule.sh on
#   scripts/resign-schedule.sh off
#   Log: ~/Library/Logs/hisab-resign.log
set -euo pipefail

LABEL=com.manishkandel.hisab.resign
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SCRIPT="$(cd "$(dirname "$0")" && pwd)/resign.sh"
LOG="$HOME/Library/Logs/hisab-resign.log"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true

case "${1:-}" in
  on)
    mkdir -p "$(dirname "$PLIST")"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/zsh</string><string>$SCRIPT</string></array>
  <key>StartInterval</key><integer>21600</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
    launchctl bootstrap "gui/$(id -u)" "$PLIST"
    echo "Automatic re-signing is on. Log: $LOG"
    ;;
  off)
    rm -f "$PLIST"
    echo "Automatic re-signing is off."
    ;;
  *)
    echo "Usage: $0 on|off" >&2
    exit 1
    ;;
esac
