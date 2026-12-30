// "Lock Budget with fingerprint / PIN" on the web: the device's own screen lock through WebAuthn
// (a platform authenticator with user verification). Nothing leaves the device; no server checks the result,
// so like the app's biometric gate it guards the screen, while the data itself stays encrypted at rest.

const b64 = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function lockSupported(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  } catch {
    return false
  }
}

/** Creates a device credential; returns its id to keep in prefs, or null if the user cancelled. */
export async function enrolLock(lang: 'en' | 'ur'): Promise<string | null> {
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Easy Life' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'easy-life-budget', displayName: lang === 'ur' ? 'آسان زندگی بجٹ' : 'Easy Life Budget' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null
    return cred ? b64(cred.rawId) : null
  } catch {
    return null
  }
}

export async function verifyLock(credentialId: string): Promise<boolean> {
  try {
    const got = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: unb64(credentialId) }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })
    return got != null
  } catch {
    return false
  }
}

let unlockedUntil = 0
/** Stay unlocked for 5 minutes, or until the page is reloaded. */
export const isUnlocked = () => Date.now() < unlockedUntil
export const markUnlocked = () => { unlockedUntil = Date.now() + 5 * 60_000 }

/** Budget numbers shown outside Budget (Today, Modules) stay hidden while it is locked. */
export const budgetHidden = (p: { budgetLock: boolean; budgetLockCredential: string | null }) => p.budgetLock && p.budgetLockCredential != null && !isUnlocked()

/** Ask for the screen lock if Budget is locked now. True = go ahead. */
export async function passBudgetLock(p: { budgetLock: boolean; budgetLockCredential: string | null }): Promise<boolean> {
  if (!budgetHidden(p)) return true
  // Nothing to check against in this browser: don't lock people out of their own data.
  const ok = !(await lockSupported()) || (await verifyLock(p.budgetLockCredential!))
  if (ok) markUnlocked()
  return ok
}
