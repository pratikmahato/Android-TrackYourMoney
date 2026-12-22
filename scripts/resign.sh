#!/bin/zsh
# Keep Hisab signed on your iPhone without doing it by hand.
#
# Free Apple teams sign apps for only 7 days. When the signature has less than
# RESIGN_DAYS left (default 2), this asks Apple for a fresh profile, re-signs the
# existing build and reinstalls it on the iPhone over USB or Wi-Fi. App data is kept.
#
#   scripts/resign.sh           re-sign only if it is about to expire
#   scripts/resign.sh --force   re-sign now
#   scripts/resign.sh --status  show when the current signature expires
#
# It reuses the ios/ project made by scripts/install-ios.sh; run that once first.
set -euo pipefail
export LANG=en_US.UTF-8
eval "$(/opt/homebrew/bin/brew shellenv)"

cd "$(dirname "$0")/.."
ROOT=$(pwd)
APP="$ROOT/ios/build/Build/Products/Release-iphoneos/Hisab.app"
PROFILES="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
BUNDLE_ID=$(plutil -extract expo.ios.bundleIdentifier raw -o - app.json)
RESIGN_DAYS=${RESIGN_DAYS:-2}
MODE=${1:-}

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

if [[ ! -d "$ROOT/ios/Hisab.xcworkspace" || ! -d "$APP" ]]; then
  log "No iOS build yet. Run scripts/install-ios.sh once with the iPhone plugged in."
  exit 1
fi

# Only one run at a time (the background job and a manual run could overlap).
LOCK="$ROOT/ios/build/.resign.pid"
if [[ -f "$LOCK" ]] && kill -0 "$(cat "$LOCK")" 2>/dev/null; then
  log "Another re-sign is already running."
  exit 0
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT
trap 'exit 1' INT TERM HUP

profile_field() { security cms -D -i "$1" 2>/dev/null | plutil -extract "$2" raw -o - - 2>/dev/null; }

EXPIRES=$(profile_field "$APP/embedded.mobileprovision" ExpirationDate)
EXPIRES_EPOCH=$(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$EXPIRES" +%s)
SECONDS_LEFT=$(( EXPIRES_EPOCH - $(date +%s) ))
EXPIRES_LOCAL=$(date -r "$EXPIRES_EPOCH" '+%a %d %b %H:%M')

if [[ "$MODE" == "--status" ]]; then
  if (( SECONDS_LEFT > 0 )); then
    log "Signed until $EXPIRES_LOCAL ($(( SECONDS_LEFT / 3600 )) hours left)."
  else
    log "Signature expired on $EXPIRES_LOCAL."
  fi
  exit 0
fi

if [[ "$MODE" != "--force" ]] && (( SECONDS_LEFT > RESIGN_DAYS * 86400 )); then
  log "Signed until $EXPIRES_LOCAL; nothing to do."
  exit 0
fi

# Find the iPhone: plugged in, or paired and on the same Wi-Fi. "unavailable" means unreachable.
DEVICE=$(xcrun devicectl list devices --hide-headers 2>/dev/null \
  | grep -v unavailable | grep -E 'available|connected' \
  | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1 || true)
if [[ -z "$DEVICE" ]]; then
  log "Signature ends $EXPIRES_LOCAL, but the iPhone isn't reachable. Will try again next run."
  exit 1
fi

# Xcode only renews a profile once it has expired, so remove Hisab's profile to force a fresh 7 days.
for f in "$PROFILES"/*.mobileprovision(N); do
  if [[ "$(profile_field "$f" Entitlements.application-identifier)" == *".$BUNDLE_ID" ]]; then
    rm -f "$f"
  fi
done

log "Re-signing (current signature ends $EXPIRES_LOCAL)…"
xcodebuild -workspace ios/Hisab.xcworkspace -scheme Hisab -configuration Release \
  -destination "id=$DEVICE" -derivedDataPath ios/build -allowProvisioningUpdates \
  COMPILER_INDEX_STORE_ENABLE=NO build > ios/build/resign-xcodebuild.log 2>&1 || {
  log "Signing failed. Last lines of ios/build/resign-xcodebuild.log:"
  grep -E 'error:' ios/build/resign-xcodebuild.log | tail -5
  exit 1
}

xcrun devicectl device install app --device "$DEVICE" "$APP" > /dev/null
NEW_EXPIRES=$(profile_field "$APP/embedded.mobileprovision" ExpirationDate)
log "Installed. Hisab is now signed until $(date -r "$(date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$NEW_EXPIRES" +%s)" '+%a %d %b %H:%M')."
