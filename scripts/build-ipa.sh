#!/bin/zsh
# Build a Release copy of the app as dist/Hisab.ipa for installing through AltStore.
# AltStore re-signs it with your Apple ID and refreshes it every 7 days.
set -euo pipefail
export LANG=en_US.UTF-8
eval "$(/opt/homebrew/bin/brew shellenv)"

cd "$(dirname "$0")/.."
npm install --silent
CI=1 npx expo prebuild -p ios --no-install
(cd ios && pod install)

xcodebuild -workspace ios/Hisab.xcworkspace -scheme Hisab -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath ios/build -allowProvisioningUpdates \
  COMPILER_INDEX_STORE_ENABLE=NO build | grep -E 'error:|BUILD (SUCCEEDED|FAILED)'

STAGE=$(mktemp -d)
mkdir "$STAGE/Payload"
cp -R ios/build/Build/Products/Release-iphoneos/Hisab.app "$STAGE/Payload/"
mkdir -p dist
rm -f dist/Hisab.ipa
(cd "$STAGE" && zip -qry "$OLDPWD/dist/Hisab.ipa" Payload)
rm -rf "$STAGE"
echo "Built $(pwd)/dist/Hisab.ipa"
