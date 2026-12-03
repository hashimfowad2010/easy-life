// Shared Limit Engine: "warn before the point of no return". Port of core/limits/LimitEngine.kt.
import { DAY_MS, atTime, ldtDate, type LDT, type LocalDate } from '../time'

export type LimitMode = 'CUMULATIVE_READING' | 'ADDITIVE_AMOUNT'
export type Risk = 'SAFE' | 'WATCH' | 'DANGER' | 'CROSSED'
export type RateConfidence = 'NONE' | 'PRIOR' | 'LOW' | 'MEDIUM' | 'HIGH'

export interface Observation {
  at: LDT
  value: number
  id?: number
}

export interface LimitInput {
  limit: number
  buffer?: number
  periodStart: LocalDate
  /** Inclusive end of the period. */
  periodEnd: LocalDate
  mode: LimitMode
  baseline?: number | null
  observations: Observation[]
  now: LDT
  meterDigits?: number | null
  priorDailyRate?: number | null
  halfLifeDays?: number
  watchRatio?: number
}

export type LimitIssue =
  | { kind: 'NeedMoreReadings' }
  | { kind: 'ReadingWentDown'; at: LDT; previous: number; current: number; id?: number }
  | { kind: 'RolloverAssumed'; at: LDT }
  | { kind: 'LongGap'; days: number }
  | { kind: 'PeriodEnded' }

export interface LimitStatus {
  limit: number
  buffer: number
  usedSoFar: number
  daysElapsed: number
  daysRemaining: number
  dailyRate: number | null
  rateConfidence: RateConfidence
  projectedAtPeriodEnd: number | null
  risk: Risk
  dailyAllowance: number | null
  projectedCrossDate: LocalDate | null
  issues: LimitIssue[]
  now: LDT
}

export const remaining = (s: LimitStatus) => s.limit - s.usedSoFar
export const fractionUsed = (s: LimitStatus) => (s.limit <= 0 ? 0 : s.usedSoFar / s.limit)
export function projectedWithDelay(s: LimitStatus, extraDays: number): number | null {
  return s.dailyRate == null ? null : s.usedSoFar + s.dailyRate * (s.daysRemaining + extraDays)
}

const MIN_INTERVAL_DAYS = 0.25
const LONG_GAP_DAYS = 10

export const days = (from: LDT, to: LDT) => Math.trunc((to - from) / 1000) / 86_400

export function riskFor(used: number, projected: number | null, input: LimitInput): Risk {
  const watch = input.watchRatio ?? 0.9
  const buffer = input.buffer ?? 0
  if (used > input.limit) return 'CROSSED'
  if (projected == null) return used > watch * input.limit ? 'WATCH' : 'SAFE'
  if (projected > input.limit) return 'DANGER'
  if (projected > watch * input.limit) return 'WATCH'
  if (buffer > 0 && projected > input.limit - buffer) return 'WATCH'
  return 'SAFE'
}

interface Usage {
  used: number
  rate: number | null
  confidence: RateConfidence
}

export function evaluateLimit(input: LimitInput): LimitStatus {
  const buffer = input.buffer ?? 0
  const start = atTime(input.periodStart)
  const end = atTime(input.periodEnd) + DAY_MS - 1
  const now = input.now < start ? start : input.now
  const issues: LimitIssue[] = []
  if (now > end) issues.push({ kind: 'PeriodEnded' })

  const daysElapsed = days(start, Math.min(now, end))
  const daysRemaining = Math.max(0, days(now, end))

  const usage =
    input.mode === 'CUMULATIVE_READING'
      ? cumulativeUsage(input, start, now, issues)
      : additiveUsage(input, start, now, daysElapsed)

  let rate = usage.rate
  let confidence = usage.confidence
  if (rate == null && input.priorDailyRate != null && input.priorDailyRate >= 0) {
    rate = input.priorDailyRate
    confidence = 'PRIOR'
  }
  const used = usage.used
  const projected = rate != null ? used + rate * daysRemaining : null
  const risk = riskFor(used, projected, input)
  const allowance = daysRemaining > 0 ? Math.max(0, (input.limit - buffer - used) / Math.max(1, daysRemaining)) : null

  let crossDate: LocalDate | null = null
  if (rate != null && rate > 0 && used <= input.limit) {
    const daysToCross = (input.limit - used) / rate
    const crossAt = now + Math.trunc(daysToCross * 86_400) * 1000
    if (crossAt <= end) crossDate = ldtDate(crossAt)
  }

  return {
    limit: input.limit,
    buffer,
    usedSoFar: used,
    daysElapsed,
    daysRemaining,
    dailyRate: rate,
    rateConfidence: confidence,
    projectedAtPeriodEnd: projected,
    risk,
    dailyAllowance: allowance,
    projectedCrossDate: crossDate,
    issues,
    now,
  }
}

function cumulativeUsage(input: LimitInput, start: LDT, now: LDT, issues: LimitIssue[]): Usage {
  const sorted = input.observations.filter((o) => o.at >= start && o.at <= now).sort((a, b) => a.at - b.at)
  const points: { at: LDT; value: number }[] = []
  if (input.baseline != null) points.push({ at: atTime(input.periodStart, 12), value: input.baseline })

  let offset = 0
  for (const obs of sorted) {
    const last = points[points.length - 1]
    let value = obs.value + offset
    if (last && value < last.value) {
      const max = input.meterDigits != null ? 10 ** input.meterDigits : null
      const rawLast = last.value - offset
      if (max != null && rawLast > 0.8 * max && obs.value < 0.2 * max) {
        offset += max
        value = obs.value + offset
        issues.push({ kind: 'RolloverAssumed', at: obs.at })
      } else {
        issues.push({ kind: 'ReadingWentDown', at: obs.at, previous: rawLast, current: obs.value, id: obs.id })
        continue
      }
    }
    if (last && days(last.at, obs.at) < MIN_INTERVAL_DAYS) points[points.length - 1] = { at: obs.at, value }
    else points.push({ at: obs.at, value })
  }

  if (points.length < 2) {
    issues.push({ kind: 'NeedMoreReadings' })
    return { used: 0, rate: null, confidence: 'NONE' }
  }
  const used = points[points.length - 1].value - points[0].value
  const halfLife = input.halfLifeDays ?? 7
  let weightSum = 0
  let weighted = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const span = days(a.at, b.at)
    if (span <= 0) continue
    if (span > LONG_GAP_DAYS) issues.push({ kind: 'LongGap', days: Math.trunc(span) })
    const mid = a.at + Math.trunc((span * 86_400) / 2) * 1000
    const age = Math.max(0, days(mid, now))
    const w = span * 0.5 ** (age / halfLife)
    weighted += w * ((b.value - a.value) / span)
    weightSum += w
  }
  const rate = weightSum > 0 ? weighted / weightSum : null
  const totalSpan = days(points[0].at, points[points.length - 1].at)
  const confidence: RateConfidence =
    rate == null ? 'NONE' : totalSpan < 2 ? 'LOW' : totalSpan < 7 || points.length < 3 ? 'MEDIUM' : 'HIGH'
  return { used, rate, confidence }
}

function additiveUsage(input: LimitInput, start: LDT, now: LDT, daysElapsed: number): Usage {
  const inPeriod = input.observations.filter((o) => o.at >= start && o.at <= now)
  const used = inPeriod.reduce((s, o) => s + o.value, 0)
  const elapsedWholeDays = Math.max(1, Math.ceil(daysElapsed))
  if (inPeriod.length === 0 && daysElapsed < 1) return { used: 0, rate: null, confidence: 'NONE' }
  const perDay = new Array<number>(elapsedWholeDays).fill(0)
  for (const o of inPeriod) {
    const idx = Math.min(Math.max(Math.trunc(days(start, o.at)), 0), elapsedWholeDays - 1)
    perDay[idx] += o.value
  }
  const halfLife = input.halfLifeDays ?? 7
  let weightSum = 0
  let weighted = 0
  for (let i = 0; i < perDay.length; i++) {
    const age = elapsedWholeDays - 1 - i
    const w = 0.5 ** (age / halfLife)
    weighted += w * perDay[i]
    weightSum += w
  }
  const ewma = weighted / weightSum
  const plain = used / elapsedWholeDays
  const rate = elapsedWholeDays < 7 ? (ewma + plain) / 2 : ewma
  const confidence: RateConfidence = elapsedWholeDays < 3 ? 'LOW' : elapsedWholeDays < 10 ? 'MEDIUM' : 'HIGH'
  return { used, rate, confidence }
}
