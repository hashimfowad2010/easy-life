// The one place the website keeps data: this browser's IndexedDB, encrypted with AES-GCM.
// The key is created in the browser as non-extractable (no script can read it out, it is never uploaded) and lives
// next to the data in IndexedDB. Nothing here talks to a server.
import { produce } from 'immer'
import { useSyncExternalStore } from 'react'
import { emptyData, migrate } from './defaults'
import type { AppData } from './types'

const DB_NAME = 'easy-life'
const STORE = 'kv'
const DATA_KEY = 'data'
const CRYPTO_KEY = 'key'
const ACCOUNT_KEY = 'account-key'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const req = run(tx.objectStore(STORE))
        tx.oncomplete = () => {
          resolve(req.result as T)
          db.close()
        }
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }),
  )
}

async function getKey(): Promise<CryptoKey> {
  const existing = await idb<CryptoKey | undefined>('readonly', (s) => s.get(CRYPTO_KEY))
  if (existing) return existing
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  await idb('readwrite', (s) => s.put(key, CRYPTO_KEY))
  return key
}

/** The account's data key: usable by this site, but not readable by any script. */
export const getAccountKey = () => idb<CryptoKey | undefined>('readonly', (s) => s.get(ACCOUNT_KEY))
export const setAccountKey = (k: CryptoKey | null) => idb<unknown>('readwrite', (s) => (k ? s.put(k, ACCOUNT_KEY) : s.delete(ACCOUNT_KEY)))

interface Sealed {
  iv: Uint8Array
  data: ArrayBuffer
}

async function seal(value: AppData): Promise<Sealed> {
  const key = await getKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)))
  return { iv, data }
}

async function unseal(s: Sealed): Promise<AppData> {
  const key = await getKey()
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv as Uint8Array<ArrayBuffer> }, key, s.data)
  return migrate(JSON.parse(new TextDecoder().decode(plain)) as Partial<AppData>)
}

// ------------------------------------------------------------------ in-memory state + subscribers

let state: AppData = emptyData()
let loaded = false
let storageOk = true
const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | null = null
let saving: Promise<void> = Promise.resolve()

function emit() {
  for (const l of listeners) l()
}

export async function loadStore(): Promise<{ ok: boolean }> {
  try {
    const sealed = await idb<Sealed | undefined>('readonly', (s) => s.get(DATA_KEY))
    state = sealed ? await unseal(sealed) : emptyData()
    // Ask the browser not to clear our data when space runs low (best effort).
    navigator.storage?.persist?.().catch(() => undefined)
  } catch (e) {
    console.error('Easy Life: could not open saved data', e)
    storageOk = false
    state = emptyData()
  }
  loaded = true
  emit()
  return { ok: storageOk }
}

export const isStorageOk = () => storageOk

function scheduleSave() {
  if (!storageOk) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 250)
}

export function flush(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!storageOk || !loaded) return saving
  const snapshot = state
  saving = saving
    .then(() => seal(snapshot))
    .then((sealed) => idb('readwrite', (s) => s.put(sealed, DATA_KEY)))
    .then(() => undefined)
    .catch((e) => console.error('Easy Life: save failed', e))
  return saving
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush()
  })
  window.addEventListener('pagehide', () => void flush())
}

export const getState = () => state

/** Change the data. `fn` gets a draft it may change in place; the result is saved (encrypted) shortly after. */
export function act<R>(fn: (d: AppData) => R): R {
  let out!: R
  state = produce(state, (draft) => {
    out = fn(draft as AppData)
  })
  emit()
  scheduleSave()
  return out
}

/** Account sync: put another device's data in place of this one's. */
export function replaceState(next: AppData): void {
  state = migrate(next)
  emit()
  scheduleSave()
}

export function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useData(): AppData {
  return useSyncExternalStore(subscribe, getState, getState)
}

export function useSelect<T>(sel: (d: AppData) => T): T {
  const d = useData()
  return sel(d)
}

/** "Export all my data": everything as JSON (the encryption key is never included). */
export function exportJson(): string {
  const d = state
  return JSON.stringify(
    {
      app: 'Easy Life (website)',
      version: __APP_VERSION__,
      exportedAt: new Date().toISOString(),
      note: 'Your own data from this browser. Keep it private: it can contain bills and bank messages.',
      data: d,
    },
    null,
    2,
  )
}

/** Restore a file made by exportJson (replaces everything in this browser). False if it is not an Easy Life backup. */
export function importJson(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as { app?: unknown; data?: Partial<AppData> }
    const raw = parsed?.data
    if (typeof parsed?.app !== 'string' || !parsed.app.startsWith('Easy Life') || !raw || typeof raw !== 'object' || raw.v !== 1 || !raw.prefs) return false
    const next = migrate(raw)
    if (!Array.isArray(next.bills) || !Array.isArray(next.transactions) || typeof next.nextId !== 'number') return false
    state = next
    emit()
    scheduleSave()
    return true
  } catch {
    return false
  }
}

/** "Delete all my data": wipes the database (and the key) in this browser. */
export async function deleteEverything(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer)
  await saving
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
  try {
    localStorage.clear()
    sessionStorage.clear()
    const names = await caches.keys()
    await Promise.all(names.filter((n) => n.startsWith('easy-life-share')).map((n) => caches.delete(n)))
  } catch {
    // ignore
  }
  state = emptyData()
  emit()
}

/** For tests and the dev tools: replace the state without saving. */
export function setStateForTests(d: AppData) {
  state = d
  loaded = true
  emit()
}
