#!/usr/bin/env bash
# Build an Android APK locally: scripts/build-apk.sh [standard|sms]
# Needs JDK 17 and the Android SDK (install Android Studio, or set ANDROID_HOME).
# To sign with your release key, export HISAB_KEYSTORE_PATH, HISAB_KEYSTORE_PASSWORD,
# HISAB_KEY_ALIAS and HISAB_KEY_PASSWORD first; otherwise the debug key is used.
set -euo pipefail

VARIANT="${1:-sms}"
if [[ "$VARIANT" != "standard" && "$VARIANT" != "sms" ]]; then
  echo "Usage: $0 [standard|sms]" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
npm install --silent
APP_VARIANT="$VARIANT" CI=1 npx expo prebuild --platform android --no-install --clean
(cd android && APP_VARIANT="$VARIANT" ./gradlew assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a)

mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk "dist/hisab-$VARIANT.apk"
echo "Built $(pwd)/dist/hisab-$VARIANT.apk"
echo "Install on a phone connected over USB: adb install -r dist/hisab-$VARIANT.apk"
