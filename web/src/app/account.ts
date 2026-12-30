// Optional account: the same data on every device, locked with the user's password before it is uploaded.
// Its own Firebase session ("account"), so anonymous price reports and impact counts are never tied to the email.
import type { Auth } from 'firebase/auth'
import type { DocumentReference } from 'firebase/firestore'
import { useSyncExternalStore } from 'react'
import { firebaseConfigured, firebaseOptions } from '../cloud/firebase'
import { recordError } from '../data/repo'
import { act, flush, getAccountKey, getState, replaceState, setAccountKey } from '../data/store'
import { cleanEmail, derive, fromTables, hashOf, importKey, isEmpty, open, seal, syncStep, toTables, type Tables } from './accountFormat'

export type AccountError = 'LOGIN' | 'EXISTS' | 'INPUT' | 'OFFLINE' | 'OFF' | 'OTHER'
export interface AccountState { email: string | null; busy: boolean; conflict: boolean; synced: boolean; error: AccountError | null }

let state: AccountState = { email: null, busy: false, conflict: false, synced: false, error: null }
const listeners = new Set<() => void>()
const put = (p: Partial<AccountState>) => { state = { ...state, ...p }; listeners.forEach((l) => l()) }
export const useAccount = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => state)

let authPromise: Promise<Auth> | null = null
function session(): Promise<Auth> {
  authPromise ??= (async () => {
    const { initializeApp } = await import('firebase/app')
    const { getAuth } = await import('firebase/auth')
    const auth = getAuth(initializeApp(firebaseOptions!, 'account'))
    await auth.authStateReady()
    return auth
  })()
  return authPromise
}

async function docOf(auth: Auth): Promise<DocumentReference> {
  const { doc, getFirestore } = await import('firebase/firestore')
  return doc(getFirestore(auth.app), 'accounts', auth.currentUser!.uid)
}

const mark = (rev: number, hash: string) => act((d) => { d.prefs.accountRev = rev; d.prefs.accountHash = hash })

async function step(auth: Auth, keepDevice: boolean | null): Promise<void> {
  const key = await getAccountKey()
  if (!key) return signOutHere(auth)
  const { getDocFromServer, serverTimestamp, setDoc } = await import('firebase/firestore')
  const ref = await docOf(auth)
  const snap = await getDocFromServer(ref)
  const rev = snap.exists() ? Number(snap.data().rev) : 0
  const tables = toTables(getState())
  const hash = await hashOf(tables)
  const { accountRev = 0, accountHash = '' } = getState().prefs
  const todo = keepDevice == null ? syncStep(rev, accountRev, hash !== accountHash, isEmpty(tables)) : keepDevice ? 'UPLOAD' : 'DOWNLOAD'
  if (todo === 'ASK') return put({ conflict: true })
  if (todo === 'UPLOAD') {
    const data = await seal(key, JSON.stringify({ app: 'Easy Life', schema: 2, tables }))
    if (data.length >= 1_000_000) throw new Error('account data too large')
    await setDoc(ref, { v: 1, rev: rev + 1, data, from: 'web', updatedAt: serverTimestamp() })
    mark(rev + 1, hash)
  } else if (todo === 'DOWNLOAD') {
    const file = JSON.parse(await open(key, String(snap.data()?.data))) as { app?: string; tables?: Tables }
    if (file.app !== 'Easy Life' || !file.tables) throw new Error('not account data')
    replaceState(fromTables(file.tables, getState()))
    mark(rev, await hashOf(toTables(getState())))
  }
  await flush()
  put({ conflict: false, synced: true })
}

async function signOutHere(auth: Auth) {
  const { signOut } = await import('firebase/auth')
  await signOut(auth)
  await setAccountKey(null)
  mark(0, '')
  put({ email: null, conflict: false, synced: false })
}

let queue: Promise<void> = Promise.resolve()
function run(job: (auth: Auth) => Promise<void>): Promise<void> {
  if (!firebaseConfigured) { put({ error: 'OFF' }); return Promise.resolve() }
  queue = queue.then(async () => {
    put({ busy: true, error: null, synced: false })
    try {
      const auth = await session()
      await job(auth)
      put({ email: auth.currentUser?.email ?? null })
    } catch (e) {
      const code = String((e as { code?: string }).code ?? '')
      act((d) => recordError(d, 'account', e))
      put({
        error: /network|unavailable/.test(code) || !navigator.onLine ? 'OFFLINE'
          : /email-already/.test(code) ? 'EXISTS'
            : /invalid-credential|wrong-password|user-not-found|user-disabled|invalid-email/.test(code) ? 'LOGIN'
              : /operation-not-allowed|configuration-not-found|permission-denied/.test(code) ? 'OFF' : 'OTHER',
      })
    } finally {
      put({ busy: false })
    }
  })
  return queue
}

export function logIn(email: string, password: string, create: boolean): Promise<void> {
  const address = cleanEmail(email)
  if (!/^\S+@\S+\.\S+$/.test(address) || password.length < 8) { put({ error: 'INPUT' }); return Promise.resolve() }
  return run(async (auth) => {
    const { createUserWithEmailAndPassword, signInWithEmailAndPassword } = await import('firebase/auth')
    const s = await derive(address, password)
    await (create ? createUserWithEmailAndPassword : signInWithEmailAndPassword)(auth, address, s.login)
    await setAccountKey(await importKey(s.raw))
    mark(0, '')
    put({ email: address })
    await step(auth, null)
  })
}

export const syncNow = (keepDevice: boolean | null = null) => run(async (a) => { if (a.currentUser) await step(a, keepDevice) })
export const logOut = () => run(signOutHere)
export const deleteAccount = () => run(async (a) => {
  if (!a.currentUser) return
  const { deleteDoc } = await import('firebase/firestore')
  const user = a.currentUser
  await deleteDoc(await docOf(a))
  await (await import('firebase/auth')).deleteUser(user)
  await signOutHere(a)
})

/** When the site is opened, comes back to the front, or is left: only if someone has logged in on this browser. */
export async function syncAccountQuietly(): Promise<void> {
  if (!firebaseConfigured || !navigator.onLine || state.busy || !(await getAccountKey().catch(() => null))) return
  await syncNow()
}
