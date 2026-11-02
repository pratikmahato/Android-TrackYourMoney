#!/bin/zsh
# Build a Release copy of the app and install it on a plugged-in iPhone.
# Free Apple teams sign apps for 7 days, so rerun this weekly. App data is kept.
set -euo pipefail
export LANG=en_US.UTF-8
eval "$(/opt/homebrew/bin/brew shellenv)"

cd "$(dirname "$0")/.."
npm install --silent
CI=1 npx expo prebuild -p ios --no-install
(cd ios && pod install)

DEVICE=$(xcrun devicectl list devices --hide-headers 2>/dev/null \
  | grep -v unavailable | grep -E 'available|connected' | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1)
if [[ -z "$DEVICE" ]]; then
  echo "No iPhone found. Plug it in, unlock it, and try again." >&2
  exit 1
fi

xcodebuild -workspace ios/Hisab.xcworkspace -scheme Hisab -configuration Release \
  -destination "id=$DEVICE" -derivedDataPath ios/build -allowProvisioningUpdates \
  COMPILER_INDEX_STORE_ENABLE=NO build | grep -E 'error:|BUILD (SUCCEEDED|FAILED)'

xcrun devicectl device install app --device "$DEVICE" \
  ios/build/Build/Products/Release-iphoneos/Hisab.app
echo "Installed Hisab on your iPhone."
