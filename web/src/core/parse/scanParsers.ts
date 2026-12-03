// Meter, receipt, image-classifier and document-insight parsers. Ports of MeterReadingParser.kt,
// ReceiptParser.kt, ImageClassifier.kt and DocInsights.kt.
import type { ClassifyResult, DocAction, DocExplainResult, KeyDetail, MeterReadResult, ReceiptExtractResult, ReceiptItem } from '../ai/schemas'
import { Fmt } from '../../i18n/fmt'
import type { LocalDate } from '../time'
import { detectBill } from './billParser'
import { Dates, Labels, Num, allMatches, escapeRe, g, rows as docRows, toNum, type OcrDocument } from './textTools'

// ------------------------------------------------------------------ meter

export interface MeterContext {
  previousReading?: number | null
  daysSincePrevious?: number | null
  meterDigits?: number | null
}

const badContext = ['NO', 'S/N', 'SR', 'SERIAL', 'TYPE', 'MODEL', 'CLASS', 'IMP', 'HZ', 'V ', 'VOLT', 'AMP', 'YEAR', 'MFG', 'IEC', 'REV']

export function parseMeter(doc: OcrDocument, ctx: MeterContext = {}): MeterReadResult {
  const heights = doc.lines.filter((l) => l.box).map((l) => l.box!.bottom - l.box!.top)
  const maxHeight = heights.length ? Math.max(...heights) : null
  type C = { digits: string; value: number; heightRatio: number; lineText: string; score: number; decimalDropped: boolean }
  const candidates: C[] = []
  for (const line of doc.lines) {
    const text = Num.fixDigitsInText(line.text)
    const heightRatio = maxHeight != null && line.box ? (line.box.bottom - line.box.top) / maxHeight : 0.5
    const joined = text.replace(/(?<!\d)(?:\d\s){3,6}\d(?!\d)/g, (s) => s.replace(/ /g, ''))
    for (const m of allMatches(/(?<![\d.,])\d{4,7}(?:\.\d)?(?![\d,])/, joined)) {
      const intPart = m[0].split('.')[0]
      candidates.push({ digits: intPart, value: Number(intPart), heightRatio, lineText: text.toUpperCase(), score: 0, decimalDropped: false })
    }
  }
  if (candidates.length === 0) {
    return { reading: null, digitsSeen: '', unit: 'kWh', confidence: 0, issues: ['no_digits_found'], uncertainFields: ['reading'], candidates: [] }
  }
  const prev = ctx.previousReading ?? null
  for (const c of candidates) {
    let s = 0
    s += c.digits.length === 5 ? 3 : c.digits.length === 6 ? 2 : c.digits.length === 4 ? 1 : -1
    if (ctx.meterDigits != null && c.digits.length === ctx.meterDigits) s += 1.5
    s += c.heightRatio * 3
    if (c.lineText.includes('KWH')) s += 2
    if (badContext.some((b) => c.lineText.includes(b))) s -= 3
    if (c.digits.length === 4 && c.value >= 1990 && c.value <= 2035) s -= 2
    if (c.lineText.length > c.digits.length + 18) s -= 1
    if (prev != null) {
      const window = Math.max(1, ctx.daysSincePrevious ?? 30) * 60 + 5
      const diff = c.value - prev
      if (diff >= 0 && diff <= window) s += 4 - 2 * (diff / window)
      else {
        const dropped = Math.trunc(c.value / 10)
        if (diff < 0) {
          if (c.digits.length >= 5 && dropped >= prev && dropped - prev <= window) {
            c.decimalDropped = true
            s += 2.5
          } else s -= 3
        } else if (dropped >= prev && dropped - prev <= window) {
          c.decimalDropped = true
          s += 2.5
        } else s -= 1.5
      }
    }
    c.score = s
  }
  const ranked = candidates.map((c, i) => [c, i] as const).sort((a, b) => b[0].score - a[0].score || a[1] - b[1]).map((x) => x[0])
  const best = ranked[0]
  const second = ranked[1]
  const reading = best.decimalDropped ? Math.trunc(best.value / 10) : best.value
  const margin = second == null ? 3 : best.score - second.score
  const issues: string[] = []
  if (best.decimalDropped) issues.push('decimal_digit_ignored')
  if (prev != null && reading < prev) issues.push('lower_than_previous')
  if (second != null && margin < 1 && second.value !== best.value) issues.push('multiple_displays')
  let confidence = 0.45 + 0.12 * Math.min(3, Math.max(0, margin)) + (best.heightRatio >= 0.9 ? 0.1 : 0)
  if (prev != null && reading >= prev) confidence += 0.1
  if (issues.includes('lower_than_previous')) confidence = Math.min(confidence, 0.4)
  if (issues.includes('multiple_displays')) confidence = Math.min(confidence, 0.7)
  confidence = Math.min(0.97, Math.max(0.05, confidence))
  const others = [...new Set(ranked.slice(1).map((c) => (c.decimalDropped ? Math.trunc(c.value / 10) : c.value)).filter((v) => Math.abs(v - reading) > 0.5))].slice(0, 3)
  return {
    reading,
    digitsSeen: best.decimalDropped ? best.digits.slice(0, -1) : best.digits,
    unit: 'kWh',
    confidence,
    issues,
    uncertainFields: confidence < 0.8 ? ['reading'] : [],
    candidates: others,
  }
}

// ------------------------------------------------------------------ receipt

const skipWords = [
  'TOTAL', 'SUBTOTAL', 'SUB TOTAL', 'CASH', 'CHANGE', 'TAX', 'GST', 'SALES TAX', 'DISCOUNT', 'BALANCE', 'TEL', 'PHONE',
  'NTN', 'STRN', 'INVOICE', 'RECEIPT', 'DATE', 'TIME', 'THANK', 'VISA', 'MASTER', 'CARD', 'POS', 'CASHIER', 'COUNTER',
  'ITEMS', 'QTY', 'PRICE', 'AMOUNT', 'TENDERED', 'PAID', 'FBR', 'SERVICE', 'ROUND', 'BILL NO', 'WWW', 'HTTP',
]
const skipPatterns = skipWords.map((w) => new RegExp(`(?<![A-Z])${escapeRe(w)}(?![A-Z])`))
const headerNoise = ['RECEIPT', 'INVOICE', 'TAX', 'NTN', 'STRN', 'TEL', 'PHONE', 'DATE', 'TIME', 'WWW'].map((w) => new RegExp(`(?<![A-Z])${w}(?![A-Z])`))

const qtyTimes = /^(.*?[A-Za-z].*?)\s+(\d+(?:\.\d+)?)\s*[xX@*]\s*([\d,]+(?:\.\d{1,2})?)\s+([\d,]+(?:\.\d{1,2})?)\s*$/
const qtyFirst = /^(\d{1,3}(?:\.\d+)?)\s+(.*?[A-Za-z].*?)\s+([\d,]+(?:\.\d{1,2})?)\s*$/
const threeNumbers = /^(.*?[A-Za-z].*?)\s+(\d{1,3}(?:\.\d+)?)\s+([\d,]+(?:\.\d{1,2})?)\s+([\d,]+(?:\.\d{1,2})?)\s*$/
const nameTotal = /^(.*?[A-Za-z].*?)\s+(?:RS\.?\s*)?([\d,]+(?:\.\d{1,2})?)(?:\s*\/-)?\s*$/i
const packRe = /(\d+(?:\.\d+)?)\s*(KG|KGS|G|GM|GMS|GRAM|GRAMS|LTR|LTRS|LITRE|LITRES|LITER|L|ML|DOZEN|DZN|DZ|PCS|PC|PACK|PKT)\b/i

export function packOf(name: string): [number, string] | null {
  const m = packRe.exec(name)
  if (!m) return null
  const size = toNum(g(m, 1))
  if (size == null) return null
  const u = g(m, 2).toUpperCase()
  const unit = ['KG', 'KGS'].includes(u) ? 'kg'
    : ['G', 'GM', 'GMS', 'GRAM', 'GRAMS'].includes(u) ? 'g'
    : ['LTR', 'LTRS', 'LITRE', 'LITRES', 'LITER', 'L'].includes(u) ? 'l'
    : u === 'ML' ? 'ml'
    : ['DOZEN', 'DZN', 'DZ'].includes(u) ? 'dozen'
    : ['PCS', 'PC'].includes(u) ? 'piece'
    : 'packet'
  return [size, unit]
}

const letterCount = (s: string) => [...s].filter((c) => /\p{L}/u.test(c)).length

export function parseReceipt(doc: OcrDocument): ReceiptExtractResult {
  const rs = docRows(doc).map((r) => Num.fixDigitsInText(r).replace(/\s{2,}/g, '  ').trim()).filter((r) => r !== '')
  const uncertain: string[] = []
  const storeName =
    rs.slice(0, 4).find((r) => {
      const l = letterCount(r)
      return l >= 3 && l >= r.length * 0.6 && !headerNoise.some((h) => h.test(r.toUpperCase()))
    })?.slice(0, 40) ?? null
  let date: string | null = null
  for (const r of rs) {
    const d = Dates.findAll(r)[0]
    if (d) {
      date = d.value
      break
    }
  }
  const items: ReceiptItem[] = []
  for (const row of rs) {
    if (skipPatterns.some((p) => p.test(row.toUpperCase()))) continue
    if (Dates.findAll(row).length) continue
    const item = matchItem(row)
    if (!item || item.name.length < 2 || (item.lineTotal ?? 0) <= 0) continue
    items.push(item)
  }
  const total = totalOf(rs)
  const sum = items.reduce((s, i) => s + (i.lineTotal ?? 0), 0)
  let confidence = items.length === 0 ? 0.1 : total == null ? 0.5 : Math.abs(sum - total) <= total * 0.02 + 1 ? 0.9 : Math.abs(sum - total) <= total * 0.15 ? 0.7 : 0.45
  if (total == null) uncertain.push('total')
  if (total != null && items.length && Math.abs(sum - total) > total * 0.15) uncertain.push('items')
  if (storeName == null) {
    uncertain.push('storeName')
    confidence -= 0.05
  }
  return { storeName, storeArea: null, date, items, total, confidence: Math.min(0.95, Math.max(0.05, confidence)), uncertainFields: uncertain }
}

function matchItem(row: string): ReceiptItem | null {
  let m = qtyTimes.exec(row)
  if (m) return build(g(m, 1), toNum(g(m, 2)), Num.parseAmount(g(m, 3)), Num.parseAmount(g(m, 4)))
  m = threeNumbers.exec(row)
  if (m) {
    const qty = toNum(g(m, 2))
    const unit = Num.parseAmount(g(m, 3))
    const line = Num.parseAmount(g(m, 4))
    if (qty != null && unit != null && line != null && Math.abs(qty * unit - line) <= 1) return build(g(m, 1), qty, unit, line)
  }
  m = qtyFirst.exec(row)
  if (m) {
    const qty = toNum(g(m, 1))
    if (qty != null && qty >= 1 && qty <= 99 && packRe.exec(g(m, 1) + ' ' + g(m, 2).slice(0, 3)) == null) {
      return build(g(m, 2), qty, null, Num.parseAmount(g(m, 3)))
    }
  }
  m = nameTotal.exec(row)
  if (m) return build(g(m, 1), 1, null, Num.parseAmount(g(m, 2)))
  return null
}

function build(rawName: string, qty: number | null, unitPrice: number | null, lineTotal: number | null): ReceiptItem {
  const name = rawName.trim().replace(/^[-.:*]+|[-.:*]+$/g, '').replace(/\s+/g, ' ')
  const pack = packOf(name)
  return {
    name,
    qty: qty ?? 1,
    packSize: pack?.[0] ?? null,
    unit: pack?.[1] ?? null,
    lineTotal,
    unitPrice: unitPrice ?? (qty != null && qty > 0 && lineTotal != null ? lineTotal / qty : null),
  }
}

function totalOf(rs: string[]): number | null {
  for (const label of ['GRAND TOTAL', 'NET TOTAL', 'TOTAL AMOUNT', 'AMOUNT DUE', 'NET PAYABLE', 'TOTAL']) {
    for (let i = 0; i < rs.length; i++) {
      const row = rs[i]
      const r = Labels.find(row, label)
      if (!r) continue
      if (label === 'TOTAL' && Labels.contains(row, 'SUB TOTAL', 'SUBTOTAL', 'TOTAL ITEMS', 'TOTAL QTY')) continue
      const a = Num.amounts(Labels.after(row, r))
      if (a.length) return a[a.length - 1].value
      if (rs[i + 1] != null) {
        const n = Num.amounts(rs[i + 1])
        if (n.length) return n[n.length - 1].value
      }
    }
  }
  return null
}

// ------------------------------------------------------------------ image classifier

const keywordScores: Record<string, [string, number][]> = {
  electricity_bill: [
    ['LESCO', 5], ['ELECTRIC SUPPLY', 4], ['ELECTRICITY', 3], ['UNITS CONSUMED', 4], ['KWH', 1.5],
    ['PRESENT READING', 3], ['PREVIOUS READING', 3], ['METER NO', 2], ['IESCO', 5], ['FESCO', 5],
    ['GEPCO', 5], ['MEPCO', 5], ['PESCO', 5], ['HESCO', 5], ['SEPCO', 5], ['QESCO', 5],
    ['K-ELECTRIC', 5], ['ELECTRICITY DUTY', 3], ['READING DATE', 2], ['TARIFF', 1],
  ],
  gas_bill: [['SNGPL', 5], ['SUI NORTHERN', 5], ['SSGC', 5], ['SUI SOUTHERN', 5], ['GAS', 1.5], ['HM3', 3], ['MMBTU', 3]],
  water_bill: [['WASA', 5], ['WATER', 1.5], ['SEWERAGE', 3], ['CONSERVANCY', 2]],
  internet_bill: [['PTCL', 5], ['NAYATEL', 5], ['STORMFIBER', 5], ['STORM FIBER', 5], ['BROADBAND', 3], ['INTERNET', 2], ['FIBER', 1.5], ['FLASH FIBER', 4]],
  mobile_bill: [['POSTPAID', 4], ['JAZZ', 2.5], ['ZONG', 2.5], ['TELENOR', 2.5], ['UFONE', 2.5]],
  school_fee: [
    ['FEE VOUCHER', 5], ['FEE CHALLAN', 5], ['TUITION', 3], ['SCHOOL', 2], ['COLLEGE', 2],
    ['ADMISSION', 2], ['STUDENT', 2], ['BEACONHOUSE', 3], ['ROLL NO', 2], ['CLASS', 0.5],
  ],
  receipt: [
    ['TOTAL', 1.5], ['SUBTOTAL', 2.5], ['SUB TOTAL', 2.5], ['CASH', 1.5], ['CHANGE', 2], ['QTY', 2],
    ['RECEIPT', 3], ['INVOICE', 1.5], ['THANK YOU', 2], ['CASHIER', 3], ['POS', 1], ['ITEMS', 1], ['FBR', 1.5], ['GST', 0.5],
  ],
  price_tag: [['MRP', 3], ['PRICE', 1.5], ['RS.', 1], ['PER KG', 2], ['OFFER', 1], ['SAVE', 1]],
  meter: [['KWH', 3], ['IMP/KWH', 4], ['IMP', 1], ['50HZ', 2.5], ['230V', 2], ['220V', 2], ['CLASS 1', 2], ['IEC', 2]],
  document: [
    ['DEAR PARENTS', 4], ['CIRCULAR', 4], ['NOTICE', 2.5], ['SUBJECT', 2.5], ['REGARDS', 2.5], ['PRINCIPAL', 2.5],
    ['PLEASE', 1], ['KINDLY', 1.5], ['INFORMED', 1.5], ['PRESCRIPTION', 3], ['TABLET', 1.5], ['AGREEMENT', 2.5],
    ['APPLICATION', 1.5], ['DEAR', 1.5], ['SINCERELY', 2], ['LAST DATE', 0.5],
  ],
}

export function classifyText(text: string): ClassifyResult {
  const upper = text.toUpperCase()
  if (upper.trim() === '') return { kind: 'unknown', alternatives: ['document', 'meter'], confidence: 0 }
  const scores: Record<string, number> = {}
  for (const [k, kws] of Object.entries(keywordScores)) scores[k] = kws.reduce((s, [kw, w]) => s + (upper.includes(kw) ? w : 0), 0)
  const billish = ['DUE DATE', 'PAYABLE', 'AMOUNT DUE', 'LAST DATE', 'BILL MONTH'].filter((w) => upper.includes(w)).length
  for (const k of ['electricity_bill', 'gas_bill', 'water_bill', 'internet_bill', 'mobile_bill', 'school_fee']) {
    if ((scores[k] ?? 0) > 0) scores[k] += billish
  }
  const generalBill = billish * 1.2
  const ls = text.split(/\r?\n/).filter((l) => l.trim() !== '')
  const words = allMatches(/[A-Za-z]{2,}/, text).length
  const digits = [...text].filter((c) => /\p{Nd}/u.test(c)).length
  const priceLines = ls.filter((l) => /[A-Za-z].*\s\d[\d,]*(\.\d{1,2})?\s*$/.test(l)).length
  if (priceLines >= 3) scores.receipt = (scores.receipt ?? 0) + priceLines * 0.6
  if (ls.length <= 5 && words <= 12 && /\d{4,7}/.test(text)) scores.meter = (scores.meter ?? 0) + 2.5
  if (ls.length <= 6 && words >= 1 && words <= 15 && /(RS\.?|PKR)\s*\d/.test(upper)) scores.price_tag = (scores.price_tag ?? 0) + 2
  if (words >= 60 && digits < words) scores.document = (scores.document ?? 0) + 2 + words / 100
  if (Object.values(scores).every((v) => v < 1) && generalBill >= 2) scores.other_bill = generalBill
  const ranked = Object.entries(scores).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  if (ranked.length === 0) return { kind: words >= 15 ? 'document' : 'unknown', alternatives: ['document', 'receipt', 'meter'], confidence: 0.3 }
  const [best, bestScore] = ranked[0]
  const second = ranked[1]?.[1] ?? 0
  const confidence = Math.min(0.95, Math.max(0.2, 0.4 + (0.5 * (bestScore - second)) / (bestScore + 1)))
  const alternatives = [...new Set([...ranked.slice(1).map((r) => r[0]), 'document', 'receipt', 'meter'].filter((k) => k !== best))].slice(0, 3)
  return { kind: best, alternatives, confidence }
}

// ------------------------------------------------------------------ document insights

const medicalWords = ['prescription', 'tablet', 'capsule', 'syrup', 'dose', 'dosage', 'injection', 'pharmacy', 'diagnosis', 'patient', 'hospital', 'clinic', 'lab report', 'blood test', 'medicine', 'rx']
const legalWords = ['agreement', 'court', 'affidavit', 'stamp paper', 'power of attorney', 'tenant', 'landlord', 'lease', 'plaintiff', 'defendant', 'advocate', 'hereby', 'legal notice', 'witness', 'section ']

export function docType(text: string): string {
  const t = text.toLowerCase()
  const any = (ws: string[]) => ws.filter((w) => t.includes(w)).length
  if (any(medicalWords) >= 2) return 'medical'
  if (any(legalWords) >= 2) return 'legal'
  if (any(['parents', 'students', 'principal', 'school', 'class']) >= 2 && any(['circular', 'dear parents', 'notice', 'inform']) >= 1) return 'school_circular'
  if (detectBill(text).billType !== 'other' && (t.includes('due date') || t.includes('payable'))) return 'bill'
  if (any(['application form', 'fill in', 'signature', 'form no', 'applicant']) >= 1) return 'form'
  if (t.includes('notice')) return 'notice'
  if (t.includes('dear') && (t.includes('regards') || t.includes('sincerely'))) return 'letter'
  return 'other'
}

export const isMedicalOrLegal = (t: string) => t === 'medical' || t === 'legal'

const phoneRe = /(?<!\d)(?:\+92[\s-]?|0)(?:3\d{2}[\s-]?\d{7}|\d{2,3}[\s-]?\d{7,8})(?!\d)/
const timeRe = /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)(?:\s*(?:to|-|till|until)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.))?/i
const deadlineWords = /\b(?:last\s+date|deadline|due\s+date|before|by|till|until|not\s+later\s+than|on\s+or\s+before)\b/i
const eventWords = /\b(?:held|will\s+be|scheduled|starts?|begins?|reopen|exam|meeting|holiday|closed)\b/i
const actionWords = /\b(?:must|please|kindly|required|requested|submit|pay|payable|bring|wear|sign|attend|clear|deposit|contact|call|return|send|collect|ensure)\b/i
const amountInText = /(?:Rs\.?|PKR|Rupees)\s?([\d,]+(?:\.\d{1,2})?)(?:\s*\/-)?/i

export function sentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/(?<=[.!?])(?<!\b(?:Rs|No|Dr|Mr|Mrs|Ms|St|vs|etc|Ref)\.)\s+(?=[A-Z0-9])|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
}

export function explainDoc(text: string): DocExplainResult {
  const type = docType(text)
  const details: KeyDetail[] = []
  const actions: DocAction[] = []
  for (const s of sentences(text)) {
    const dates = Dates.findAll(s)
    for (const d of dates) {
      const isDeadline = deadlineWords.test(s)
      const isEvent = !isDeadline && eventWords.test(s)
      const [labelUr, labelEn, kind] = isDeadline ? ['آخری تاریخ', 'Deadline', 'deadline'] : isEvent ? ['تقریب / دن', 'Event date', 'event'] : ['تاریخ', 'Date', 'date']
      details.push({ labelUr, value: d.value, labelEn, kind })
    }
    for (const m of allMatches(amountInText, s)) {
      const lower = s.toLowerCase()
      const [labelUr, labelEn] =
        lower.includes('late fee') || lower.includes('fine') || lower.includes('penalty') ? ['جرمانہ', 'Late fee / fine']
        : lower.includes('fee') ? ['فیس', 'Fee']
        : lower.includes('total') || lower.includes('payable') ? ['کل رقم', 'Total payable']
        : ['رقم', 'Amount']
      const v = Num.parseAmount(g(m, 1))
      if (v != null) details.push({ labelUr, value: Number.isInteger(v) ? v.toFixed(1) : String(v), labelEn, kind: 'amount' })
    }
    for (const m of allMatches(phoneRe, s)) details.push({ labelUr: 'فون نمبر', value: m[0], labelEn: 'Phone', kind: 'phone' })
    for (const m of allMatches(timeRe, s)) details.push({ labelUr: 'وقت', value: m[0], labelEn: 'Time', kind: 'time' })
    if (actionWords.test(s)) {
      const due = dates[0]?.value ?? null
      const am = amountInText.exec(s)
      const amount = am ? Num.parseAmount(g(am, 1)) : null
      actions.push({ textUr: urduAction(s, amount, due), dueDate: due, amount, textEn: s.slice(0, 200) })
    }
  }
  const subjectLine = text.split(/\r?\n/).find((l) => l.trim().toLowerCase().startsWith('subject'))
  const subject = subjectLine != null ? (subjectLine.includes(':') ? subjectLine.slice(subjectLine.indexOf(':') + 1) : subjectLine).trim() : null
  const summaryEn: string[] = []
  if (subject != null) summaryEn.push(subject)
  if (isMedicalOrLegal(type)) summaryEn.unshift('This is a simple explanation, not advice. Please confirm with a doctor, pharmacist or lawyer.')
  const summaryUr = isMedicalOrLegal(type) ? ['یہ صرف آسان وضاحت ہے، مشورہ نہیں۔ براہ کرم ڈاکٹر، فارماسسٹ یا وکیل سے تصدیق کریں۔'] : []
  const seenA = new Set<string | null>()
  const seenD = new Set<string>()
  return {
    docType: type,
    summaryUr,
    actions: actions.filter((a) => (seenA.has(a.textEn) ? false : (seenA.add(a.textEn), true))),
    keyDetails: details.filter((d) => {
      const k = `${d.kind}|${d.value}`
      return seenD.has(k) ? false : (seenD.add(k), true)
    }),
    summaryEn,
    confidence: 0.6,
  }
}

export function urduAction(sentence: string, amount: number | null, due: LocalDate | null): string {
  const s = sentence.toLowerCase()
  const verb = /\b(?:pay|payable|fee|dues|clear|deposit)\b/.test(s) ? 'ادائیگی کریں'
    : /\b(?:submit|return|send)\b/.test(s) ? 'جمع کروائیں'
    : /\bbring\b/.test(s) ? 'ساتھ لائیں'
    : /\bwear\b/.test(s) ? 'یہ پہن کر آئیں'
    : /\bsign\b/.test(s) ? 'دستخط کریں'
    : /\b(?:attend|held|meeting)\b/.test(s) ? 'شرکت کریں'
    : /\b(?:contact|call)\b/.test(s) ? 'رابطہ کریں'
    : 'یہ کام کریں'
  let out = verb
  if (amount != null) out += ': ' + Fmt.rupees(amount, 'ur')
  if (due != null) out += ' — ' + Fmt.date(due, 'ur') + (deadlineWords.test(sentence) ? ' سے پہلے' : '')
  return out
}
