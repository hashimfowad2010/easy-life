// OCR-noise-tolerant number, date and label helpers. Port of core/parse/TextTools.kt and core/ocr/OcrDocument.kt.
import { ldOf, ymFrom, type LocalDate, type YearMonth } from '../time'

/** A value found in text; start/end are inclusive character indexes (like Kotlin's IntRange). */
export interface Found<T> {
  value: T
  start: number
  end: number
  raw: string
}

export function allMatches(re: RegExp, s: string): RegExpExecArray[] {
  const flags = re.flags.includes('g') ? re.flags : re.flags + 'g'
  const g = new RegExp(re.source, flags)
  const out: RegExpExecArray[] = []
  let m: RegExpExecArray | null
  while ((m = g.exec(s)) !== null) {
    out.push(m)
    if (m[0].length === 0) g.lastIndex++
  }
  return out
}

export const g = (m: RegExpExecArray | RegExpMatchArray | null | undefined, i: number): string => (m?.[i] ?? '')
export const mStart = (m: RegExpExecArray) => m.index
export const mEnd = (m: RegExpExecArray) => m.index + m[0].length - 1

export function toNum(s: string | null | undefined): number | null {
  if (s == null) return null
  const t = s.trim()
  if (t === '' || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export function toInt(s: string | null | undefined): number | null {
  if (s == null || !/^[+-]?\d+$/.test(s)) return null
  const n = Number(s)
  return Number.isSafeInteger(n) ? n : null
}

const isDigitCh = (c: string) => /\p{Nd}/u.test(c)
const isLetterCh = (c: string) => /\p{L}/u.test(c)
export const countIf = (s: string, f: (c: string) => boolean) => [...s].filter(f).length
export const isBlank = (s: string) => s.trim() === ''
export const lines = (s: string) => s.split(/\r\n|\n|\r/)
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

const digitLookalikes: Record<string, string> = {
  O: '0', o: '0', D: '0', Q: '0',
  I: '1', l: '1', '|': '1', i: '1', '!': '1',
  S: '5', s: '5', B: '8', Z: '2', z: '2',
}

export const Num = {
  fixDigits(token: string): string {
    const digits = countIf(token, isDigitCh)
    const look = countIf(token, (c) => c in digitLookalikes)
    const otherLetters = countIf(token, (c) => isLetterCh(c) && !(c in digitLookalikes))
    if (digits === 0 || otherLetters > 0 || digits < look * 2) return token
    return [...token].map((c) => digitLookalikes[c] ?? c).join('')
  },

  fixDigitsInText(text: string): string {
    return text.replace(/\S+/g, (t) => Num.fixDigits(t))
  },

  amountRe: /(?<![\d.,])(?:(?:RS|PKR)\.?\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*\/-)?(?!\d)/i,

  parseAmount(raw: string): number | null {
    const m = Num.amountRe.exec(raw.trim())
    if (!m) return null
    const whole = g(m, 1).replace(/,/g, '')
    const frac = g(m, 2)
    return toNum(frac === '' ? whole : `${whole}.${frac}`)
  },

  amounts(text: string): Found<number>[] {
    const dateRanges = Dates.findAll(text)
    const out: Found<number>[] = []
    for (const m of allMatches(Num.amountRe, text)) {
      const s = mStart(m)
      const e = mEnd(m)
      if (dateRanges.some((d) => d.start <= s && e <= d.end)) continue
      const whole = g(m, 1).replace(/,/g, '')
      const frac = g(m, 2)
      const v = toNum(frac === '' ? whole : `${whole}.${frac}`)
      if (v != null) out.push({ value: v, start: s, end: e, raw: m[0] })
    }
    return out
  },

  integers(text: string): Found<number>[] {
    return allMatches(/(?<![\d.,])\d+(?![\d.,]\d)/, text)
      .map((m) => ({ value: Number(m[0]), start: mStart(m), end: mEnd(m), raw: m[0] }))
      .filter((f) => Number.isSafeInteger(f.value))
  },
}

const monthNames: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
}
const fullMonths = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER']

function yearOf(raw: string): number | null {
  const y = toInt(raw)
  if (y == null) return null
  const full = raw.length === 2 ? 2000 + y : y
  return full >= 1990 && full <= 2100 ? full : null
}

function dateOf(y: number | null, m: number | null, d: number | null): LocalDate | null {
  if (y == null || m == null || d == null) return null
  return ldOf(y, m, d)
}

const ymdRe = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/
const dmyNumericRe = /(?<![\d.])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?![\d.]\d)/
const dMonYRe = /(?<![A-Za-z0-9])(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*(?:of\s+)?([A-Za-z0][A-Za-z0]{2,8})[\s\-/.,']*(\d{4}|\d{2})(?!\d)/i
const monDYRe = /(?<![A-Za-z])([A-Za-z0][A-Za-z]{2,8})[\s.-]*(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/i
const monthTokenRe = /(?<![A-Za-z])([A-Za-z0]{3,9})[\s\-/.']{0,2}(\d{4}|\d{2})(?!\d)/

export const Dates = {
  monthOf(token: string): number | null {
    const t = token.toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').replace(/[^\p{L}]/gu, '')
    if (t.length < 3) return null
    const month = monthNames[t.slice(0, 3)]
    if (!month) return null
    const full = fullMonths[month - 1]
    return t.length === 3 || full.startsWith(t) || t === 'SEPT' ? month : null
  },

  findAll(text: string): Found<LocalDate>[] {
    const found: Found<LocalDate>[] = []
    const add = (d: LocalDate | null, m: RegExpExecArray) => {
      if (d) found.push({ value: d, start: mStart(m), end: mEnd(m), raw: m[0] })
    }
    for (const m of allMatches(ymdRe, text)) add(dateOf(toInt(g(m, 1)), toInt(g(m, 2)), toInt(g(m, 3))), m)
    for (const m of allMatches(dmyNumericRe, text)) {
      const a = Number(g(m, 1))
      const b = Number(g(m, 2))
      const y = yearOf(g(m, 3))
      add(b > 12 && a <= 12 ? dateOf(y, a, b) : dateOf(y, b, a), m)
    }
    for (const m of allMatches(dMonYRe, text)) add(dateOf(yearOf(g(m, 3)), Dates.monthOf(g(m, 2)), toInt(g(m, 1))), m)
    for (const m of allMatches(monDYRe, text)) add(dateOf(yearOf(g(m, 3)), Dates.monthOf(g(m, 1)), toInt(g(m, 2))), m)
    const result: Found<LocalDate>[] = []
    // stable sort by length descending (Kotlin sortedByDescending is stable)
    const byLen = found.map((f, i) => [f, i] as const).sort((x, y) => (y[0].end - y[0].start) - (x[0].end - x[0].start) || x[1] - y[1])
    for (const [f] of byLen) {
      if (!result.some((r) => r.start <= f.end && f.start <= r.end)) result.push(f)
    }
    return result.sort((a, b) => a.start - b.start)
  },

  parse(text: string): LocalDate | null {
    return Dates.findAll(text)[0]?.value ?? null
  },

  findMonths(text: string): Found<YearMonth>[] {
    const out: Found<YearMonth>[] = []
    for (const m of allMatches(monthTokenRe, text)) {
      const month = Dates.monthOf(g(m, 1))
      if (month == null) continue
      const y = yearOf(g(m, 2))
      if (y == null) continue
      out.push({ value: ymFrom(y, month), start: mStart(m), end: mEnd(m), raw: m[0] })
    }
    return out
  },
}

// ------------------------------------------------------------------ labels

const tokenRe = /[A-Za-z0-9|!]+/g

function normWord(w: string): string {
  return [...w.toUpperCase()]
    .map((c) => (c === '0' ? 'O' : c === '1' || c === '|' || c === '!' ? 'I' : c === '5' ? 'S' : c))
    .filter(isLetterCh)
    .join('')
}

export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[b.length]
}

function wordMatches(actual: string, expected: string): boolean {
  const a = normWord(actual)
  const e = normWord(expected)
  if (a === e) return true
  if (e.length < 4) return false
  return editDistance(a, e) <= 1
}

export interface Range {
  start: number
  end: number
}

export const Labels = {
  find(row: string, ...variants: string[]): Range | null {
    const tokens = [...row.matchAll(tokenRe)].map((m) => ({ v: m[0], start: m.index!, end: m.index! + m[0].length - 1 }))
    let best: Range | null = null
    for (const variant of variants) {
      const words = variant.split(' ').filter((w) => w.trim() !== '')
      for (let i = 0; i < tokens.length; i++) {
        if (i + words.length > tokens.length) break
        if (words.every((w, k) => wordMatches(tokens[i + k].v, w))) {
          const r = { start: tokens[i].start, end: tokens[i + words.length - 1].end }
          if (best == null || r.start < best.start) best = r
          break
        }
      }
    }
    return best
  },
  contains(row: string, ...variants: string[]): boolean {
    return Labels.find(row, ...variants) != null
  },
  after(row: string, r: Range): string {
    return r.end + 1 >= row.length ? '' : row.slice(r.end + 1)
  },
}

// ------------------------------------------------------------------ OCR document

export interface OcrBox {
  left: number
  top: number
  right: number
  bottom: number
}

export interface OcrLine {
  text: string
  box?: OcrBox | null
}

export interface OcrDocument {
  lines: OcrLine[]
  imageWidth?: number
  imageHeight?: number
}

export const COLUMN_GAP = '   '

export function docFromText(text: string): OcrDocument {
  return { lines: lines(text).map((t) => ({ text: t })) }
}

export const plainText = (doc: OcrDocument) => doc.lines.map((l) => l.text).join('\n')

const boxHeight = (b: OcrBox) => b.bottom - b.top
const centerY = (b: OcrBox) => Math.trunc((b.top + b.bottom) / 2)

/** Reading-order rows rebuilt from line positions (see OcrDocument.rows() in the app). */
export function rows(doc: OcrDocument): string[] {
  if (!doc.lines.some((l) => l.box)) return doc.lines.map((l) => l.text).filter((t) => !isBlank(t))
  const boxed = doc.lines.filter((l) => l.box && !isBlank(l.text)).sort((a, b) => centerY(a.box!) - centerY(b.box!))
  const out: OcrLine[][] = []
  for (const line of boxed) {
    const row = out[out.length - 1]
    if (row && belongsToRow(row, line.box!)) row.push(line)
    else out.push([line])
  }
  const rebuilt = out.map((r) => [...r].sort((a, b) => a.box!.left - b.box!.left).map((l) => l.text.trim()).join(COLUMN_GAP))
  const unboxed = doc.lines.filter((l) => !l.box && !isBlank(l.text)).map((l) => l.text)
  return [...rebuilt, ...unboxed]
}

function belongsToRow(row: OcrLine[], box: OcrBox): boolean {
  const top = Math.min(...row.map((l) => l.box!.top))
  const bottom = Math.max(...row.map((l) => l.box!.bottom))
  const band = bottom - top
  const overlap = Math.max(0, Math.min(bottom, box.bottom) - Math.max(top, box.top))
  const minH = Math.max(1, Math.min(band, boxHeight(box)))
  const cy = centerY(box)
  return cy >= top && cy <= bottom && overlap * 2 >= minH
}

export const rowText = (doc: OcrDocument) => rows(doc).join('\n')
