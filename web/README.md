# Easy Life website · آسان زندگی

The whole Easy Life app as a website you can open in any modern browser and install like an app (PWA):
**https://hashimfowad2010.github.io/easy-life/**

Same five modules as the Android app (Bijli Guard, Bills, Budget, Urdu Helper, Smart Shopping), plus Today,
Scan, Settings, onboarding, demo mode, the impact report, feedback and the hidden developer tools. English and
Urdu (right-to-left, Nastaliq or Naskh), light/dark, six colour schemes, three text sizes.

## How it keeps the app's promises in a browser

| App | Website |
| --- | --- |
| Room + SQLCipher, key in Android Keystore | One AES-GCM encrypted record in IndexedDB; the key is a non-extractable WebCrypto key |
| ML Kit text recognition | tesseract.js, served from this site (`public/ocr/`, copied from `node_modules` by `scripts/copy-ocr.mjs`); photos never leave the device |
| ML Kit translation | The browser's built-in on-device Translator where it exists (Chrome on a computer); otherwise Smart AI with consent, or key details only |
| Text-to-speech / speech recognition | `speechSynthesis` / `SpeechRecognition` (the page says Chrome may send audio to Google) |
| Background alerts (WorkManager) | Websites can't run in the background: alerts are checked whenever the site is opened or shown, as a message and, if allowed, a system notification |
| Biometric lock for Budget | WebAuthn platform authenticator (fingerprint / face / PIN), 5 minutes idle |
| Share sheet → Easy Life | Web Share Target (installed on Android): the service worker keeps the shared text/photos only until the Share screen reads and deletes them |
| Reading SMS automatically | Not possible in a browser: bank messages are pasted or shared in; OTP/security messages are dropped before anything is stored |

Everything works offline after the first visit (service worker precache). Firebase parts (Smart AI with Gemini,
community prices, anonymous impact counts, feedback) switch on only when the site is built with a Firebase web config.

## Develop

```
npm ci
npm run dev        # http://localhost:5173 (copies the OCR engine into public/ocr first)
npm test           # parsers, limit engine, AI router, data layer
npm run lint
npm run build      # type-check + production build in dist/
```

The website reuses the Android app's bundled config, demo samples and test fixtures directly from
`../app/src/main/assets`, `../app/src/test/resources/fixtures` and `../ai-prompts`, so both always agree.
UI strings are generated from the app's Kotlin string tables (`npm run strings` → `src/i18n/appStrings.ts`);
website-only wording lives in `src/i18n/webStrings.ts` (it says "this device / this browser", never "this phone").

## Layout

```
src/core      pure logic ported from the app: limits + tariffs, parsers, budget, shopping maths, AI router + providers
src/data      types, defaults, demo data, repository functions, encrypted store
src/app       PWA, alerts, sync (Firebase), scan drafts, OCR hook, WebAuthn lock, files, share target
src/ui        theme, components, router (hash URLs), icons
src/screens   Today, Modules, Scan, Settings, Onboarding, Share and one folder per module
src/sw.ts     service worker (precache, OCR cache, share target, notification clicks)
```

## Deploy

`.github/workflows/pages.yml` builds and publishes on every push to `main` that touches the website.
Turn it on once: repository Settings → Pages → Source: **GitHub Actions**. Optional: add the repository secret
`FIREBASE_WEB_CONFIG` (the web app's `firebaseConfig` JSON) and add `hashimfowad2010.github.io` to Firebase
Authentication → Settings → Authorized domains.
