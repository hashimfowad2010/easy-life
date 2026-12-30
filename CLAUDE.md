# Easy Life — conventions for Claude Code (and humans)

## Build and test
- **No local Android build.** Push to GitHub; Actions builds. Check runs with `gh run list -L 3`, `gh run watch <id>`, `gh run view <id> --log-failed`. A red build is never "done".
- Two build variants (flavor dimension `distribution`): **`standard`** = `EasyLife.apk`, no SMS/notification-listener/accessibility (Google Play Protect blocks sideloaded apps that ask; CI fails if the standard APK declares them), bank SMS are pasted or shared in; **`withSms`** = `EasyLife-with-SMS.apk`, adds `src/withSms/AndroidManifest.xml` (READ/RECEIVE_SMS, SmsReceiver, WalletNotificationListener). Check `BuildConfig.SMS_AUTO_READ` in UI.
- CI (`.github/workflows/ci.yml`): `./gradlew testStandardDebugUnitTest assembleStandardDebug assembleWithSmsDebug lintStandardDebug lintWithSmsDebug` + Cloud Functions `npm ci && npm run build && npm test`.
- Release (`.github/workflows/release.yml`): push a tag `vA.B.C` → signed APKs on a GitHub Release (`EasyLife.apk` = standard, `EasyLife-with-SMS.apk`, plus versioned copies). `versionCode = A*1_000_000 + B*1_000 + C`.
- Release notes: `release-notes/<tag>.md` (must contain "What to test on your phone").
- Toolchain: AGP 9.4 (built-in Kotlin — no `kotlin-android` plugin), Kotlin 2.4, KSP 2.3, Gradle 9.8, JDK 21 in CI, compile/target SDK 37, minSdk 26.

## Website (`web/`)
- The whole app as a PWA: React 19 + TypeScript 7 + Vite 8, vite-plugin-pwa (`src/sw.ts`), deployed by `.github/workflows/pages.yml` to https://hashimfowad2010.github.io/easy-life/. CI job `web`: `npm ci && npm run lint && npm test && npm run build` in `web/`.
- Pure logic in `web/src/core` mirrors the Kotlin `core/*` (same fixtures, tested with Vitest). Change both when a rule changes.
- Strings: `src/i18n/appStrings.ts` is generated from the Kotlin tables (`npm run strings`; don't hand-edit). Website-only wording goes in `src/i18n/webStrings.ts` (`SWeb`) and says "this device / this browser", never "this phone".
- Same product rules as below (Txt everywhere, Fmt digits, SourceChip/DemoChip, confirm screens, masking, just-in-time permissions, no secrets). Data: one AES-GCM record in IndexedDB with a non-extractable key. Shared text/photos (share target) are deleted as soon as they are read.
- Firebase is optional at build time (`VITE_FIREBASE_CONFIG` from the `FIREBASE_WEB_CONFIG` secret).

## Code layout (package-by-feature, one Gradle module)
```
com.easylife.app
├─ core/ai         AiRouter, providers (ON_DEVICE, GEMINI_FREE, CLAUDE, MOCK), task schemas, Masker, CloudJson, Provenance
├─ core/ocr        OcrDocument (pure), ML Kit OcrEngine
├─ core/parse      pure on-device parsers: Bill, MeterReading, Receipt, Sms, ShoppingList (+GroceryDictionary), DocInsights, ImageClassifier
├─ core/limits     Shared Limit Engine, tariffs, protected status, appliance advisor, MeterDashboard (all pure, unit-tested)
├─ core/data       Room+SQLCipher (db/), DataStore prefs, repositories, DataManager (export/delete)
├─ core/cloud      FirebaseGateway, Remote Config (AppConfig + parser)
├─ core/i18n       Txt (en+ur), Fmt (numbers/dates/Rs, bidi isolates), LanguageManager, string tables (S*)
├─ core/designsystem theme, typography (Nastaliq/Naskh), components, charts, pickers
├─ core/scan       ScanDraftStore, document scanner launchers, ScanKind routing
├─ core/notify     channels, Notifier, AlertEngine, workers
├─ core/impact     ImpactTracker, ImpactUploader
├─ core/devtools   ErrorLog, Parser Lab, SMS Lab, error report, router view
├─ feature/*       onboarding, today, modules, limits, bills, budget, urdu, shopping, settings, scan
└─ navigation      type-safe routes, root scaffold, bottom bar
```

## Rules that are product requirements
- **All UI text is a `Txt(en, ur)`** in `core/i18n/*Strings.kt`; use `.t()` in Compose. No hard-coded user-visible strings.
- Numbers: always Western digits via `Fmt`. In Urdu text, wrap numeric runs with `Fmt.ltr(..., lang)`.
- Every AI result shows its `Provenance` (`SourceChip`). Demo rows have `isDemo = true` and show `DemoChip`.
- Every extracted number goes through a confirm screen; uncertain fields are highlighted (`ConfirmField(uncertain = true)`).
- Text is masked (`Masker.forCloud`; the free Gemini tier gets `Masker.forFreeTier`, which also hides names and addresses) before any cloud call; images are redacted (`CloudImagePreparer`, `hidePersonal` for Gemini). SMS/budget tasks are `sensitive` and never go to `GEMINI_FREE` (router-enforced and tested).
- Permissions are requested just-in-time with a reason; every flow has a "type it instead" path.
- Never commit secrets: no keystore, passwords, `google-services.json`, real bills/SMS. `test-data/` is gitignored.
- Don't write raw invisible Unicode in source; use `Char(0x2066)` style.
- Kotlin block comments nest: never write `/*` inside a KDoc (e.g. a glob like `*.json`).
- Database: `app/schemas` is committed and CI fails if it changes. Any entity change = bump `AppDatabase.version` + a migration (prefer `AutoMigration`) so installed phones keep their data. Never use destructive fallback. Migrations live in `core/data/db/Migrations.kt` and are tested in `DataSafetyTest`.

## Tests
- Pure logic lives in `core/limits`, `core/parse`, `core/ai` and is unit-tested in `app/src/test`.
- Fixtures (all fictional) in `app/src/test/resources/fixtures/`. Demo samples (copies) in `app/src/main/assets/demo/`.

## Remote Config keys (bundled defaults in `app/src/main/assets/config/` and `assets/ai/prompts.json`)
`tariffs`, `ai_routing`, `gemini_enabled` (true: Smart AI = Gemini free tier via Firebase AI Logic, users opt in, 18+), `gemini_model`, `gemini_daily_limit` (per phone), `claude_enabled` (false: optional paid path, needs Blaze), `claude_models`, `ai_prompts`, `retailers`, `feature_flags`.
Prompts live in `/ai-prompts` and are bundled by the Gradle task `bundleAiPrompts`.
