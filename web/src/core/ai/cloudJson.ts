// Parses and validates JSON from cloud providers (port of CloudJson.kt). Structural problems are failures (the
// router falls back); implausible values are cleared and listed in uncertainFields so the user checks them.
import { isLocalDate, isYearMonth } from '../time'
import {
  CLASSIFY_KINDS, type BillExtractResult, type ClassifyResult, type DocExplainResult, type ListNormalizeResult,
  type MeterReadResult, type ReceiptExtractResult, type SmsParseResult, type TranslateResult,
} from './schemas'
import type { TaskKey } from './tasks'

export interface Checked {
  value: unknown
  confidence: number
  uncertainFields: string[]
}

export function extractObject(raw: string): string | null {
  const s = raw.trim().replace(/^﻿/, '')
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  return start < 0 || end <= start ? null : s.slice(start, end + 1)
}

const clamp = (v: unknown) => (typeof v !== 'number' || Number.isNaN(v) ? 0 : Math.min(1, Math.max(0, v)))
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export function decode(task: TaskKey, raw: string | null | undefined): Checked | { error: string } {
  if (!raw || !raw.trim()) return { error: 'empty reply' }
  const obj = extractObject(raw)
  if (!obj) return { error: 'no JSON object' }
  let v: Record<string, unknown>
  try {
    v = JSON.parse(obj)
  } catch (e) {
    return { error: String(e).slice(0, 160) }
  }
  return validate(task, v)
}

function isoDate(value: unknown, field: string, extra: string[]): string | null {
  if (value == null) return null
  if (typeof value === 'string' && isLocalDate(value)) return value
  extra.push(field)
  return null
}

export function validate(task: TaskKey, v: Record<string, unknown>): Checked | { error: string } {
  const extra: string[] = []
  let value: unknown
  let confidence = clamp(v.confidence)
  let uncertain = arr<string>(v.uncertainFields).filter((x) => typeof x === 'string')
  switch (task) {
    case 'classify_image': {
      const kind = str(v.kind)
      if (!kind || !(CLASSIFY_KINDS as readonly string[]).includes(kind)) return { error: `unknown kind ${kind}` }
      value = { kind, alternatives: arr<string>(v.alternatives).filter((a) => (CLASSIFY_KINDS as readonly string[]).includes(a)), confidence } satisfies ClassifyResult
      break
    }
    case 'meter_read': {
      let reading = num(v.reading)
      if (reading != null && (reading < 0 || reading >= 10_000_000)) {
        extra.push('reading')
        reading = null
        confidence = 0
      }
      value = { reading, digitsSeen: str(v.digitsSeen) ?? '', unit: str(v.unit) ?? 'kWh', confidence, issues: arr<string>(v.issues), uncertainFields: uncertain, candidates: arr<number>(v.candidates).filter((x) => typeof x === 'number') } satisfies MeterReadResult
      break
    }
    case 'bill_extract':
      value = validateBill(v, extra)
      confidence = (value as BillExtractResult).confidence
      break
    case 'receipt_extract': {
      const total = num(v.total)
      if (total != null && total < 0) extra.push('total')
      value = {
        storeName: str(v.storeName), storeArea: str(v.storeArea), date: isoDate(v.date, 'date', extra),
        items: arr<Record<string, unknown>>(v.items).filter((i) => str(i.name)?.trim() && (num(i.lineTotal) ?? 0) >= 0).map((i) => ({
          name: String(i.name), qty: num(i.qty) ?? 1, packSize: num(i.packSize), unit: str(i.unit), lineTotal: num(i.lineTotal), unitPrice: num(i.unitPrice),
        })),
        total: total != null && total >= 0 ? total : null, confidence, uncertainFields: uncertain,
      } satisfies ReceiptExtractResult
      break
    }
    case 'sms_parse': {
      const isTransaction = v.isTransaction === true
      const amount = num(v.amount)
      if (isTransaction && (amount == null || amount <= 0)) extra.push('amount')
      const dir = str(v.direction)?.toLowerCase()
      const direction = dir === 'debit' || dir === 'credit' ? dir : null
      if (isTransaction && direction == null) extra.push('direction')
      value = { ...(v as object), isTransaction, kind: str(v.kind), amount, direction, confidence, uncertainFields: uncertain } satisfies SmsParseResult
      break
    }
    case 'translate': {
      const text = str(v.text)
      if (!text || !text.trim()) return { error: 'empty translation' }
      value = { text, notes: arr<string>(v.notes), confidence } satisfies TranslateResult
      uncertain = []
      break
    }
    case 'doc_explain':
      value = {
        docType: str(v.docType) ?? 'other',
        summaryUr: arr<string>(v.summaryUr).map(String),
        summaryEn: arr<string>(v.summaryEn).map(String),
        actions: arr<Record<string, unknown>>(v.actions).map((a) => ({ textUr: String(a.textUr ?? ''), dueDate: isoDate(a.dueDate, 'actions.dueDate', extra), amount: num(a.amount), textEn: str(a.textEn) })),
        keyDetails: arr<Record<string, unknown>>(v.keyDetails).map((k) => ({ labelUr: String(k.labelUr ?? ''), value: String(k.value ?? ''), labelEn: str(k.labelEn), kind: str(k.kind) })),
        confidence,
      } satisfies DocExplainResult
      uncertain = []
      break
    case 'list_normalize':
      value = {
        items: arr<Record<string, unknown>>(v.items).filter((i) => str(i.nameEn)?.trim()).map((i) => ({
          nameEn: String(i.nameEn), nameUr: String(i.nameUr ?? i.nameEn), itemKey: String(i.itemKey ?? ''), qty: (num(i.qty) ?? 0) > 0 ? num(i.qty)! : 1,
          unit: str(i.unit), brandPref: str(i.brandPref), category: String(i.category ?? 'other'), rawText: str(i.rawText), recognized: i.recognized !== false,
        })),
        confidence,
      } satisfies ListNormalizeResult
      uncertain = []
      break
    case 'weekly_summary':
      value = { linesEn: arr<string>(v.linesEn), linesUr: arr<string>(v.linesUr), confidence }
      uncertain = []
      break
  }
  const penalty = extra.length ? 0.7 : 1
  return { value, confidence: clamp(confidence * penalty), uncertainFields: [...new Set([...uncertain, ...extra])] }
}

function validateBill(b: Record<string, unknown>, extra: string[]): BillExtractResult {
  const money = (v: unknown, name: string) => {
    const n = num(v)
    if (n == null) return null
    if (n >= 0 && n <= 5_000_000) return n
    extra.push(name)
    return null
  }
  const u = num(b.unitsConsumed)
  const units = u != null && u >= 0 && u <= 100_000 ? Math.round(u) : null
  if (u != null && units == null) extra.push('unitsConsumed')
  const bm = str(b.billingMonth)
  if (bm != null && !isYearMonth(bm)) extra.push('billingMonth')
  const status = str(b.consumerStatusPrinted)
  const r: BillExtractResult = {
    billType: str(b.billType) ?? 'other',
    provider: str(b.provider),
    referenceNo: str(b.referenceNo),
    billingMonth: bm != null && isYearMonth(bm) ? bm : null,
    issueDate: isoDate(b.issueDate, 'issueDate', extra),
    dueDate: isoDate(b.dueDate, 'dueDate', extra),
    readingDate: isoDate(b.readingDate, 'readingDate', extra),
    amountWithinDue: money(b.amountWithinDue, 'amountWithinDue'),
    amountAfterDue: money(b.amountAfterDue, 'amountAfterDue'),
    unitsConsumed: units,
    previousReading: num(b.previousReading),
    presentReading: num(b.presentReading),
    consumerStatusPrinted: status && ['protected', 'non_protected', 'unknown'].includes(status) ? status : 'unknown',
    history: arr<Record<string, unknown>>(b.history)
      .filter((h) => typeof h.month === 'string' && isYearMonth(h.month) && (num(h.units) ?? 0) >= 0 && (num(h.units) ?? 0) <= 100_000)
      .map((h) => ({ month: String(h.month), units: num(h.units), amount: num(h.amount) })),
    confidence: clamp(b.confidence),
    uncertainFields: arr<string>(b.uncertainFields),
  }
  if (r.previousReading != null && r.presentReading != null && units != null && r.presentReading - r.previousReading !== units && r.presentReading >= r.previousReading) {
    // Could be a multiplying factor; ask the user to check rather than guess.
    extra.push('unitsConsumed', 'presentReading', 'previousReading')
  }
  if (r.amountWithinDue != null && r.amountAfterDue != null && r.amountAfterDue < r.amountWithinDue) extra.push('amountAfterDue')
  if (r.dueDate && r.issueDate && r.dueDate < r.issueDate) {
    extra.push('dueDate', 'issueDate')
    r.confidence *= 0.8
  }
  return r
}
