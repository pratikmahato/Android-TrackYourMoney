# Contributing to Hisab

Thanks for helping. Hisab is a private, offline money tracker for Nepal: Expo + React Native, with data
kept in SQLite on the phone. Bug reports, bank SMS formats, Nepali translations, fixes and features are all
welcome.

## Before you start

- **Small fix or typo:** open a pull request straight away.
- **New feature or bigger change:** open an issue first and describe what you want to build, so we can agree
  on the approach before you spend time on it.
- **Bug:** open an issue with your phone model, Android/iOS version, the app version (Settings, bottom of
  the page), what you did, what you expected and what happened. Screenshots help.

### Never post real bank SMS or financial data

If a bank SMS is parsed wrongly, share it with the account number, names, balance and reference numbers
replaced by made-up ones, keeping the exact wording and layout. The same goes for screenshots, backup files
and test data in the code.

## Setting up

Requirements: **Node.js 22** and npm. For Android builds, also **JDK 17** and the Android SDK (Android
Studio installs it).

```bash
git clone https://github.com/pratikmahato/Android-TrackYourMoney.git
cd Android-TrackYourMoney
npm ci
npx expo start
```

Running `npx expo start` once also creates `expo-env.d.ts`, which the type check needs.

### Running the app

- **Expo Go:** most of the app (entries, budgets, loans, cards, app lock) runs in Expo Go. Scan the QR code
  from `npx expo start`. On Windows PowerShell, use `npx.cmd` if `npx` is blocked.
- **Android SMS features** (reading bank SMS, Share → Hisab) need the native module in `modules/hisab-sms`,
  which Expo Go doesn't include. Build the app instead:

  ```bash
  APP_VARIANT=sms npx expo run:android
  ```

  `APP_VARIANT=standard` (the default) builds the version without SMS permission. `scripts/build-apk.sh`
  builds a release APK of either variant.

`android/` and `ios/` are generated (Continuous Native Generation): never edit or commit them. Change native
behaviour through `app.json`, `app.config.ts` and the config plugins in `plugins/`.

## Checks

Run these before opening a pull request. GitHub runs the same ones on every pull request. When a pull request
changes the Android setup (`modules/`, `plugins/`, `app.json`, `app.config.ts`, packages), GitHub also builds
both APKs and runs an Android emulator test (`scripts/android-smoke.sh`).

```bash
npx expo lint
npx tsc --noEmit
npm test
```

## Code rules

- **Expo changes often.** The project is on Expo SDK 57. Check the docs for that version
  (https://docs.expo.dev/versions/v57.0.0/) rather than memory or older tutorials.
- **Add packages with `npx expo install <package>`,** never `npm install <package>`, so versions match the
  SDK. Prefer Expo's own modules, and keep new dependencies to a minimum.
- **Design system:** all UI follows [`docs/design-system.md`](docs/design-system.md). Use the tokens in
  `src/constants/theme.ts` and the components in `src/components/ui.tsx`. Don't hard-code colours, font sizes
  or radii. No gradients, glass effects or decorative animation.
- **Navigation:** screens live in `src/app/` (Expo Router); everything else goes outside it.
- **Text in two languages:** every string the user sees goes in `src/i18n/strings.ts`, in both English and
  Nepali. If you can't write the Nepali, add the English and say so in the pull request.
- **Money is integer paisa.** Never store or add amounts as floating-point rupees. Use the helpers in
  `src/lib/money.ts`.
- **Database:** the schema upgrades through numbered migrations in `src/db/migrations.ts`. Never edit a
  migration that has shipped. Append a new one. Check that backups (`src/lib/backup.ts`) still restore.
- **Privacy:** the app makes no network requests and has no analytics or accounts. Changes that send data
  off the phone won't be accepted.
- **Tests:** logic in `src/lib/` has unit tests in `src/lib/__tests__/`. Add or update tests for parser,
  money, date and validation changes, especially for new bank SMS formats.

## Pull requests

1. Fork the repository and create a branch from `main` (for example `fix/nabil-sms-balance`).
2. Keep each pull request to one change, with a clear title.
3. In the description, say what changed and why, and how you tested it (checks, Expo Go, or a phone build).
   Include screenshots for UI changes, in light and dark mode if they differ.
4. Make sure the checks pass. Pull requests from forks build with a debug signing key; that's expected.

A maintainer reviews every pull request before it's merged into `main`. Only maintainers publish releases.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
