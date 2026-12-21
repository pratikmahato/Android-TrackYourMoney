#!/usr/bin/env bash
# Smoke test of the Android "sms" build on a running emulator (used by .github/workflows/android.yml):
#   scripts/android-smoke.sh <path to APK> <output folder>
# Installs the app with its permissions granted, then checks that it starts, that a bank SMS reaches the
# inbox both while the app is open and after its process was killed, that an OTP is ignored, and that text
# shared to Hisab lands in the inbox. Screenshots, screen dumps and the log go to the output folder.
set -uo pipefail

APK="$1"
OUT="$2"
PKG=com.pratikmahato.hisab
SENDER=9801234567
mkdir -p "$OUT"
failures=0

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; failures=$((failures + 1)); }
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
# The emulator's own apps sometimes stall (e.g. "Pixel Launcher isn't responding") and their dialog covers
# Hisab. Taps the dialog's "Wait" button if it is on the screen saved in $1; returns 1 if there was none.
dismiss_anr() {
  grep -q "isn't responding" "$1" || return 1
  local bounds
  bounds=$(grep -o 'text="Wait"[^>]*bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' "$1" | grep -o '\[[0-9,]*\]\[[0-9,]*\]' | head -1)
  if [ -n "$bounds" ]; then
    read -r x1 y1 x2 y2 <<<"$(echo "$bounds" | tr -c '0-9' ' ')"
    echo "(dismissing a system 'isn't responding' dialog)"
    adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
  else
    adb shell input keyevent KEYCODE_BACK
  fi
  sleep 3
}
# Saves the screen's view tree; the inbox shows each message's text, so markers can be searched for.
dump() {
  local tries=0
  while :; do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb pull /sdcard/ui.xml "$OUT/$1.xml" >/dev/null 2>&1 || : > "$OUT/$1.xml"
    tries=$((tries + 1))
    [ "$tries" -lt 3 ] && dismiss_anr "$OUT/$1.xml" || break
  done
  shot "$1"
  # Print what's on screen too, since the artifact isn't always at hand.
  echo "--- screen text ($1):"
  grep -o 'text="[^"]\+"' "$OUT/$1.xml" | head -30 | sed 's/^/    /'
}
running() { [ -n "$(adb shell pidof "$PKG" | tr -d '\r')" ]; }
open_inbox() {
  adb shell am start -W -a android.intent.action.VIEW -d "hisab://inbox" "$PKG" >/dev/null
  sleep 8
}

echo "Installing $APK"
adb install -r -g "$APK" || { echo "FAIL: install"; exit 1; }
adb logcat -c

# 1. Launch
adb shell am start -W -n "$PKG/.MainActivity" >/dev/null
sleep 25
shot 1-home
if running; then pass "app starts and keeps running"; else fail "app is not running after launch"; fi

# 2. A bank SMS and an OTP while the app is open
adb emu sms send "$SENDER" "Dear Customer, A/C 01xx234 debited by NPR 1,500.00 on 21/12/2026 SMOKEOPEN. Bal NPR 20,000.00"
adb emu sms send "$SENDER" "Your OTP is 445566 for payment of NPR 10.00 SMOKEOTP. Do not share."
sleep 10
if adb shell dumpsys notification --noredact | grep -q "bank-sms"; then
  pass "bank SMS notification posted"
else
  fail "no bank SMS notification"
fi
open_inbox
shot 2-inbox-open
dump 2-inbox-open
if grep -q "SMOKEOPEN" "$OUT/2-inbox-open.xml"; then pass "SMS received while open is in the inbox"; else fail "SMS received while open is missing"; fi
if grep -q "SMOKEOTP" "$OUT/2-inbox-open.xml"; then fail "OTP reached the inbox"; else pass "OTP was ignored"; fi

# 3. A bank SMS while the app's process is gone (queued natively, moved in at the next launch)
adb shell input keyevent KEYCODE_HOME
sleep 2
adb shell am kill "$PKG"
sleep 2
adb emu sms send "$SENDER" "NPR 2,250.00 has been credited to your A/C 01xx234 SMOKECLOSED on 21/12/2026."
sleep 8
open_inbox
sleep 5
shot 3-inbox-after-kill
dump 3-inbox-after-kill
if grep -q "SMOKECLOSED" "$OUT/3-inbox-after-kill.xml"; then pass "SMS received while closed is in the inbox"; else fail "SMS received while closed is missing"; fi

# 4. Text shared to Hisab
# adb shell joins its arguments into one command line for the phone's shell, so quote the text inside it.
adb shell "am start -W -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT 'NPR 250.00 paid to Khalti merchant SMOKESHARE' -n $PKG/.MainActivity"
sleep 10
shot 4-shared
dump 4-shared
if grep -q "SMOKESHARE" "$OUT/4-shared.xml"; then pass "shared text is in the inbox"; else fail "shared text is missing"; fi

# 5. Settings, for a look at the Android SMS section
adb shell am start -W -a android.intent.action.VIEW -d "hisab://settings" "$PKG" >/dev/null
sleep 6
shot 5-settings

adb logcat -d > "$OUT/logcat.txt"
echo "--- app log:"
grep -E "HisabSms|ReactNativeJS|Process: $PKG" "$OUT/logcat.txt" | tail -60 | sed 's/^/    /'
# Other apps on the emulator image (e.g. Gmail) sometimes crash on their own; only Hisab's crashes count.
if grep -A1 "FATAL EXCEPTION" "$OUT/logcat.txt" | grep -q "Process: $PKG"; then
  fail "Hisab crashed (see the log)"
else
  pass "no Hisab crash in the log"
fi
if running; then pass "app still running at the end"; else fail "app stopped by the end"; fi

echo "$failures check(s) failed"
exit "$failures"
