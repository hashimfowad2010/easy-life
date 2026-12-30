// Data actions. Ports of the app's repositories (LimitsRepository, BillsRepository, BudgetRepository,
// ShoppingRepository, DocumentDao uses). Each takes the app state (an immer draft) and changes it in place,
// so they are pure enough to unit-test without a browser.
import type { BillExtractResult, ListItemResult } from '../core/ai/schemas'
import { Masker } from '../core/ai/masker'
import {
  Exclusions, Pairing, PastedSms, bankById, bankForSender, categorize, dedupeKey, isDuplicate, matchBill, parseCsvStatement,
  type ExclusionRule, type RuleField, type Tx,
} from '../core/budget/budgetCore'
import { CommunityPrices, lineCost } from '../core/shopping/priceMath'
import { isSecurityMessage, parseSms } from '../core/parse/smsParser'
import { addDays, atTime, cmp, isLocalDate, isYearMonth, ldtDate, nowLdt, todayLd, ymAdd, type LDT, type LocalDate, type YearMonth } from '../core/time'
import { Fmt } from '../i18n/fmt'
import type { Lang } from '../i18n/txt'
import type {
  AppData, Bill, ImpactEvent, Meter, Provenance, ReviewItem, ShoppingItem, Transaction,
} from './types'

export const newId = (d: AppData) => d.nextId++

// ------------------------------------------------------------------ impact & alerts bookkeeping

export const ImpactEvents = {
  LIMIT_WARNING_SHOWN: 'limit_warning_shown',
  ACTION_AFTER_WARNING: 'action_after_warning',
  CYCLE_UNDER_AFTER_WARNING: 'cycle_under_limit_after_warning',
  BILL_REMINDER_SHOWN: 'bill_reminder_shown',
  BILL_PAID_BEFORE_DUE: 'bill_paid_before_due',
  LATE_FEE_AVOIDED: 'late_fee_avoided_rs',
  DOC_READ: 'document_read',
  DOC_TRANSLATED: 'document_translated',
  SHOPPING_COMPARED: 'shopping_compared',
  SHOPPING_SAVINGS: 'shopping_savings_rs',
  TX_EXCLUDED: 'transaction_excluded',
  AI_RESULT: 'ai_result',
  AI_CORRECTED: 'ai_corrected',
  SCAN_DONE: 'scan_done',
  METER_READING: 'meter_reading_added',
  APP_OPEN: 'app_open',
  FEEDBACK: 'feedback_given',
} as const

/** Values leave the device rounded: money to Rs 10, others to whole numbers. */
export const roundImpact = (v: number) => (v >= 100 ? Math.round(v / 10) * 10 : Math.round(v))

export function logImpact(d: AppData, event: string, module: string, value: number | null = null, detail: string | null = null): void {
  const e: ImpactEvent = { id: newId(d), event, module, value: value == null ? null : roundImpact(value), detail, createdAt: nowLdt(), uploaded: false }
  d.impact.push(e)
  if (d.impact.length > 5000) d.impact.splice(0, d.impact.length - 5000)
}

/** True the first time a key is seen (alerts are never repeated). */
export function markNotifiedOnce(d: AppData, key: string): boolean {
  if (d.prefs.notified.includes(key)) return false
  d.prefs.notified.push(key)
  if (d.prefs.notified.length > 500) d.prefs.notified.splice(0, d.prefs.notified.length - 500)
  return true
}

export function recordError(d: AppData, where: string, err: unknown): void {
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
  d.errors.push({ at: nowLdt(), where, message: Masker.forCloud(message).text.slice(0, 500) })
  if (d.errors.length > 100) d.errors.splice(0, d.errors.length - 100)
}

// ------------------------------------------------------------------ meters (Bijli Guard)

export function newMeter(init: Partial<Meter> = {}): Meter {
  return {
    id: 0, name: 'Home', provider: 'LESCO', referenceNo: null, limitUnits: 200, safetyBuffer: 5, cycleStartDate: null,
    cycleStartReading: null, expectedReadingDate: null, categoryOverride: 'AUTO', billingModeOverride: null,
    calibrationMultiplier: null, meterDigits: 5, photoReminderDays: 3, isDemo: false, createdAt: nowLdt(), ...init,
  }
}

export function saveMeter(d: AppData, meter: Meter): number {
  if (meter.id === 0) {
    const m = { ...meter, id: newId(d) }
    d.meters.push(m)
    d.prefs.selectedMeterId = m.id
    return m.id
  }
  const i = d.meters.findIndex((m) => m.id === meter.id)
  if (i >= 0) d.meters[i] = meter
  return meter.id
}

export function deleteMeter(d: AppData, id: number): void {
  d.meters = d.meters.filter((m) => m.id !== id)
  d.readings = d.readings.filter((r) => r.meterId !== id)
  d.usage = d.usage.filter((u) => u.meterId !== id)
  if (d.prefs.selectedMeterId === id) d.prefs.selectedMeterId = d.meters[0]?.id ?? null
}

export function addReading(d: AppData, meterId: number, value: number, at: LDT, source: Provenance, confidence: number | null, isDemo = false): number {
  const id = newId(d)
  d.readings.push({ id, meterId, takenAt: at, reading: value, source, confidence, note: null, isDemo })
  if (!isDemo) logImpact(d, ImpactEvents.METER_READING, 'limits')
  return id
}

export const deleteReading = (d: AppData, id: number) => { d.readings = d.readings.filter((r) => r.id !== id) }

/** A reference number as digits only: "11 11234 0001234 U" and "11112340001234" are the same meter. */
const refKey = (ref: string | null | undefined): string | null => {
  const s = (ref ?? '').toUpperCase()
  return s.replace(/\D/g, '') || s.replace(/\s/g, '') || null
}
/** Both are known and they differ: another meter, or another child's fee voucher. */
export const differentRef = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const [x, y] = [refKey(a), refKey(b)]
  return x != null && y != null && x !== y
}

function upsertUsage(d: AppData, rows: AppData['usage']): void {
  for (const r of rows) {
    const i = d.usage.findIndex((u) => u.meterId === r.meterId && u.month === r.month)
    if (i >= 0) d.usage[i] = r
    else d.usage.push(r)
  }
}

/**
 * An electricity bill starts a new cycle: last official reading + date, expected next reading ~1 month later,
 * and the bill's 12-month history. Creates the meter if this is the first bill.
 */
export function applyElectricityBill(
  d: AppData,
  a: {
    provider: string | null; referenceNo: string | null; readingDate: LocalDate | null; presentReading: number | null
    billingMonth: YearMonth | null; unitsConsumed: number | null; amount: number | null
    history: [YearMonth, number, number | null][]; source: Provenance; isDemo?: boolean
  },
): number {
  const isDemo = a.isDemo ?? false
  // Demo data never touches a real meter, and real bills never attach to a demo meter.
  const sameKind = d.meters.filter((m) => m.isDemo === isDemo)
  // Same reference; else a meter whose reference is not known yet. A different reference is a second meter.
  const ref = refKey(a.referenceNo)
  const existing = (ref ? sameKind.find((m) => refKey(m.referenceNo) === ref) : undefined) ?? sameKind.find((m) => !differentRef(m.referenceNo, a.referenceNo))
  const base = existing ?? newMeter({ name: sameKind.length ? `Home ${sameKind.length + 1}` : 'Home', provider: a.provider ?? 'LESCO', referenceNo: a.referenceNo, isDemo })
  const newer = a.readingDate != null && (base.cycleStartDate == null || !(a.readingDate < base.cycleStartDate))
  if (existing && newer && !isDemo && a.unitsConsumed != null) logCycleOutcome(d, existing, a.unitsConsumed)
  const next = a.readingDate ? ymAdd(a.readingDate.slice(0, 7), 1) : null
  const expected = a.readingDate && next ? clampDay(next, Number(a.readingDate.slice(8, 10))) : null
  const updated: Meter = {
    ...base,
    provider: a.provider ?? base.provider,
    referenceNo: a.referenceNo ?? base.referenceNo,
    cycleStartDate: newer ? a.readingDate : base.cycleStartDate,
    // A new cycle without a reading waits for one; last month's reading would count two months as one.
    cycleStartReading: newer ? (a.presentReading ?? (a.readingDate === base.cycleStartDate ? base.cycleStartReading : null)) : base.cycleStartReading,
    expectedReadingDate: newer ? expected : base.expectedReadingDate,
  }
  const id = saveMeter(d, updated)
  const months = a.history.map(([month, units, amount]) => ({ meterId: id, month, units, amount, source: a.source, isDemo }))
  if (a.billingMonth && a.unitsConsumed != null) months.push({ meterId: id, month: a.billingMonth, units: a.unitsConsumed, amount: a.amount, source: a.source, isDemo })
  upsertUsage(d, months)
  return id
}

/** LocalDate.plusMonths(1): same day of month, clamped to the month's length. */
function clampDay(ym: YearMonth, day: number): LocalDate {
  const [y, m] = ym.split('-').map(Number)
  const len = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${ym}-${String(Math.min(day, len)).padStart(2, '0')}`
}

/** If Bijli Guard warned during the cycle that just closed and it still ended under the limit, count it once. */
function logCycleOutcome(d: AppData, meter: Meter, units: number): void {
  const prefix = `limit:${meter.id}:${meter.cycleStartDate ?? ''}`
  const warned = d.prefs.notified.some((k) => k.startsWith(prefix))
  if (warned && units <= meter.limitUnits && markNotifiedOnce(d, `cycle-under:${meter.id}:${meter.cycleStartDate}`)) {
    logImpact(d, ImpactEvents.CYCLE_UNDER_AFTER_WARNING, 'limits', units)
  }
}

// custom limits
export function addCustomEntry(d: AppData, limitId: number, value: number, note: string | null, at: LDT = nowLdt()): void {
  d.customEntries.push({ id: newId(d), limitId, at, value, note })
}

export function deleteCustomLimit(d: AppData, id: number): void {
  d.customLimits = d.customLimits.filter((l) => l.id !== id)
  d.customEntries = d.customEntries.filter((e) => e.limitId !== id)
}

// ------------------------------------------------------------------ bills

export type BillState = 'UPCOMING' | 'DUE_SOON' | 'OVERDUE' | 'PAID'

export function billState(b: Bill, today: LocalDate = todayLd()): BillState {
  if (b.status === 'PAID') return 'PAID'
  if (b.dueDate == null) return 'UPCOMING'
  if (b.dueDate < today) return 'OVERDUE'
  if (!(b.dueDate > addDays(today, 5))) return 'DUE_SOON'
  return 'UPCOMING'
}

/** Late fee = amount after due date - amount within due date (when both are known). */
export const lateFee = (b: Pick<Bill, 'amountWithinDue' | 'amountAfterDue'>) =>
  b.amountWithinDue != null && b.amountAfterDue != null && b.amountAfterDue > b.amountWithinDue ? b.amountAfterDue - b.amountWithinDue : null

const dateOrNull = (s: string | null | undefined): LocalDate | null => (s && isLocalDate(s) ? s : null)

/**
 * Save a confirmed bill. Electricity bills also update the meter in Bijli Guard (new cycle + history).
 * If the same provider+month already exists it is updated instead of duplicated.
 */
export function saveConfirmedBill(d: AppData, x: BillExtractResult, source: Provenance, ocrText: string | null, isDemo = false): number {
  const month = x.billingMonth && isYearMonth(x.billingMonth) ? x.billingMonth : null
  let meterId: number | null = null
  if (x.billType === 'electricity') {
    meterId = applyElectricityBill(d, {
      provider: x.provider, referenceNo: x.referenceNo, readingDate: dateOrNull(x.readingDate), presentReading: x.presentReading,
      billingMonth: month, unitsConsumed: x.unitsConsumed, amount: x.amountWithinDue,
      history: x.history.flatMap((h) => (isYearMonth(h.month) && h.units != null ? [[h.month, h.units, h.amount] as [YearMonth, number, number | null]] : [])),
      source, isDemo,
    })
  }
  const entity: Bill = {
    id: 0, billType: x.billType, provider: x.provider, referenceNo: x.referenceNo, billingMonth: month,
    issueDate: dateOrNull(x.issueDate), dueDate: dateOrNull(x.dueDate), readingDate: dateOrNull(x.readingDate),
    amountWithinDue: x.amountWithinDue, amountAfterDue: x.amountAfterDue, unitsConsumed: x.unitsConsumed,
    previousReading: x.previousReading, presentReading: x.presentReading, consumerStatusPrinted: x.consumerStatusPrinted,
    status: 'UNPAID', paidAt: null, paidVia: null, paidTransactionId: null, source, confidence: x.confidence,
    uncertainFields: [...x.uncertainFields], ocrText: ocrText ? Masker.forSharing(ocrText).text : null, meterId, notes: null,
    isDemo, createdAt: nowLdt(),
  }
  const existing = d.bills.find((b) => b.billType === entity.billType && b.provider === entity.provider && entity.billingMonth != null && b.billingMonth === entity.billingMonth && b.isDemo === isDemo && !differentRef(b.referenceNo, entity.referenceNo))
  if (existing) {
    Object.assign(existing, { ...entity, id: existing.id, status: existing.status, paidAt: existing.paidAt, paidVia: existing.paidVia, paidTransactionId: existing.paidTransactionId, createdAt: existing.createdAt })
    return existing.id
  }
  entity.id = newId(d)
  d.bills.push(entity)
  return entity.id
}

export function markPaid(d: AppData, id: number, via: 'MANUAL' | 'SMS' = 'MANUAL', transactionId: number | null = null): void {
  const b = d.bills.find((x) => x.id === id)
  if (!b) return
  Object.assign(b, { status: 'PAID', paidAt: nowLdt(), paidVia: via, paidTransactionId: transactionId })
  if (b.dueDate != null && !(todayLd() > b.dueDate) && !b.isDemo) {
    logImpact(d, ImpactEvents.BILL_PAID_BEFORE_DUE, 'bills')
    const fee = lateFee(b)
    if (fee != null) logImpact(d, ImpactEvents.LATE_FEE_AVOIDED, 'bills', fee)
  }
}

export function markUnpaid(d: AppData, id: number): void {
  const b = d.bills.find((x) => x.id === id)
  if (b) Object.assign(b, { status: 'UNPAID', paidAt: null, paidVia: null, paidTransactionId: null })
}

export const deleteBill = (d: AppData, id: number) => { d.bills = d.bills.filter((b) => b.id !== id) }

// ------------------------------------------------------------------ budget

export const toTx = (t: Transaction): Tx => ({
  id: t.id, at: t.timestamp, amount: t.amount, debit: t.direction === 'DEBIT', counterparty: t.counterparty, merchant: t.merchant,
  channel: t.channel.toLowerCase(), accountId: t.accountId, category: t.category, excluded: t.excluded, isRefund: t.isRefund, referenceId: t.referenceId,
})

export const toRule = (r: AppData['exclusionRules'][number]): ExclusionRule => ({ id: r.id, field: r.field, value: r.value, paused: r.paused })

export function addAccount(d: AppData, bankId: string, nickname: string, last4: string | null, isDemo = false): number {
  const digits = (last4 ?? '').replace(/\D/g, '').slice(-4)
  const id = newId(d)
  d.accounts.push({ id, bankId, nickname: nickname.trim() || bankById(bankId).nameEn, last4: digits || null, isDemo, createdAt: nowLdt() })
  return id
}

export function deleteAccount(d: AppData, id: number): void {
  d.accounts = d.accounts.filter((a) => a.id !== id)
}

function accountFor(d: AppData, bankId: string | null) {
  return bankId ? d.accounts.find((a) => a.bankId === bankId) ?? null : null
}

export type IngestResult = 'DISCARDED_SECURITY' | 'PROMO' | 'SAVED' | 'DUPLICATE' | 'REVIEW'

/**
 * Bank/wallet message pipeline: OTP/security filter (discarded, nothing stored) -> parse on this device ->
 * de-duplicate -> category + exclusion rules -> save -> suggestions. On the website every message is one the user
 * pasted or shared, so there is no sender allow-list step.
 */
export function ingestMessage(d: AppData, sender: string, body: string, receivedAt: LDT, channel = 'PASTE', isDemo = false): IngestResult {
  // 1. OTP / security messages: discarded before anything else, never stored.
  if (isSecurityMessage(body)) return 'DISCARDED_SECURITY'
  if (d.rawMessages.some((r) => r.sender === sender && r.body === body && r.receivedAt === receivedAt)) return 'DUPLICATE'
  const keepRaw = d.prefs.keepRawSms
  // 2. Parse on this device (bank messages never go to the free Gemini tier).
  const outcome = parseSms(sender, body, receivedAt)
  const parsed = outcome.result
  const rawId = keepRaw ? newId(d) : null
  if (rawId != null) d.rawMessages.push({ id: rawId, sender, body, receivedAt, channel, status: 'PENDING', transactionId: null, templateId: null, isDemo })
  const setRaw = (status: string, transactionId: number | null = null, templateId: string | null = null) => {
    const r = rawId != null ? d.rawMessages.find((x) => x.id === rawId) : undefined
    if (r) Object.assign(r, { status, transactionId, templateId })
  }
  if (parsed == null || !parsed.isTransaction) {
    const status = parsed?.kind === 'promo' || outcome.kind === 'PROMO' ? 'PROMO' : 'REVIEW'
    setRaw(status)
    if (status === 'REVIEW') {
      addReview(d, { kind: 'SMS', refId: rawId, title: sender, payload: keepRaw ? body.slice(0, 300) : null, reason: 'unknown_format', isDemo })
      return 'REVIEW'
    }
    return 'PROMO'
  }
  if (parsed.amount == null) {
    setRaw('REVIEW')
    addReview(d, { kind: 'SMS', refId: rawId, title: sender, payload: keepRaw ? body.slice(0, 300) : null, reason: 'unknown_format', isDemo })
    return 'REVIEW'
  }
  const amount = parsed.amount
  const at = parsed.timestamp ? parseIsoLocal(parsed.timestamp) ?? receivedAt : receivedAt
  const debit = parsed.direction !== 'credit'
  const account = accountFor(d, bankForSender(sender)?.id ?? null)
  // 3. De-duplicate (re-pasted messages, the same alert from SMS and an app notification).
  const key = dedupeKey(amount, debit, at, parsed.referenceId)
  const candidate: Tx = {
    id: 0, at, amount, debit, counterparty: parsed.counterparty ?? null, merchant: parsed.merchant ?? null, channel: parsed.channel ?? 'other',
    accountId: account?.id ?? null, category: 'other', excluded: false, isRefund: parsed.isRefund === true, referenceId: parsed.referenceId ?? null,
  }
  const similar = d.transactions.filter((t) => Math.abs(t.amount - amount) < 0.01 && t.direction === (debit ? 'DEBIT' : 'CREDIT') && Math.abs(t.timestamp - at) <= 600_000)
  // Without a reference the key is only amount + 5 minutes, so the closer look in isDuplicate decides.
  if ((key.startsWith('ref:') && d.transactions.some((t) => t.dedupeKey === key)) || similar.some((t) => isDuplicate(toTx(t), candidate))) {
    setRaw('DUPLICATE')
    return 'DUPLICATE'
  }
  const txId = saveTransaction(d, candidate, {
    origin: channel, source: 'ON_DEVICE',
    accountLabel: account ? account.nickname + (account.last4 ? ` ··${account.last4}` : '') : null,
    rawRef: rawId, dedupeKey: key, balanceAfter: parsed.balanceAfter ?? null, isDemo,
  })
  setRaw('PARSED', txId, parsed.templateId ?? outcome.templateId ?? null)
  if (parsed.confidence < 0.6 || (parsed.uncertainFields ?? []).includes('direction')) {
    addReview(d, { kind: 'TRANSACTION', refId: txId, title: sender, reason: 'low_confidence', isDemo })
    return 'REVIEW'
  }
  return 'SAVED'
}

function parseIsoLocal(s: string): LDT | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(s)
  if (!m) return null
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0))
}

export interface PasteSummary {
  added: number
  toReview: number
  securityDiscarded: number
  duplicates: number
  notTransactions: number
}

/** Bank or wallet messages the user pasted or shared (one or many, separated by a blank line). */
export function ingestPasted(d: AppData, text: string, receivedAt: LDT = nowLdt(), channel = 'PASTE'): PasteSummary {
  const s: PasteSummary = { added: 0, toReview: 0, securityDiscarded: 0, duplicates: 0, notTransactions: 0 }
  for (const body of PastedSms.split(text)) {
    const sender = PastedSms.senderFor(body)
    switch (ingestMessage(d, sender, body, receivedAt, channel)) {
      case 'SAVED': s.added++; break
      case 'REVIEW': s.toReview++; break
      case 'DISCARDED_SECURITY': s.securityDiscarded++; break
      case 'DUPLICATE': s.duplicates++; break
      default: s.notTransactions++
    }
  }
  return s
}

export const pasteTotal = (s: PasteSummary) => s.added + s.toReview + s.securityDiscarded + s.duplicates + s.notTransactions

/** Categorise, apply exclusion rules, save, then look for bill payments / transfers / refunds. */
export function saveTransaction(
  d: AppData,
  tx: Tx,
  o: { origin: string; source: Provenance; accountLabel?: string | null; rawRef?: number | null; dedupeKey?: string | null; balanceAfter?: number | null; notes?: string | null; isDemo?: boolean; category?: string | null },
): number {
  const catRules = d.categoryRules.map((r) => ({ field: r.field, pattern: r.pattern, category: r.category }))
  const cat = o.category ?? categorize(tx, catRules)
  const rule = Exclusions.ruleFor(d.exclusionRules.map(toRule), { ...tx, category: cat })
  const id = newId(d)
  d.transactions.push({
    id, timestamp: tx.at, amount: tx.amount, direction: tx.debit ? 'DEBIT' : 'CREDIT', counterparty: tx.counterparty, merchant: tx.merchant,
    channel: tx.channel.toUpperCase(), accountLabel: o.accountLabel ?? null, accountId: tx.accountId, category: cat, origin: o.origin,
    source: o.source, excluded: rule != null, excludeReason: rule ? 'RULE' : null, ruleId: rule?.id ?? null, notes: o.notes ?? null,
    rawRef: o.rawRef ?? null, referenceId: tx.referenceId ?? null, balanceAfter: o.balanceAfter ?? null, isRefund: tx.isRefund ?? false,
    dedupeKey: o.dedupeKey ?? null, categoryConfirmed: false, isDemo: o.isDemo ?? false, createdAt: nowLdt(),
  })
  suggestFor(d, id, o.isDemo ?? false)
  return id
}

function reviewExists(d: AppData, kind: string, refId: number | null, refId2: number | null) {
  return d.reviews.some((r) => r.kind === kind && r.refId === refId && r.refId2 === refId2)
}

export function addReview(d: AppData, r: Partial<ReviewItem> & Pick<ReviewItem, 'kind' | 'title' | 'reason'>): void {
  d.reviews.push({ id: newId(d), refId: null, refId2: null, payload: null, resolved: false, isDemo: false, createdAt: nowLdt(), ...r })
}

function suggestFor(d: AppData, txId: number, isDemo: boolean): void {
  const t = d.transactions.find((x) => x.id === txId)
  if (!t) return
  const tx = toTx(t)
  // Bill auto-match (asks once).
  const open = d.bills.filter((b) => b.status === 'UNPAID').map((b) => ({ id: b.id, provider: b.provider, billType: b.billType, issueDate: b.issueDate, amountWithin: b.amountWithinDue, amountAfter: b.amountAfterDue }))
  const billId = matchBill(tx, open, todayLd())
  if (billId != null && !reviewExists(d, 'BILL_PAYMENT_MATCH', txId, billId)) {
    addReview(d, { kind: 'BILL_PAYMENT_MATCH', refId: txId, refId2: billId, title: 'bill', reason: 'amount_match', isDemo })
  }
  // Self-transfers and refunds around this transaction.
  const from = tx.at - 61 * 86_400_000
  const to = tx.at + 86_400_000
  const window = d.transactions.filter((x) => x.timestamp >= from && x.timestamp < to).map(toTx)
  for (const p of [...Pairing.selfTransfers(window), ...Pairing.refunds(window)]) {
    if (p.debitId !== txId && p.creditId !== txId) continue
    if (!reviewExists(d, p.kind, p.debitId, p.creditId)) addReview(d, { kind: p.kind, refId: p.debitId, refId2: p.creditId, title: p.kind, reason: 'pair', isDemo })
  }
}

export function setExcluded(d: AppData, ids: number[], excluded: boolean, reason = 'USER'): void {
  for (const t of d.transactions) {
    if (!ids.includes(t.id)) continue
    t.excluded = excluded
    t.excludeReason = excluded ? reason : null
    t.ruleId = null
    if (excluded && !t.isDemo) logImpact(d, ImpactEvents.TX_EXCLUDED, 'budget')
  }
}

/** "Exclude similar…": a rule for the future, optionally applied to past transactions. Returns how many changed. */
export function createExclusionRule(d: AppData, field: RuleField, value: string, applyToPast: boolean): number {
  const id = newId(d)
  d.exclusionRules.push({ id, field, value: value.trim(), paused: false, isDemo: false, createdAt: nowLdt() })
  if (!applyToPast) return 0
  const rule: ExclusionRule = { id, field, value, paused: false }
  let n = 0
  for (const t of d.transactions) {
    if (!t.excluded && Exclusions.matches(rule, toTx(t))) {
      Object.assign(t, { excluded: true, excludeReason: 'RULE', ruleId: id })
      n++
    }
  }
  return n
}

export function setRulePaused(d: AppData, id: number, paused: boolean): void {
  const r = d.exclusionRules.find((x) => x.id === id)
  if (r) r.paused = paused
}

/** Deleting a rule brings back the transactions it had excluded. */
export function deleteExclusionRule(d: AppData, id: number): void {
  for (const t of d.transactions) if (t.ruleId === id || (t.excludeReason === 'RULE' && t.ruleId == null && matchesDeleted(d, id, t))) Object.assign(t, { excluded: false, excludeReason: null, ruleId: null })
  d.exclusionRules = d.exclusionRules.filter((r) => r.id !== id)
}

function matchesDeleted(d: AppData, id: number, t: Transaction) {
  const r = d.exclusionRules.find((x) => x.id === id)
  return r ? Exclusions.matches(toRule({ ...r, paused: false }), toTx(t)) : false
}

export const deleteCategoryRule = (d: AppData, id: number) => { d.categoryRules = d.categoryRules.filter((r) => r.id !== id) }

/** Changing a category; with `always`, it becomes a rule and re-sorts matching transactions. */
export function setCategory(d: AppData, txId: number, category: string, always: boolean): void {
  const t = d.transactions.find((x) => x.id === txId)
  if (!t) return
  t.category = category
  t.categoryConfirmed = true
  if (!always) return
  const [field, pattern] = t.merchant?.trim() ? (['MERCHANT', t.merchant] as const) : t.counterparty?.trim() ? (['COUNTERPARTY', t.counterparty] as const) : [null, null]
  if (!field || !pattern) return
  d.categoryRules.push({ id: newId(d), field, pattern, category, createdAt: nowLdt() })
  for (const x of d.transactions) {
    const v = field === 'MERCHANT' ? x.merchant : x.counterparty
    if (!x.categoryConfirmed && v?.toLowerCase() === pattern.toLowerCase()) x.category = category
  }
}

export const deleteTransaction = (d: AppData, id: number) => { d.transactions = d.transactions.filter((t) => t.id !== id) }

export function setBudget(d: AppData, key: string, amount: number | null): void {
  const c = d.categories.find((x) => x.key === key)
  if (c) c.monthlyBudget = amount != null && amount > 0 ? amount : null
}

export function resolveReview(d: AppData, id: number, accept: boolean): void {
  const item = d.reviews.find((r) => r.id === id)
  if (!item) return
  if (accept) {
    const ids = [item.refId, item.refId2].filter((x): x is number => x != null)
    if (item.kind === 'SELF_TRANSFER') setExcluded(d, ids, true, 'SELF_TRANSFER')
    else if (item.kind === 'REFUND') setExcluded(d, ids, true, 'REFUND')
    else if (item.kind === 'BILL_PAYMENT_MATCH' && item.refId2 != null) markPaid(d, item.refId2, 'SMS', item.refId)
  }
  item.resolved = true
}

export function importCsv(d: AppData, text: string): number {
  let n = 0
  for (const row of parseCsvStatement(text)) {
    const at = atTime(row.date, 12)
    const desc = row.description.slice(0, 40).trim() || null
    const tx: Tx = { id: 0, at, amount: row.amount, debit: row.debit, counterparty: desc, merchant: null, channel: 'other', accountId: null, category: 'other', excluded: false }
    const key = dedupeKey(row.amount, row.debit, at, row.description.slice(0, 30))
    if (d.transactions.some((t) => t.dedupeKey === key)) continue
    saveTransaction(d, tx, { origin: 'STATEMENT', source: 'IMPORTED', dedupeKey: key })
    n++
  }
  return n
}

export function addManualTransaction(d: AppData, a: { amount: number; debit: boolean; at: LDT; name: string | null; category: string | null; accountId: number | null; notes: string | null; origin?: string }): number {
  const tx: Tx = { id: 0, at: a.at, amount: a.amount, debit: a.debit, counterparty: null, merchant: a.name?.trim() || null, channel: 'cash', accountId: a.accountId, category: 'other', excluded: false }
  return saveTransaction(d, tx, { origin: a.origin ?? 'MANUAL', source: 'MANUAL', category: a.category, notes: a.notes })
}

export function purgeRawMessages(d: AppData): void {
  d.rawMessages = []
  for (const t of d.transactions) t.rawRef = null
}

// ------------------------------------------------------------------ shopping

export function createList(d: AppData, name: string, items: ListItemResult[], isDemo = false): number {
  const id = newId(d)
  d.lists.push({ id, name: name.trim() || 'List', isDemo, createdAt: nowLdt(), updatedAt: nowLdt() })
  addItems(d, id, items)
  d.prefs.activeShoppingListId = id
  return id
}

export function addItems(d: AppData, listId: number, items: ListItemResult[]): void {
  const existing = d.items.filter((i) => i.listId === listId).length
  items.forEach((r, i) => {
    d.items.push({
      id: newId(d), listId, itemKey: r.itemKey || null, nameEn: r.nameEn, nameUr: r.nameUr, rawText: r.rawText, qty: r.qty, unit: r.unit,
      brandPref: r.brandPref, category: r.category, priority: 1, checked: false, manualPrice: null, manualPriceSource: null, manualPriceAt: null,
      sortOrder: existing + i,
    })
  })
  const l = d.lists.find((x) => x.id === listId)
  if (l) l.updatedAt = nowLdt()
}

export function deleteList(d: AppData, id: number): void {
  d.lists = d.lists.filter((l) => l.id !== id)
  d.items = d.items.filter((i) => i.listId !== id)
  if (d.prefs.activeShoppingListId === id) d.prefs.activeShoppingListId = d.lists[0]?.id ?? null
}

export const deleteItem = (d: AppData, id: number) => { d.items = d.items.filter((i) => i.id !== id) }

/** "I found a price" on a retailer's site: kept on the item (scaled to what the list needs) and as a local price point. */
export function setManualPrice(d: AppData, itemId: number, price: number, retailer: string, packSize: number, unit: string): void {
  const item = d.items.find((i) => i.id === itemId)
  if (!item) return
  Object.assign(item, { manualPrice: lineCost(item.qty, item.unit, price, packSize, unit), manualPriceSource: retailer, manualPriceAt: nowLdt() })
  if (!item.itemKey) return
  const storeId = `online:${retailer}`
  if (!d.stores.some((s) => s.id === storeId)) d.stores.push({ id: storeId, name: retailer, area: 'online', city: 'online', isLocalOnly: true, isDemo: false })
  d.prices.push({ id: crypto.randomUUID(), storeId, itemKey: item.itemKey, itemName: item.nameEn, pricePkr: price, packSize, unit, reportedAt: nowLdt(), isMine: true, uploaded: true, isDemo: false })
}

export interface ObservedPrice {
  itemKey: string
  itemName: string
  pricePkr: number
  packSize: number
  unit: string
}

/** Prices from a receipt or shelf tag, saved on this device (shared only later, with consent). */
export function recordPrices(d: AppData, storeName: string, area: string | null, prices: ObservedPrice[], share = true, isDemo = false): number {
  const storeId = CommunityPrices.storeId(storeName, area)
  if (!d.stores.some((s) => s.id === storeId)) d.stores.push({ id: storeId, name: storeName.trim().slice(0, 60), area: area?.trim().slice(0, 60) || null, city: d.prefs.city, isLocalOnly: true, isDemo })
  for (const p of prices) {
    d.prices.push({ id: crypto.randomUUID(), storeId, itemKey: p.itemKey, itemName: p.itemName.slice(0, 60), pricePkr: p.pricePkr, packSize: p.packSize, unit: p.unit, reportedAt: nowLdt(), isMine: true, uploaded: false, keepLocal: !share || isDemo, isDemo })
  }
  return prices.length
}

/** List text for WhatsApp in Urdu or English. */
export function shareText(items: ShoppingItem[], lang: Lang, header: string): string {
  const lines = [header]
  for (const i of items.filter((x) => !x.checked)) {
    const name = lang === 'ur' ? i.nameUr : i.nameEn
    const qty = Fmt.smart(i.qty) + (i.unit ? ` ${i.unit}` : '')
    lines.push(`• ${name} — ${qty}${i.brandPref ? ` (${i.brandPref})` : ''}`)
  }
  return lines.join('\n') + '\n'
}

// ------------------------------------------------------------------ Urdu Helper documents and reminders

export function saveDocument(d: AppData, a: { title: string; docType: string; sourceText: string; translatedText: string | null; insightsJson: string | null; source: Provenance; isDemo?: boolean }): number {
  const id = newId(d)
  d.documents.push({ id, ...a, isDemo: a.isDemo ?? false, createdAt: nowLdt() })
  return id
}

export function deleteDocument(d: AppData, id: number): void {
  d.documents = d.documents.filter((x) => x.id !== id)
  for (const r of d.reminders) if (r.sourceDocId === id) r.sourceDocId = null
}

export function addReminder(d: AppData, title: string, date: LocalDate, sourceDocId: number | null = null, isDemo = false): number {
  const id = newId(d)
  d.reminders.push({ id, title: title.trim().slice(0, 120), date, sourceDocId, done: false, isDemo, createdAt: nowLdt() })
  return id
}

export function setReminderDone(d: AppData, id: number, done: boolean): void {
  const r = d.reminders.find((x) => x.id === id)
  if (r) r.done = done
}

export const deleteReminder = (d: AppData, id: number) => { d.reminders = d.reminders.filter((r) => r.id !== id) }

// ------------------------------------------------------------------ misc

/** Feedback is asked once the app has been in use for 3 days; "Later" waits another 3 days. Never during a demo. */
export function feedbackDue(d: AppData, now: LDT = nowLdt()): boolean {
  const p = d.prefs
  if (p.feedbackDone || p.demoMode || p.installedAt == null) return false
  const from = Math.max(p.installedAt, p.feedbackSnoozedAt ?? p.installedAt)
  return now >= from + 3 * 86_400_000
}

export function ensureInstallInfo(d: AppData): void {
  if (!d.prefs.anonId) d.prefs.anonId = crypto.randomUUID()
  if (d.prefs.installedAt == null) d.prefs.installedAt = nowLdt()
}

export const sortBy = <T>(xs: T[], key: (x: T) => string | number | null, desc = false) =>
  [...xs].sort((a, b) => {
    const ka = key(a)
    const kb = key(b)
    const c = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : cmp(String(ka ?? ''), String(kb ?? ''))
    return desc ? -c : c
  })

export { ldtDate }
