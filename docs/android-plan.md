# Android plan

Hisab was built iPhone-first. The JavaScript is already mostly cross-platform (Expo Router, SQLite, Material
icon names next to every SF Symbol), so Android needs targeted fixes, a native SMS module, and a build
pipeline, not a rewrite. iOS keeps working from the same code.

## Decisions

| Topic | Decision |
|---|---|
| Source | Full history imported from `mk-manishkandel/TrackYourMoney`; Android work is committed on top. |
| Package id | `com.pratikmahato.hisab` (iOS bundle id is unchanged). |
| Distribution | Signed APKs installed directly (sideload). No Google Play account needed. |
| SMS import | Two build variants from one codebase, chosen by `APP_VARIANT`: |
| | **`standard`**: no SMS permission. Share an SMS to Hisab, or have an automation app open `hisab://sms?text=…`. Safe for the Play Store later. |
| | **`sms`**: everything in `standard`, plus Hisab reads incoming bank SMS by itself and can import past bank SMS from the phone. |

Both variants share a package id and signing key, so a phone can move from one to the other by installing the
other APK over it, keeping its data. They can't be installed side by side.

## Phase 1 — Android identity and config ✅

- `app.config.ts` on top of `app.json`, so the variant can change permissions and plugins at build time.
- `android.package`, `versionCode`, `softwareKeyboardLayoutMode: "resize"`, and the minimum permission set
  (no SMS permissions in `standard`; `blockedPermissions` strips anything a library adds).
- iOS-only config plugins stay; they only touch iOS files and are no-ops on Android.

## Phase 2 — Android behaviour fixes ✅

| Problem on Android | Fix |
|---|---|
| `keyboardWillShow/Hide` never fire, so forms keep tab-bar padding under the keyboard | Listen to `keyboardDidShow/Hide` on Android |
| `automaticallyAdjustKeyboardInsets` is iOS-only, so inputs hide behind the keyboard | Window resizes (`softwareKeyboardLayoutMode: resize`) |
| Reminders go to an unnamed default channel | Create a named "Reminders" notification channel at startup |
| Shortcut setup text in Settings is iOS-only | Android shows its own SMS setup (share / automation / auto-read) |

## Phase 3 — SMS on Android ✅ (needs a test on a phone)

A local Expo module, `modules/hisab-sms` (Kotlin), autolinked into the Android build:

1. **Share to Hisab** (both variants). An `ACTION_SEND text/plain` intent filter. Shared text goes into the
   same inbox as the iOS Shortcut. Works from Messages: long-press → Share → Hisab.
2. **Automation link** (both variants). `hisab://sms?text=…` already works through `+native-intent.tsx`;
   MacroDroid/Tasker can open it on each new SMS, the same way the iOS Shortcut does.
3. **Auto-read** (`sms` variant only). A manifest `BroadcastReceiver` for `SMS_RECEIVED` runs even when the
   app is closed. It keeps only messages that look like money (NPR/Rs/रु followed by a number) and are not
   OTPs, stores them in a small native queue, and posts a "New bank SMS" notification. The app moves the
   queue into the SQLite inbox whenever it opens or returns to the foreground. Nothing leaves the phone.
4. **Import past SMS** (`sms` variant only). Reads `content://sms/inbox` for the last N days, applies the
   same filter, and skips messages already in the inbox.

Both permissions (`RECEIVE_SMS`, `READ_SMS`) are requested at runtime from Settings → SMS, with an
explanation first. The receiver and permissions are added by a config plugin only when `APP_VARIANT=sms`.

## Phase 4 — Builds ✅ (needs a signing key and a first CI run)

- `eas.json` with `standard` and `sms` APK profiles, for building with an Expo account.
- `.github/workflows/android.yml`: on a tag or a manual run, GitHub builds both APKs
  (`expo prebuild` + Gradle) and attaches them to the run. It signs with the release key from repository
  secrets, or with a throwaway debug key if none is set.
- `scripts/build-apk.sh` for local builds with Android Studio's SDK.
- `plugins/with-release-signing.js` signs release builds with the key from `HISAB_KEYSTORE_*` environment
  variables, falling back to the debug key.

## Status

Phases 1–4 are done. GitHub Actions builds both APKs, and an emulator test (`scripts/android-smoke.sh`,
the `smoke` job) runs the `sms` build on Android 14 and checks that:

- the app launches and stays up;
- a bank SMS reaches the inbox with a notification, both while the app is open and after its process was
  killed;
- OTP messages are ignored;
- text shared to Hisab lands in the inbox.

The emulator test found and fixed two bugs: the inbox showed a stale list when opened from the
notification, and shares or `hisab://` links that arrived while the app was loading were lost.

## Phone testing so far

Test builds are published as GitHub pre-releases (`v1.1.1-android.N`), each with `hisab-sms.apk` and
`hisab-standard.apk`. Install a newer one over the old one: they share a signing key, so data stays.

What testing on a phone found, and what changed:

- **android.2** — On Android 13+, SMS access for a sideloaded app is blocked until *App info → ⋮ → Allow
  restricted settings*. Settings → SMS now explains this and opens App info. Importing the last 30 days
  then worked (42 SMS).
- **android.3** — Promotional bank SMS ("congratulations… eligible… apply now") were read as expenses:
  they are now skipped. The account was picked from a bank named in the remarks ("…for NABIL") instead of
  the sender: the sender (SBL, NABIL, NICASIA, eSewa…) now wins. Recording an SMS failed with "Not enough
  balance": SMS transactions skip that check, since the bank already made the payment, and Hisab offers to
  add the sending bank if it's missing, starting from the balance the SMS shows.
- **android.4** — Pull down to refresh on Home, Activity and the inbox. Tap an account in Settings to
  set the balance it shows now. When an SMS shows no balance, adding its bank asks for the balance
  instead of starting at 0 (which had made an account negative).

- **android.5** — Set balance records the difference as a "Balance adjustment" entry (for a bank SMS
  that never arrived). It shows in Activity and Recent and moves the balance, but isn't counted as money
  in or out, in budgets, or in card spending. Hold it in Activity to delete it. Tested on a phone: works.

Activity shows one month at a time: an SMS from last month is recorded under that month.

## Phase 5 — Testing and release (your part)

1. Add the signing secrets (see the README), run the workflow, and install the `sms` APK.
2. Device checklist:
   - The app launches, fonts load, and light/dark mode works.
   - Tab bar, back button and back gesture behave correctly on every screen.
   - On Add and New loan with the keyboard open, the Save button stays reachable.
   - Date and time pickers open as Android dialogs.
   - The notification permission prompt appears, and the card and SMS reminders arrive.
   - Backup → share sheet → restore from Files works.
   - Share an SMS to Hisab and it appears in the inbox.
   - (`sms` build) Grant SMS permission, receive a bank SMS while the app is closed, get the
     notification, and find it in the inbox. Import the last 30 days.
3. Later: a Play Store release of the `standard` variant (AAB, privacy policy, data-safety form).

## Not planned

- Home-screen widget.
- Material You dynamic colour, since the design system fixes the brand palette.
