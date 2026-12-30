// On-device bill parser (free, offline). Port of core/parse/BillParser.kt.
import type { BillExtractResult, BillHistoryRow } from '../ai/schemas'
import { daysBetween, ymAdd, ymOf, ymFrom, cmp, type LocalDate, type YearMonth } from '../time'
import { Dates, Labels, Num, allMatches, g, rows as docRows, toInt, toNum, type OcrDocument, type Range } from './textTools'

export interface Detected {
  billType: string
  provider: string | null
}

const providers: { name: string; type: string; keywords: string[] }[] = [
  { name: 'LESCO', type: 'electricity', keywords: ['LESCO', 'LAHORE ELECTRIC'] },
  { name: 'IESCO', type: 'electricity', keywords: ['IESCO', 'ISLAMABAD ELECTRIC'] },
  { name: 'FESCO', type: 'electricity', keywords: ['FESCO', 'FAISALABAD ELECTRIC'] },
  { name: 'GEPCO', type: 'electricity', keywords: ['GEPCO', 'GUJRANWALA ELECTRIC'] },
  { name: 'MEPCO', type: 'electricity', keywords: ['MEPCO', 'MULTAN ELECTRIC'] },
  { name: 'PESCO', type: 'electricity', keywords: ['PESCO', 'PESHAWAR ELECTRIC'] },
  { name: 'HESCO', type: 'electricity', keywords: ['HESCO', 'HYDERABAD ELECTRIC'] },
  { name: 'SEPCO', type: 'electricity', keywords: ['SEPCO', 'SUKKUR ELECTRIC'] },
  { name: 'QESCO', type: 'electricity', keywords: ['QESCO', 'QUETTA ELECTRIC'] },
  { name: 'TESCO', type: 'electricity', keywords: ['TESCO', 'TRIBAL ELECTRIC'] },
  { name: 'K-Electric', type: 'electricity', keywords: ['K-ELECTRIC', 'K ELECTRIC', 'KELECTRIC'] },
  { name: 'SNGPL', type: 'gas', keywords: ['SNGPL', 'SUI NORTHERN'] },
  { name: 'SSGC', type: 'gas', keywords: ['SSGC', 'SUI SOUTHERN'] },
  { name: 'WASA', type: 'water', keywords: ['WASA', 'WATER AND SANITATION', 'WATER & SANITATION'] },
  { name: 'PTCL', type: 'internet', keywords: ['PTCL', 'PAKISTAN TELECOMMUNICATION'] },
  { name: 'Nayatel', type: 'internet', keywords: ['NAYATEL'] },
  { name: 'StormFiber', type: 'internet', keywords: ['STORMFIBER', 'STORM FIBER'] },
  { name: 'Jazz', type: 'mobile_postpaid', keywords: ['JAZZ POSTPAID', 'JAZZ'] },
  { name: 'Zong', type: 'mobile_postpaid', keywords: ['ZONG'] },
  { name: 'Telenor', type: 'mobile_postpaid', keywords: ['TELENOR'] },
  { name: 'Ufone', type: 'mobile_postpaid', keywords: ['UFONE'] },
]

const schoolWords = ['FEE VOUCHER', 'FEE CHALLAN', 'TUITION FEE', 'SCHOOL', 'COLLEGE', 'ACADEMY', 'BEACONHOUSE', 'ADMISSION']

export function detectBill(text: string): Detected {
  const upper = text.toUpperCase()
  const p = providers.find((pr) => pr.keywords.some((k) => upper.includes(k)))
  if (p) return { billType: p.type, provider: p.name }
  if (upper.includes('ELECTRIC') && (upper.includes('UNITS') || upper.includes('KWH'))) return { billType: 'electricity', provider: null }
  if (schoolWords.some((w) => upper.includes(w))) {
    const name = text.split(/\r?\n/).find((l) => ['SCHOOL', 'COLLEGE', 'ACADEMY', 'BEACONHOUSE'].some((w) => l.toUpperCase().includes(w)))
    return { billType: 'school_fee', provider: name ? name.trim().slice(0, 60) : null }
  }
  if (upper.includes('GAS')) return { billType: 'gas', provider: null }
  if (upper.includes('INTERNET') || upper.includes('BROADBAND')) return { billType: 'internet', provider: null }
  if (upper.includes('RENT')) return { billType: 'rent', provider: null }
  return { billType: 'other', provider: null }
}

export function parseBill(doc: OcrDocument): BillExtractResult {
  const rs = docRows(doc).map((r) => Num.fixDigitsInText(r)).filter((r) => r.trim() !== '')
  const detected = detectBill(rs.join('\n'))
  return new Extraction(rs, detected).run()
}

type DField = 'CONNECTION' | 'BILL_MONTH' | 'READING' | 'ISSUE' | 'DUE'

const dateLabels: [DField, string[]][] = [
  ['CONNECTION', ['CONNECTION DATE', 'CONN DATE']],
  ['BILL_MONTH', ['BILL MONTH', 'BILLING MONTH', 'FOR THE MONTH OF', 'BILL FOR']],
  ['READING', ['READING DATE', 'METER READING DATE']],
  ['ISSUE', ['ISSUE DATE', 'BILL DATE', 'DATE OF ISSUE', 'INVOICE DATE']],
  ['DUE', ['DUE DATE', 'DUEDATE', 'LAST DATE', 'PAY BY', 'PAYMENT DUE']],
]

const refRe = /\b\d{2}\s?\d{5}\s?\d{7}(?:\s?[A-Z])?\b|\b\d{10,16}\b/

type Value = { kind: 'date'; date: LocalDate } | { kind: 'month'; month: YearMonth }
const fits = (v: Value, f: DField) => (v.kind === 'date' ? f !== 'BILL_MONTH' : f === 'BILL_MONTH')

const historyRowRe = /(?<![A-Za-z])([A-Za-z0]{3,4})[\s\-']?(\d{2})\s+(\d{1,4})\s+([\d,]{2,9})(?:\s+([\d,]{1,9}))?/

class Extraction {
  rows: string[]
  detected: Detected
  uncertain: string[] = []
  electricity: boolean
  billingMonth: YearMonth | null = null
  dates = new Map<DField, LocalDate>()

  constructor(rows: string[], detected: Detected) {
    this.rows = rows
    this.detected = detected
    this.electricity = detected.billType === 'electricity'
  }

  run(): BillExtractResult {
    this.extractDates()
    const referenceNo = this.extractReference()
    const [within, after] = this.extractAmounts()
    let units: number | null = null
    let previous: number | null = null
    let present: number | null = null
    let history: BillHistoryRow[] = []
    if (this.electricity) {
      const r = this.extractReadings()
      previous = r.previous
      present = r.present
      units = r.units
      history = this.extractHistory()
    }
    if (this.billingMonth == null) {
      const reading = this.dates.get('READING')
      const issue = this.dates.get('ISSUE')
      if (history.length && this.electricity) this.billingMonth = ymAdd(history.map((h) => h.month).sort(cmp).pop()!, 1)
      else if (reading) this.billingMonth = ymOf(reading)
      else if (issue) this.billingMonth = ymOf(issue)
      if (this.billingMonth != null) this.uncertain.push('billingMonth')
    }
    const status = this.consumerStatus()
    const result: BillExtractResult = {
      billType: this.detected.billType,
      provider: this.detected.provider,
      referenceNo,
      billingMonth: this.billingMonth,
      issueDate: this.dates.get('ISSUE') ?? null,
      dueDate: this.dates.get('DUE') ?? null,
      readingDate: this.electricity ? (this.dates.get('READING') ?? null) : null,
      amountWithinDue: within,
      amountAfterDue: after,
      unitsConsumed: units,
      previousReading: previous,
      presentReading: present,
      consumerStatusPrinted: status,
      history,
      confidence: 0,
      uncertainFields: [],
    }
    const confidence = this.confidence(result)
    // Essentials that could not be read, or dates in the wrong order, are highlighted too, not left quietly blank.
    if (result.dueDate == null) this.uncertain.push('dueDate')
    if (within == null) this.uncertain.push('amountWithinDue')
    if (this.electricity) {
      if (units == null) this.uncertain.push('unitsConsumed')
      if (present == null) this.uncertain.push('presentReading')
      if (result.readingDate == null) this.uncertain.push('readingDate')
    }
    if (result.issueDate != null && result.dueDate != null && result.dueDate < result.issueDate) this.uncertain.push('issueDate', 'dueDate')
    return { ...result, confidence, uncertainFields: [...new Set(this.uncertain)] }
  }

  confidence(r: BillExtractResult): number {
    const core = this.electricity
      ? [r.dueDate, r.amountWithinDue, r.billingMonth, r.unitsConsumed, r.readingDate, r.presentReading]
      : [r.dueDate, r.amountWithinDue, r.billingMonth, r.provider]
    let score = (core.filter((x) => x != null).length / core.length) * 0.75
    if (r.amountWithinDue != null && r.amountAfterDue != null && r.amountAfterDue > r.amountWithinDue) score += 0.07
    if (r.issueDate != null && r.dueDate != null && r.issueDate < r.dueDate) score += 0.06
    if (this.electricity) {
      if (r.previousReading != null && r.presentReading != null && r.unitsConsumed != null && Math.trunc(r.presentReading - r.previousReading) === r.unitsConsumed) score += 0.07
      if (r.history.length >= 6) score += 0.05
    } else score += 0.12
    const penalty = 0.06 * new Set(this.uncertain).size
    return Math.min(0.98, Math.max(0.05, score - penalty))
  }

  // ---- dates

  extractDates() {
    const rows = this.rows
    rows.forEach((row, i) => {
      if (Labels.contains(row, 'PAYABLE', 'WITHIN', 'AFTER DUE')) return
      const found = dateLabels
        .map(([field, variants]) => {
          const r = Labels.find(row, ...variants)
          return r ? ([field, r] as [DField, Range]) : null
        })
        .filter((x): x is [DField, Range] => x != null)
        .filter(([field]) => !this.dates.has(field) && !(field === 'BILL_MONTH' && this.billingMonth != null))
        .sort((a, b) => a[1].start - b[1].start)
      if (found.length === 0) return
      if (found.length === 1) {
        const [field, range] = found[0]
        let value = this.valuesIn(Labels.after(row, range)).find((v) => fits(v, field))
        if (!value) {
          const next = rows[i + 1]
          if (next != null && !dateLabels.some(([, v]) => Labels.contains(next, ...v))) {
            value = this.valuesIn(next).find((v) => fits(v, field))
          }
        }
        if (value) this.assign(field, value)
      } else {
        const values: Value[] = []
        for (const k of [1, 2]) if (rows[i + k] != null) values.push(...this.valuesIn(rows[i + k]))
        for (const [field] of found) {
          const idx = values.findIndex((v) => fits(v, field))
          if (idx >= 0) {
            this.assign(field, values[idx])
            values.splice(0, idx + 1)
          }
        }
      }
    })
    this.chronologicalFallback()
  }

  valuesIn(text: string): Value[] {
    const ds = Dates.findAll(text)
    const months = Dates.findMonths(text).filter((m) => !ds.some((d) => d.start <= m.end && m.start <= d.end))
    return [
      ...ds.map((d) => [d.start, { kind: 'date', date: d.value }] as [number, Value]),
      ...months.map((m) => [m.start, { kind: 'month', month: m.value }] as [number, Value]),
    ]
      .sort((a, b) => a[0] - b[0])
      .map((x) => x[1])
  }

  assign(field: DField, v: Value) {
    if (v.kind === 'date') this.dates.set(field, v.date)
    else this.billingMonth = v.month
  }

  chronologicalFallback() {
    const missing = (['READING', 'ISSUE', 'DUE'] as DField[]).filter((f) => !this.dates.has(f) && (this.electricity || f !== 'READING'))
    if (missing.length === 0) return
    const all = [...new Set(this.rows.flatMap((r) => Dates.findAll(r).map((d) => d.value)))].sort(cmp)
    const anchor = this.dates.get('DUE') ?? this.dates.get('ISSUE') ?? this.dates.get('READING') ?? all[all.length - 1]
    if (anchor == null) return
    const conn = this.dates.get('CONNECTION')
    const cluster = all.filter((d) => Math.abs(daysBetween(d, anchor)) <= 45 && d !== conn)
    if (cluster.length === 0) return
    if (missing.includes('DUE')) {
      const issue = this.dates.get('ISSUE')
      const c = [...cluster].reverse().find((d) => issue == null || d > issue)
      if (c) {
        this.dates.set('DUE', c)
        this.uncertain.push('dueDate')
      }
    }
    const due = this.dates.get('DUE')
    if (missing.includes('ISSUE') && due != null) {
      const c = [...cluster].reverse().find((d) => d < due && daysBetween(d, due) >= 3 && daysBetween(d, due) <= 25)
      if (c) {
        this.dates.set('ISSUE', c)
        this.uncertain.push('issueDate')
      }
    }
    const issue = this.dates.get('ISSUE')
    if (missing.includes('READING') && issue != null) {
      const c = cluster.find((d) => !(d > issue) && daysBetween(d, issue) >= 0 && daysBetween(d, issue) <= 12 && d !== this.dates.get('ISSUE'))
      if (c) {
        this.dates.set('READING', c)
        this.uncertain.push('readingDate')
      }
    }
  }

  // ---- reference (kept on the device only)

  extractReference(): string | null {
    const labels = ['REFERENCE NO', 'REF NO', 'REFERENCE NUMBER', 'REFERENCE', 'CONSUMER NO', 'CONSUMER NUMBER', 'ACCOUNT NO', 'CUSTOMER ID', 'CHALLAN NO', 'VOUCHER NO']
    for (const label of labels) {
      for (let i = 0; i < this.rows.length; i++) {
        const row = this.rows[i]
        const r = Labels.find(row, label)
        if (!r) continue
        const m = refRe.exec(Labels.after(row, r)) ?? (this.rows[i + 1] != null ? refRe.exec(this.rows[i + 1]) : null)
        if (m) return m[0].trim()
      }
    }
    for (const row of this.rows) {
      const m = refRe.exec(row)
      if (m) {
        this.uncertain.push('referenceNo')
        return m[0].trim()
      }
    }
    return null
  }

  // ---- amounts

  amountNear(...labels: string[]): number | null {
    for (const label of labels) {
      for (let i = 0; i < this.rows.length; i++) {
        const row = this.rows[i]
        const r = Labels.find(row, label)
        if (!r) continue
        const same = Num.amounts(Labels.after(row, r)).find((a) => a.value >= 1)
        if (same) return same.value
        const next = this.rows[i + 1]
        if (next == null) continue
        const n = Num.amounts(next).find((a) => a.value >= 1)
        if (n) return n.value
      }
    }
    return null
  }

  extractAmounts(): [number | null, number | null] {
    let within = this.amountNear(
      'PAYABLE WITHIN DUE DATE', 'WITHIN DUE DATE', 'AMOUNT WITHIN DUE', 'PAYABLE WITHIN',
      'TOTAL PAYABLE', 'NET PAYABLE', 'AMOUNT PAYABLE', 'AMOUNT DUE', 'TOTAL DUE', 'TOTAL AMOUNT', 'TOTAL FEE',
    )
    let after = this.amountNear('PAYABLE AFTER DUE DATE', 'AFTER DUE DATE', 'PAYABLE AFTER', 'LATE PAYMENT AMOUNT', 'WITH FINE', 'WITH LATE FEE')
    const lps = this.amountNear('L P SURCHARGE', 'LP SURCHARGE', 'LATE PAYMENT SURCHARGE', 'LATE FEE', 'FINE AFTER DUE DATE')
    if (within != null && after == null && lps != null && lps < within) after = within + lps
    if (within == null && after != null && lps != null && lps < after) within = after - lps
    if (within == null || after == null) {
      const all = [...new Set(this.rows.flatMap((r) => Num.amounts(r).map((a) => a.value)).filter((v) => v >= 50))]
      let pair: [number, number] | null = null
      for (const a of all)
        for (const b of all) {
          if (b > a && b / a >= 1.03 && b / a <= 1.15 && (lps == null || Math.abs(b - a - lps) <= 2)) {
            if (pair == null || a > pair[0]) pair = [a, b]
          }
        }
      if (pair) {
        if (within == null) {
          within = pair[0]
          this.uncertain.push('amountWithinDue')
        }
        if (after == null) {
          after = pair[1]
          this.uncertain.push('amountAfterDue')
        }
      }
    }
    if (within != null && after != null && after < within) {
      this.uncertain.push('amountWithinDue', 'amountAfterDue')
      // Paying late never costs less: the printed surcharge gives the right figure when it was read.
      if (lps != null && lps < within) after = within + lps
    }
    return [within, after]
  }

  // ---- meter readings and units

  extractReadings(): { previous: number | null; present: number | null; units: number | null } {
    const rows = this.rows
    let units: number | null = null
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const r = Labels.find(row, 'UNITS CONSUMED', 'UNIT CONSUMED', 'CONSUMED UNITS', 'TOTAL UNITS')
      if (!r) continue
      units =
        Num.integers(Labels.after(row, r)).find((x) => x.value >= 0 && x.value <= 99_999)?.value ??
        (rows[i + 1] != null ? (Num.integers(rows[i + 1]).find((x) => x.value >= 0 && x.value <= 99_999)?.value ?? null) : null)
      if (units != null) break
    }
    let previous: number | null = null
    let present: number | null = null
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (!(Labels.contains(row, 'PREVIOUS') && Labels.contains(row, 'PRESENT'))) continue
      const sameRow = Num.integers(Labels.after(row, Labels.find(row, 'PRESENT')!)).map((x) => x.value)
      const cands = [...sameRow]
      for (const k of [1, 2]) if (rows[i + k] != null) cands.push(...Num.integers(rows[i + k]).map((x) => x.value))
      const pair = readingPair(cands, units)
      if (pair) {
        previous = pair[0]
        present = pair[1]
        break
      }
    }
    if (present == null) {
      present = this.labelledInteger('PRESENT READING', 'CURRENT READING', 'PRESENT')
      previous = this.labelledInteger('PREVIOUS READING', 'PREVIOUS')
    }
    const diff = present != null && previous != null && present >= previous ? Math.trunc(present - previous) : null
    if (units == null && diff != null) {
      units = diff
      this.uncertain.push('unitsConsumed')
    } else if (units != null && diff != null && diff !== units) {
      this.uncertain.push('unitsConsumed', 'presentReading', 'previousReading')
    }
    return { previous, present, units }
  }

  labelledInteger(...labels: string[]): number | null {
    for (const row of this.rows) {
      const r = Labels.find(row, ...labels)
      if (!r) continue
      const v = Num.integers(Labels.after(row, r)).find((x) => x.value >= 100)
      if (v) return v.value
    }
    return null
  }

  // ---- 12-month history

  extractHistory(): BillHistoryRow[] {
    const out = new Map<YearMonth, BillHistoryRow>()
    for (const row of this.rows) {
      if (Labels.contains(row, 'BILL MONTH', 'READING DATE', 'DUE DATE')) continue
      for (const m of allMatches(historyRowRe, row)) {
        const month = Dates.monthOf(g(m, 1))
        if (month == null) continue
        const yy = toInt(g(m, 2))
        if (yy == null) continue
        const units = toInt(g(m, 3))
        if (units == null) continue
        const amount = toNum(g(m, 4).replace(/,/g, ''))
        const ym = ymFrom(2000 + yy, month)
        if (!out.has(ym)) out.set(ym, { month: ym, units, amount })
      }
    }
    const sorted = [...out.values()].sort((a, b) => cmp(a.month, b.month))
    const latest = sorted[sorted.length - 1]?.month
    if (!latest) return []
    const cutoff = ymAdd(latest, -13)
    return sorted.filter((h) => !(h.month < cutoff))
  }

  consumerStatus(): string {
    for (const row of this.rows) {
      if (Labels.contains(row, 'NON PROTECTED', 'NONPROTECTED', 'UN PROTECTED', 'UNPROTECTED')) return 'non_protected'
    }
    const upper = this.rows.join('\n').toUpperCase()
    if (/NON[\s-]?PROTECTED|UN[\s-]?PROTECTED/.test(upper)) return 'non_protected'
    if (/(?<![A-Z])PROTECTED/.test(upper)) return 'protected'
    return 'unknown'
  }
}

function readingPair(numbers: number[], units: number | null): [number, number] | null {
  const plausible = numbers.filter((n) => n >= 0 && n <= 9_999_999)
  let fallback: [number, number] | null = null
  for (let k = 0; k < plausible.length - 1; k++) {
    const a = plausible[k]
    const b = plausible[k + 1]
    if (b < a || b - a > 5_000 || a < 100) continue
    if (units != null && b - a === units) return [a, b]
    if (fallback == null) fallback = [a, b]
  }
  return fallback
}
