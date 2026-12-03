// Dates without time zones, like java.time.LocalDate / LocalDateTime in the app.
// LocalDate = "YYYY-MM-DD", YearMonth = "YYYY-MM", LDT = "naive local" milliseconds
// (wall-clock time stored as if it were UTC, so day maths never shifts with time zones or DST).

export type LocalDate = string
export type YearMonth = string
export type LDT = number

export const DAY_MS = 86_400_000

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

export function ldOf(y: number, m: number, d: number): LocalDate | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null
  if (m < 1 || m > 12 || d < 1) return null
  if (d > monthLength(y, m)) return null
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`
}

export function isLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  return ldOf(y, m, d) === s
}

export function monthLength(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function ldParts(ld: LocalDate): [number, number, number] {
  const [y, m, d] = ld.split('-').map(Number)
  return [y, m, d]
}

export function ldToMs(ld: LocalDate): number {
  const [y, m, d] = ldParts(ld)
  return Date.UTC(y, m - 1, d)
}

export function msToLd(ms: number): LocalDate {
  return new Date(Math.floor(ms / DAY_MS) * DAY_MS).toISOString().slice(0, 10)
}

export function addDays(ld: LocalDate, n: number): LocalDate {
  return msToLd(ldToMs(ld) + Math.round(n) * DAY_MS)
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  return Math.round((ldToMs(b) - ldToMs(a)) / DAY_MS)
}

export function nowLdt(): LDT {
  const now = new Date()
  return now.getTime() - now.getTimezoneOffset() * 60_000
}

export function todayLd(): LocalDate {
  return msToLd(nowLdt())
}

export function atTime(ld: LocalDate, h = 0, m = 0): LDT {
  return ldToMs(ld) + h * 3_600_000 + m * 60_000
}

export function ldtDate(t: LDT): LocalDate {
  return msToLd(t)
}

export function ldtHour(t: LDT): number {
  return new Date(t).getUTCHours()
}

export function ldtMinute(t: LDT): number {
  return new Date(t).getUTCMinutes()
}

/** Naive local LDT -> real instant (for display with the browser clock). */
export function ldtFromInput(value: string): LDT | null {
  // "YYYY-MM-DDTHH:MM" from <input type="datetime-local">
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!m) return null
  const ld = ldOf(+m[1], +m[2], +m[3])
  return ld ? atTime(ld, +m[4], +m[5]) : null
}

export function ldtToInput(t: LDT): string {
  return new Date(t).toISOString().slice(0, 16)
}

export function dayOfMonth(ld: LocalDate): number {
  return ldParts(ld)[2]
}

/** 1 = Monday … 7 = Sunday (ISO, like java.time). */
export function dayOfWeek(ld: LocalDate): number {
  const d = new Date(ldToMs(ld)).getUTCDay()
  return d === 0 ? 7 : d
}

export function withDayOfMonth(ld: LocalDate, day: number): LocalDate {
  const [y, m] = ldParts(ld)
  return ldOf(y, m, Math.min(day, monthLength(y, m)))!
}

export function ymOf(ld: LocalDate): YearMonth {
  return ld.slice(0, 7)
}

export function ymParts(ym: YearMonth): [number, number] {
  const [y, m] = ym.split('-').map(Number)
  return [y, m]
}

export function ymFrom(y: number, m: number): YearMonth {
  return `${pad(y, 4)}-${pad(m)}`
}

export function isYearMonth(s: unknown): s is YearMonth {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s)
}

export function ymAdd(ym: YearMonth, n: number): YearMonth {
  const [y, m] = ymParts(ym)
  const idx = y * 12 + (m - 1) + n
  return ymFrom(Math.floor(idx / 12), (idx % 12) + 1)
}

export function ymFirstDay(ym: YearMonth): LocalDate {
  return `${ym}-01`
}

export function ymLength(ym: YearMonth): number {
  const [y, m] = ymParts(ym)
  return monthLength(y, m)
}

export function ymLastDay(ym: YearMonth): LocalDate {
  return `${ym}-${pad(ymLength(ym))}`
}

export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
