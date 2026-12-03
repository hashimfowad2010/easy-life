/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __BUILD_TIME__: string

interface ImportMetaEnv {
  /** Public Firebase web config (JSON), from the GitHub secret FIREBASE_WEB_CONFIG. Optional. */
  readonly VITE_FIREBASE_CONFIG?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
