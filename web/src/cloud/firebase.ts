// Optional Firebase connection (community prices, Smart AI via Gemini, opt-in impact counts, feedback).
// The website works fully without it. The config is public web config injected at build time from the
// GitHub secret FIREBASE_WEB_CONFIG (VITE_FIREBASE_CONFIG); it is not a password. Firebase loads only when used.
import type { FirebaseApp } from 'firebase/app'
import type { Firestore } from 'firebase/firestore'

interface WebConfig {
  apiKey: string
  authDomain?: string
  projectId: string
  appId: string
  [k: string]: unknown
}

function readConfig(): WebConfig | null {
  const raw = import.meta.env.VITE_FIREBASE_CONFIG as string | undefined
  if (!raw || !raw.trim()) return null
  try {
    // Accept plain JSON or the JS object literal the Firebase console shows.
    const json = raw.trim().replace(/^[^{]*/, '').replace(/;?\s*$/, '').replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":').replace(/'/g, '"').replace(/,\s*}/g, '}')
    const c = JSON.parse(json) as WebConfig
    return c.apiKey && c.projectId && c.appId ? c : null
  } catch {
    return null
  }
}

const config = readConfig()

export const firebaseConfigured = config != null
export const firebaseOptions = config

let appPromise: Promise<FirebaseApp> | null = null

export function firebaseApp(): Promise<FirebaseApp> {
  if (!config) return Promise.reject(new Error('Firebase not connected in this build'))
  appPromise ??= import('firebase/app').then(({ initializeApp }) => initializeApp(config))
  return appPromise
}

/** Anonymous sign-in (no name, email or phone). Returns the anonymous id, or null if offline/not configured. */
export async function ensureSignedIn(): Promise<string | null> {
  if (!config || !navigator.onLine) return null
  try {
    const app = await firebaseApp()
    const { getAuth, signInAnonymously } = await import('firebase/auth')
    const auth = getAuth(app)
    if (auth.currentUser) return auth.currentUser.uid
    const cred = await signInAnonymously(auth)
    return cred.user.uid
  } catch (e) {
    console.warn('Easy Life: anonymous sign-in failed', e)
    return null
  }
}

export async function firestore(): Promise<Firestore> {
  const app = await firebaseApp()
  const { getFirestore } = await import('firebase/firestore')
  return getFirestore(app)
}

export const isOnline = () => typeof navigator === 'undefined' || navigator.onLine
