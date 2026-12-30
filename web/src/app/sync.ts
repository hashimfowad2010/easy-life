// Optional online parts, all off unless a Firebase web config was supplied at build time (see cloud/firebase.ts):
// - anonymous impact counts: ONLY if the user opted in, and only events created after opting in (ImpactUploader)
// - feedback: sent anonymously when the user presses Send; kept and retried if offline (FeedbackRepository)
// - community prices: only with the user's consent; store name + area, never a location (ShoppingRepository)
// Never sent: bills, readings, messages, transactions, names, numbers.
import { Masker } from '../core/ai/masker'
import { CommunityPrices } from '../core/shopping/priceMath'
import { nowLdt, type LDT } from '../core/time'
import { ensureSignedIn, firebaseConfigured, firestore, isOnline } from '../cloud/firebase'
import { ImpactEvents, logImpact, recordError, roundImpact } from '../data/repo'
import { act, getState } from '../data/store'
import type { PendingFeedback, PriceReport, Store } from '../data/types'

export const HELPED_KEYS = ['electricity', 'bills', 'budget', 'documents', 'shopping', 'other'] as const

/** Naive local time -> a real Date, cut to the hour (impact times are never more precise than that). */
function toHourDate(t: LDT): Date {
  const d = new Date(t)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours())
}

export async function uploadImpact(): Promise<number> {
  const p = getState().prefs
  if (!p.impactOptIn || p.impactOptInAt == null || !firebaseConfigured || !isOnline()) return 0
  const optInAt = p.impactOptInAt
  const pending = getState().impact.filter((e) => !e.uploaded).slice(0, 200)
  // Events from before opting in are never sent; mark them done so they are not considered again.
  const skipped = new Set(pending.filter((e) => e.createdAt < optInAt).map((e) => e.id))
  const toSend = pending.filter((e) => e.createdAt >= optInAt)
  if (skipped.size) act((d) => d.impact.forEach((e) => { if (skipped.has(e.id)) e.uploaded = true }))
  if (!toSend.length) return 0
  const uid = await ensureSignedIn()
  if (!uid) return 0
  try {
    const db = await firestore()
    const { collection, doc, writeBatch, Timestamp } = await import('firebase/firestore')
    const batch = writeBatch(db)
    for (const e of toSend) {
      batch.set(doc(collection(db, 'impactEvents')), {
        anonId: uid,
        pilotCode: p.pilotCode ?? '',
        event: e.event,
        module: e.module.slice(0, 20),
        value: e.value == null ? null : roundImpact(e.value),
        detail: (e.detail ?? '').slice(0, 80),
        createdAt: Timestamp.fromDate(toHourDate(e.createdAt)),
      })
    }
    await batch.commit()
    const sent = new Set(toSend.map((e) => e.id))
    act((d) => d.impact.forEach((e) => { if (sent.has(e.id)) e.uploaded = true }))
    return toSend.length
  } catch (e) {
    act((d) => recordError(d, 'impact-upload', e))
    return 0
  }
}

async function uploadFeedback(a: PendingFeedback): Promise<boolean> {
  if (!firebaseConfigured || !isOnline()) return false
  const uid = await ensureSignedIn()
  if (!uid) return false
  try {
    const db = await firestore()
    const { addDoc, collection, serverTimestamp } = await import('firebase/firestore')
    const write = addDoc(collection(db, 'feedback'), {
      anonId: uid,
      pilotCode: getState().prefs.pilotCode ?? '',
      q1: a.usefulness,
      q2: a.helped,
      q3: a.changedSomething,
      comment: a.comment,
      lang: a.lang,
      createdAt: serverTimestamp(),
    })
    await Promise.race([write, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15_000))])
    return true
  } catch (e) {
    act((d) => recordError(d, 'feedback-upload', e))
    return false
  }
}

export type FeedbackResult = 'SENT' | 'SAVED_FOR_LATER' | 'SAVED_LOCAL_ONLY'

export async function submitFeedback(answer: PendingFeedback): Promise<FeedbackResult> {
  const clean: PendingFeedback = {
    usefulness: Math.min(5, Math.max(1, Math.round(answer.usefulness))),
    helped: [...new Set(answer.helped.filter((h) => (HELPED_KEYS as readonly string[]).includes(h)))],
    // Phone, CNIC and account numbers typed into the comment never leave the device.
    comment: Masker.forCloud(answer.comment.trim()).text.slice(0, 500),
    lang: answer.lang === 'ur' ? 'ur' : 'en',
    changedSomething: answer.changedSomething,
  }
  const detail = `helped=${clean.helped.join('+')};changed=${clean.changedSomething ? 'yes' : 'no'}`
  act((d) => {
    logImpact(d, ImpactEvents.FEEDBACK, 'app', clean.usefulness, detail.slice(0, 80))
    d.prefs.feedbackDone = true
  })
  if (!firebaseConfigured) return 'SAVED_LOCAL_ONLY'
  if (await uploadFeedback(clean)) return 'SENT'
  act((d) => { d.feedback = [clean] })
  return 'SAVED_FOR_LATER'
}

async function retryFeedback(): Promise<void> {
  const pending = getState().feedback[0]
  if (!pending) return
  if (await uploadFeedback(pending)) act((d) => { d.feedback = [] })
}

// ------------------------------------------------------------------ community prices

export async function uploadPrices(): Promise<number> {
  const d0 = getState()
  if (d0.prefs.communityPricesConsent !== true || !firebaseConfigured || !isOnline()) return 0
  const pending = d0.prices.filter((p) => p.isMine && !p.uploaded && !p.keepLocal && !p.isDemo)
  if (!pending.length) return 0
  const uid = await ensureSignedIn()
  if (!uid) return 0
  try {
    const db = await firestore()
    const { collection, doc, setDoc, writeBatch, serverTimestamp } = await import('firebase/firestore')
    const stores = new Map(d0.stores.map((s) => [s.id, s]))
    const remote = new Map<string, string>()
    for (const localId of new Set(pending.map((p) => p.storeId))) {
      const s = stores.get(localId)
      if (!s) continue
      const ref = doc(collection(db, 'stores'))
      await setDoc(ref, { name: s.name.slice(0, 60), area: (s.area ?? '').slice(0, 60), city: (s.city || 'Other').slice(0, 40), createdAt: serverTimestamp() })
      remote.set(localId, ref.id)
    }
    const batch = writeBatch(db)
    const sent: string[] = []
    for (const r of pending) {
      const storeId = remote.get(r.storeId)
      if (!storeId) continue
      batch.set(doc(collection(db, 'priceReports')), {
        storeId,
        itemKey: r.itemKey,
        itemName: r.itemName.slice(0, 60),
        pricePkr: r.pricePkr,
        packSize: r.packSize,
        unit: r.unit,
        reportedAt: serverTimestamp(),
        reporterAnonId: uid,
      })
      sent.push(r.id)
    }
    await batch.commit()
    act((d) => d.prices.forEach((p) => { if (sent.includes(p.id)) p.uploaded = true }))
    return sent.length
  } catch (e) {
    act((d) => recordError(d, 'price-upload', e))
    return 0
  }
}

/** Pull recent community reports for these items (Firestore `in` queries take up to 30 keys). */
export async function syncCommunity(keys: string[]): Promise<boolean> {
  if (!firebaseConfigured || !keys.length || !isOnline()) return false
  const uid = await ensureSignedIn()
  if (!uid) return false
  const city = getState().prefs.city
  try {
    const db = await firestore()
    const { collection, doc, getDoc, getDocs, limit, orderBy, query, where } = await import('firebase/firestore')
    // Newest first, with the reporter, before shops are matched up.
    const found: { reporter: string; r: PriceReport }[] = []
    const unique = [...new Set(keys)]
    for (let i = 0; i < unique.length; i += 30) {
      const snap = await getDocs(query(collection(db, 'priceReports'), where('itemKey', 'in', unique.slice(i, i + 30)), orderBy('reportedAt', 'desc'), limit(300)))
      snap.forEach((s) => {
        const x = s.data() as Record<string, unknown>
        const at = (x.reportedAt as { toDate?: () => Date } | undefined)?.toDate?.()
        if (!at || typeof x.storeId !== 'string' || typeof x.itemKey !== 'string' || typeof x.pricePkr !== 'number') return
        if (typeof x.reporterAnonId !== 'string') return
        const local = at.getTime() - at.getTimezoneOffset() * 60_000
        // This device's own reports are already here; prices older than 90 days say little about today.
        if (x.reporterAnonId === uid || !CommunityPrices.isFresh(local, nowLdt())) return
        found.push({ reporter: x.reporterAnonId, r: {
          id: s.id,
          storeId: x.storeId,
          itemKey: x.itemKey,
          itemName: typeof x.itemName === 'string' ? x.itemName : '',
          pricePkr: x.pricePkr,
          packSize: typeof x.packSize === 'number' ? x.packSize : 1,
          unit: typeof x.unit === 'string' ? x.unit : 'packet',
          reportedAt: local,
          isMine: false,
          uploaded: true,
          isDemo: false,
        } })
      })
    }
    const byRemote = new Map<string, Store>()
    for (const id of new Set(found.map((f) => f.r.storeId))) {
      const s = await getDoc(doc(db, 'stores', id))
      if (!s.exists()) continue
      const x = s.data() as Record<string, unknown>
      const name = typeof x.name === 'string' ? x.name : ''
      // Only shops in the user's own city.
      if (!name.trim() || String(x.city ?? '').toLowerCase() !== city.toLowerCase()) continue
      const area = typeof x.area === 'string' && x.area ? x.area : null
      byRemote.set(id, { id: CommunityPrices.storeId(name, area), name, area, city, isLocalOnly: false, isDemo: false })
    }
    const stores = [...byRemote.values()]
    const reports = new Map<string, PriceReport>()
    for (const { reporter, r } of found) {
      const store = byRemote.get(r.storeId)
      if (!store) continue
      const id = CommunityPrices.reportId(reporter, store.id, r.itemKey)
      if (!reports.has(id)) reports.set(id, { ...r, id, storeId: store.id })
    }
    act((d) => {
      for (const s of stores) {
        const i = d.stores.findIndex((x) => x.id === s.id)
        if (i >= 0) d.stores[i] = s
        else d.stores.push(s)
      }
      for (const r of reports.values()) {
        const i = d.prices.findIndex((x) => x.id === r.id)
        if (i >= 0) d.prices[i] = r
        else d.prices.push(r)
      }
    })
    return true
  } catch (e) {
    act((d) => recordError(d, 'price-sync', e))
    return false
  }
}

let lastSync = 0

/** On opening the site (at most every 10 minutes): send what the user agreed to send. */
export async function syncOnOpen(): Promise<void> {
  if (!firebaseConfigured || !isOnline()) return
  const now = Date.now()
  if (now - lastSync < 10 * 60_000) return
  lastSync = now
  await uploadImpact()
  await retryFeedback()
  await uploadPrices()
}
