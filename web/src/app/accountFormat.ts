// The account's data is stored in the app's own backup format (its database tables). These functions turn the
// website's data into that and back, so one login works in both. Pure: no browser or network.
import type { AppData } from '../data/types'
import type { LDT } from '../core/time'

type Row = Record<string, unknown>
export type Tables = Record<string, Row[]>

interface Shape { key: keyof AppData; dates?: string[]; times?: string[]; flags?: string[]; lists?: string[] }

const SHAPES: Record<string, Shape> = {
  accounts: { key: 'accounts', times: ['createdAt'] },
  appliances: { key: 'appliances' },
  bills: { key: 'bills', dates: ['issueDate', 'dueDate', 'readingDate'], times: ['paidAt', 'createdAt'], lists: ['uncertainFields'] },
  categories: { key: 'categories', flags: ['isCustom'] },
  category_rules: { key: 'categoryRules', times: ['createdAt'] },
  custom_limit_entries: { key: 'customEntries', times: ['at'] },
  custom_limits: { key: 'customLimits', dates: ['periodStart'], times: ['createdAt'] },
  exclusion_rules: { key: 'exclusionRules', times: ['createdAt'], flags: ['paused'] },
  meter_readings: { key: 'readings', times: ['takenAt'] },
  meters: { key: 'meters', dates: ['cycleStartDate', 'expectedReadingDate'], times: ['createdAt'], flags: ['limitCustom', 'sharedByFamily'] },
  price_reports: { key: 'prices', times: ['reportedAt'], flags: ['isMine', 'uploaded'] },
  reminders: { key: 'reminders', dates: ['date'], times: ['createdAt'], flags: ['done'] },
  review_items: { key: 'reviews', times: ['createdAt'], flags: ['resolved'] },
  saved_documents: { key: 'documents', times: ['createdAt'] },
  shopping_items: { key: 'items', times: ['manualPriceAt'], flags: ['checked'] },
  shopping_lists: { key: 'lists', times: ['createdAt', 'updatedAt'] },
  stores: { key: 'stores', flags: ['isLocalOnly'] },
  transactions: { key: 'transactions', times: ['timestamp', 'createdAt'], flags: ['excluded', 'isRefund', 'categoryConfirmed'] },
  usage_months: { key: 'usage' },
}

const DAY = 86_400_000
const toDay = (s: unknown) => (typeof s === 'string' ? Date.parse(`${s}T00:00:00Z`) / DAY : null)
const fromDay = (n: unknown) => (typeof n === 'number' ? new Date(n * DAY).toISOString().slice(0, 10) : null)
/** The website keeps wall-clock times; the app keeps real moments. */
const toEpoch = (l: unknown) => {
  if (typeof l !== 'number') return null
  const d = new Date(l)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()).getTime()
}
const fromEpoch = (e: unknown): LDT | null => (typeof e === 'number' ? e - new Date(e).getTimezoneOffset() * 60_000 : null)

/** The app's own icon and colour for its built-in categories. */
const APP_CATEGORY: Record<string, [string, number]> = {
  groceries: ['ShoppingBasket', 0xff2e7d32],
  food: ['Restaurant', 0xffef6c00],
  transport: ['LocalGasStation', 0xff1565c0],
  bills: ['ReceiptLong', 0xff6a1b9a],
  mobile: ['PhoneAndroid', 0xff00838f],
  education: ['School', 0xff283593],
  health: ['LocalHospital', 0xffc62828],
  shopping: ['ShoppingBag', 0xffad1457],
  family: ['CardGiftcard', 0xff8d6e63],
  charity: ['VolunteerActivism', 0xff558b2f],
  rent: ['Home', 0xff5d4037],
  transfers: ['SwapHoriz', 0xff546e7a],
  cash: ['LocalAtm', 0xff757575],
  income: ['Savings', 0xff2e7d32],
  other: ['Category', 0xff9e9e9e],
}

export function toTables(d: AppData): Tables {
  const out: Tables = {}
  for (const name of Object.keys(SHAPES).sort()) {
    const s = SHAPES[name]
    const rows = (d[s.key] as unknown as Row[]).filter((r) => r.isDemo !== true && (name !== 'price_reports' || r.isMine === true))
    out[name] = rows.map((r) => {
      const o: Row = { ...r }
      if ('isDemo' in o) o.isDemo = 0
      for (const k of s.dates ?? []) o[k] = toDay(o[k])
      for (const k of s.times ?? []) o[k] = toEpoch(o[k])
      for (const k of s.flags ?? []) if (k in o) o[k] = o[k] === true || o[k] === 1 ? 1 : 0
      for (const k of s.lists ?? []) o[k] = JSON.stringify(o[k] ?? [])
      // The website works in rupees only; the app stores the currency with each payment.
      if (name === 'transactions') o.currency ??= 'PKR'
      if (name === 'review_items') o.payload = null
      if (name === 'price_reports') {
        if (o.keepLocal === true) o.uploaded = 1
        delete o.keepLocal
      }
      if (name === 'categories') {
        const app = APP_CATEGORY[String(o.key)] ?? [o.appIcon ?? 'Category', o.appColor ?? 0xff607d8b]
        ;[o.icon, o.color] = app
        delete o.appIcon
        delete o.appColor
      }
      return o
    })
  }
  // Tables only the app uses (which bank senders are allowed) travel through untouched.
  for (const [k, v] of Object.entries(d.carry ?? {})) if (!(k in out)) out[k] = v as Row[]
  return out
}

export function fromTables(tables: Tables, now: AppData): AppData {
  const next = { ...now, carry: {} } as AppData
  let max = 0
  for (const [name, rows] of Object.entries(tables)) {
    const s = SHAPES[name]
    if (!s) {
      next.carry![name] = rows
      continue
    }
    const mapped = rows.map((r) => {
      const o: Row = { ...r }
      if ('isDemo' in o) o.isDemo = o.isDemo === 1 || o.isDemo === true
      for (const k of s.dates ?? []) o[k] = fromDay(o[k])
      for (const k of s.times ?? []) o[k] = fromEpoch(o[k])
      for (const k of s.flags ?? []) if (k in o) o[k] = o[k] === 1 || o[k] === true
      for (const k of s.lists ?? []) o[k] = typeof o[k] === 'string' && o[k] ? JSON.parse(o[k] as string) : []
      if (name === 'categories') {
        const mine = now.categories.find((c) => c.key === o.key && !c.isCustom)
        o.appIcon = o.icon
        o.appColor = o.color
        o.icon = mine?.icon ?? 'other'
        o.color = mine?.color ?? '#607D8B'
      }
      if (typeof o.id === 'number') max = Math.max(max, o.id)
      return o
    })
    ;(next as unknown as Record<string, unknown>)[s.key] = mapped
  }
  next.nextId = Math.max(now.nextId, max + 1)
  next.prefs = { ...now.prefs, demoMode: false, selectedMeterId: null, activeShoppingListId: null, notified: [] }
  return next
}

const USER_TABLES = ['meters', 'bills', 'transactions', 'shopping_lists', 'saved_documents', 'accounts', 'custom_limits', 'appliances']
export const isEmpty = (t: Tables) => USER_TABLES.every((k) => !t[k]?.length)

export type SyncStep = 'NOTHING' | 'UPLOAD' | 'DOWNLOAD' | 'ASK'

/** Never replaces data on either side that the other has not seen, without asking (same as AccountCrypto.kt). */
export function syncStep(remoteRev: number, lastRev: number, localChanged: boolean, localEmpty: boolean): SyncStep {
  if (remoteRev === 0) return 'UPLOAD'
  if (remoteRev === lastRev) return localChanged ? 'UPLOAD' : 'NOTHING'
  return localEmpty || !localChanged ? 'DOWNLOAD' : 'ASK'
}

// ------------------------------------------------------------------ one password, two secrets (see AccountCrypto.kt)

export const cleanEmail = (e: string) => e.trim().toLowerCase()
const b64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const enc = new TextEncoder()

export async function derive(email: string, password: string): Promise<{ login: string; raw: Uint8Array<ArrayBuffer> }> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`easylife:${cleanEmail(email)}`), iterations: 310_000 }, base, 512))
  return { login: b64(bits.slice(0, 32)), raw: bits.slice(32, 64) }
}

/** Not extractable: the site can use the key, but no script can read it out. */
export const importKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])

const pipe = async (b: Uint8Array<ArrayBuffer>, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t)).arrayBuffer())

export async function seal(key: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await pipe(enc.encode(text), new CompressionStream('gzip'))))
  const all = new Uint8Array(12 + body.length)
  all.set(iv)
  all.set(body, 12)
  return b64(all)
}

export async function open(key: CryptoKey, sealed: string): Promise<string> {
  const all = unb64(sealed)
  const zipped = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12)))
  return new TextDecoder().decode(await pipe(zipped, new DecompressionStream('gzip')))
}

export async function hashOf(t: Tables): Promise<string> {
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(t)))))
}
