# Hisab — Track Your Money

A personal expense tracker built for Nepal. Record spending in Nepali or English, see your month in the
Bikram Sambat calendar, and keep cards, loans and budgets in one place. Everything is stored on the
phone — no account, no server.

Built with [Expo](https://expo.dev) (SDK 57), Expo Router and SQLite. Runs on iPhone and Android from one codebase.

## Features

- **Smart entry** — type `khana 250`, `hijo bhada 15 hajar` or `तलब ५० हजार` and the amount, category,
  account and date are filled in for you.
- **Quick actions** on Home for expense, income, transfer and loans.
- **Accounts** — cash, wallets (eSewa, Khalti), banks and credit cards. Expenses can't exceed an
  account's balance. Savings accounts are kept out of your spendable total.
- **Credit cards** — limit, amount owed, available credit, statement spending, a one-tap "Pay card bill"
  transfer, and a monthly reminder three days before the due date.
- **Lend & borrow** — track money lent to or borrowed from people, with partial repayments and due dates.
- **Budgets** per category for each BS month, with daily allowance and warnings.
- **Bank SMS import** — bank SMS wait in an inbox, pre-filled, until you record or dismiss them. On iPhone an
  iOS Shortcut forwards them. On Android you can share an SMS to Hisab, and the `sms` build reads bank SMS
  by itself and can import the last 30 days. Optional daily reminder at a preset or custom time.
- **Transactions** — search across all history, filter by account, delete with undo.
- **Categories** — add your own, remove ones you don't use, pin favourites to the front.
- **Nepali and English**, BS or AD dates, Devanagari or Latin numerals, light/dark theme, and a
  hide-amounts privacy switch.
- **Erase all data** from Settings for a clean start.

## Getting started

Requirements: Node.js 20+ and the **Expo Go** app on your phone.

```bash
npm install
npx expo start
```

Scan the QR code with the iPhone camera (or Expo Go on Android). On Windows PowerShell, use `npx.cmd`
if `npx` is blocked by the execution policy.

## Scripts

| Command | What it does |
|---|---|
| `npx expo start` | Start the dev server |
| `npx expo lint` | Lint |
| `npx tsc --noEmit` | Type-check |
| `npm test` | Run unit tests (Jest) |
| `npx expo-doctor` | Check dependencies and config |

Install packages with `npx expo install <package>` so versions match the Expo SDK.

## Setting up SMS import (iOS)

iOS doesn't let apps read SMS, so a personal automation forwards them:

1. Open **Shortcuts → Automation → New → Message**, set *Message Contains* to `NPR` (or your bank's
   sender), and choose *Run Immediately*.
2. Add **URL Encode** on *Shortcut Input*.
3. Add **Text** with the link from **Settings → SMS → Set up** in the app, followed by the
   *URL Encoded Text* variable. In Expo Go the link starts with `exp://`; in an installed build it is
   `hisab://sms?text=`.
4. Add **Open URLs**.

Forwarded messages appear in the inbox (tray icon on Home).

## Project structure

```
src/
  app/            Screens (Expo Router). (tabs)/ holds Home, Transactions, Budgets, Settings
  components/     Shared UI (ui.tsx) and feature components
  constants/      Theme tokens — colors, type, spacing, radii
  db/             SQLite schema migrations and queries (repo.ts)
  hooks/          Small React hooks
  i18n/           English and Nepali strings, user preferences
  lib/            Pure logic: entry parser, SMS parser, dates (BS/AD), money, cards, loans, validation
  lib/__tests__/  Unit tests
modules/
  hisab-sms/      Android native module: share intake, SMS receiver and inbox reader (Kotlin)
plugins/          Config plugins (iOS launch fixes; Android SMS and release signing)
docs/
  design-system.md  Colors, typography and component rules all UI follows
  android-plan.md   Android port: decisions, phases and device test checklist
```

Amounts are stored as integer paisa. The database schema upgrades itself through numbered migrations in
`src/db/migrations.ts`; never edit a shipped migration, append a new one.

## Android

There are two Android builds, chosen with `APP_VARIANT` (see `app.config.ts`):

| Build | SMS | Use |
|---|---|---|
| `standard` | Share a bank SMS to Hisab, or have an automation app open the SMS link. No SMS permission. | Play Store-safe |
| `sms` | Everything in `standard`, plus Hisab reads incoming bank SMS by itself (even when closed) and can import the last 30 days. | Install the APK directly |

Both use the package `com.pratikmahato.hisab` and the same key, so installing one over the other keeps your
data. Only messages with an amount (NPR, Rs, रु) are read, OTPs are skipped, and nothing leaves the phone.
The native part is `modules/hisab-sms` (Kotlin); `plugins/with-android-sms.js` adds the SMS receiver and
permissions to the `sms` build only.

### Getting the APK

- **GitHub Actions** (no setup on your computer): *Actions → Android APKs → Run workflow*. Download
  `hisab-sms` or `hisab-standard` from the finished run. Pushing a tag such as `v1.2.0` also attaches both
  APKs to a GitHub release.
- **EAS**: `npx eas-cli@latest build --platform android --profile sms` (or `standard`).
- **Locally** with Android Studio installed: `scripts/build-apk.sh sms`.

On the phone, open the APK and allow *Install unknown apps* for your browser or file manager when asked.

### Signing key (do this once, before sharing APKs)

Android only installs an update that is signed with the same key as the installed app. Create one key and
keep it safe. If it's lost, every phone has to uninstall Hisab, and lose its data, to get the next update.

```bash
keytool -genkeypair -v -keystore hisab-release.jks -alias hisab -keyalg RSA -keysize 2048 -validity 10000
```

Then add four repository secrets under *Settings → Secrets and variables → Actions*:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | output of `base64 -w0 hisab-release.jks` (macOS: `base64 -i hisab-release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `hisab` |
| `ANDROID_KEY_PASSWORD` | the key password |

Without these secrets the workflow still builds, but signs with the debug key and says so in a warning.

### Setting up SMS import (Android)

Open **Settings → SMS import** in the app:

- **`sms` build:** tap *Allow SMS access*. New bank SMS go straight to the inbox, with a notification.
  *Import bank SMS from the last 30 days* picks up older ones, skipping any already imported.
  Android 13 and later block SMS access for apps installed from an APK ("App was denied access to SMS").
  To allow it, open *Settings → Apps → Hisab*, tap *⋮ → Allow restricted settings*, then
  *Permissions → SMS → Allow*. The app's *Open App info* button goes straight to that screen.
- **Either build:** in Messages, long-press a bank SMS → *Share* → *Hisab*. To do that automatically, have
  MacroDroid or Tasker open `hisab://sms?text=<URL-encoded message>` when an SMS arrives.

## Building for the App Store

Builds use [EAS](https://docs.expo.dev/eas/) and need an Apple Developer account:

```bash
npx eas-cli@latest build --platform ios
npx eas-cli@latest submit --platform ios
```

Before the first release, set `ios.bundleIdentifier` in `app.json` and replace the placeholder app icon
and splash image in `assets/`.

## Privacy

All data stays in a SQLite database on the device. The app makes no network requests and has no
analytics.

## Contributing

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and the
pull-request process. Never post real bank SMS or financial data in issues or code.

## License

[MIT](LICENSE)
