// Tariffs, protected status, meter dashboard and appliance advisor.
// Ports of Tariff.kt, MeterDashboard.kt and ApplianceAdvisor.kt (same maths, same edge cases).
import { addDays, daysBetween, ldtDate, ymAdd, cmp, type LDT, type LocalDate, type YearMonth } from '../time'
import { evaluateLimit, projectedWithDelay, type LimitStatus, type Observation } from './limitEngine'

export interface Slab {
  from: number
  to: number | null
  rate: number
}

export interface TariffConfig {
  version: string
  effective_from: string
  updated_on: string
  source_note: string
  lifeline: Slab[]
  protected: Slab[]
  non_protected: Slab[]
  billing_mode?: Record<string, string>
  fixed_charges?: unknown
  taxes_and_adjustments_multiplier?: number
  protected_threshold?: number
  protected_lookback_months?: number
  lifeline_threshold?: number
}

export type ConsumerCategory = 'LIFELINE' | 'PROTECTED' | 'NON_PROTECTED'
export type BillingMode = 'INCREMENTAL' | 'SINGLE_SLAB'

export interface BillLine {
  units: number
  rate: number
  amount: number
}

export interface BillEstimate {
  units: number
  category: ConsumerCategory
  mode: BillingMode
  energyCharge: number
  fixedCharge: number
  multiplier: number
  total: number
  needsVerification: boolean
  lines: BillLine[]
}

export const roundRupees = (v: number) => Math.round(v)

export class TariffCalculator {
  readonly config: TariffConfig
  constructor(config: TariffConfig) {
    this.config = config
  }

  get protectedThreshold(): number {
    return this.config.protected_threshold ?? 200
  }

  private get lifelineThreshold(): number {
    return this.config.lifeline_threshold ?? 100
  }

  slabsFor(c: ConsumerCategory): Slab[] {
    return c === 'LIFELINE' ? this.config.lifeline : c === 'PROTECTED' ? this.config.protected : this.config.non_protected
  }

  modeFor(category: ConsumerCategory, override?: BillingMode | null): [BillingMode, boolean] {
    if (override) return [override, false]
    const key = category === 'LIFELINE' ? 'lifeline' : category === 'PROTECTED' ? 'protected' : 'non_protected'
    const raw = this.config.billing_mode?.[key]
    const v = raw?.toLowerCase()
    if (v === 'incremental' || v == null) return ['INCREMENTAL', raw == null && category === 'NON_PROTECTED']
    if (v === 'single_slab') return ['SINGLE_SLAB', false]
    return ['SINGLE_SLAB', true]
  }

  private get fixedChargeValue(): number | null {
    const f = this.config.fixed_charges
    if (typeof f === 'number') return f
    if (typeof f === 'string' && f.trim() !== '' && !isNaN(Number(f))) return Number(f)
    return null
  }

  estimate(units: number, status: ConsumerCategory, modeOverride?: BillingMode | null, calibrationMultiplier?: number | null): BillEstimate {
    const u = Math.max(0, Math.trunc(units))
    const effective = this.effectiveCategory(u, status)
    const [mode, verify] = this.modeFor(effective, modeOverride)
    const slabs = this.slabsFor(effective)
    const lines = mode === 'INCREMENTAL' ? incremental(u, slabs) : singleSlab(u, slabs)
    const energy = lines.reduce((s, l) => s + l.amount, 0)
    const fixed = u === 0 ? 0 : (this.fixedChargeValue ?? 0)
    const multiplier = calibrationMultiplier ?? this.config.taxes_and_adjustments_multiplier ?? 1
    return {
      units: u,
      category: effective,
      mode,
      energyCharge: energy,
      fixedCharge: fixed,
      multiplier,
      total: roundRupees((energy + fixed) * multiplier),
      needsVerification: verify || this.fixedChargeValue == null,
      lines,
    }
  }

  effectiveCategory(units: number, status: ConsumerCategory): ConsumerCategory {
    if (status === 'LIFELINE') {
      if (units <= this.lifelineThreshold) return 'LIFELINE'
      if (units <= this.protectedThreshold) return 'PROTECTED'
      return 'NON_PROTECTED'
    }
    if (status === 'PROTECTED') return units <= this.protectedThreshold ? 'PROTECTED' : 'NON_PROTECTED'
    return 'NON_PROTECTED'
  }

  calibrate(units: number, status: ConsumerCategory, actualPayable: number, modeOverride?: BillingMode | null): number | null {
    if (units <= 0 || actualPayable <= 0) return null
    const base = this.estimate(units, status, modeOverride, 1)
    const raw = base.energyCharge + base.fixedCharge
    if (raw <= 0) return null
    const m = actualPayable / raw
    return m >= 0.7 && m <= 3.5 ? m : null
  }

  nextBoundary(units: number, category: ConsumerCategory): number | null {
    const s = this.slabsFor(category).find((x) => x.to != null && units <= x.to)
    return s?.to ?? null
  }
}

function incremental(units: number, slabs: Slab[]): BillLine[] {
  const lines: BillLine[] = []
  let remaining = units
  for (const slab of [...slabs].sort((a, b) => a.from - b.from)) {
    if (remaining <= 0) break
    const size = slab.to == null ? remaining : slab.to - slab.from + 1
    const take = Math.min(size, remaining)
    lines.push({ units: take, rate: slab.rate, amount: take * slab.rate })
    remaining -= take
  }
  if (remaining > 0) {
    const rate = [...slabs].sort((a, b) => b.from - a.from)[0].rate
    lines.push({ units: remaining, rate, amount: remaining * rate })
  }
  return lines
}

function singleSlab(units: number, slabs: Slab[]): BillLine[] {
  if (units === 0) return []
  const sorted = [...slabs].sort((a, b) => a.from - b.from)
  const slab = sorted.find((s) => units >= s.from && (s.to == null || units <= s.to)) ?? sorted[sorted.length - 1]
  return [{ units, rate: slab.rate, amount: units * slab.rate }]
}

// ------------------------------------------------------------------ protected status

export interface MonthUsage {
  month: YearMonth
  units: number
}

export interface ProtectedStatus {
  isProtected: boolean | null
  monthsChecked: MonthUsage[]
  crossedMonths: MonthUsage[]
  canReturnFrom: YearMonth | null
  monthsOfHistory: number
}

export function evaluateProtected(history: MonthUsage[], threshold = 200, lookback = 6): ProtectedStatus {
  const byMonthMap = new Map<string, MonthUsage>()
  for (const h of history) byMonthMap.set(h.month, h) // last wins, like groupBy { }.last()
  const byMonth = [...byMonthMap.values()].sort((a, b) => cmp(b.month, a.month))
  // Calendar months, not rows: with gaps in the history an old crossing must not count for longer than it does.
  const latest = byMonth[0]?.month ?? null
  const recent = latest == null ? [] : byMonth.filter((m) => m.month > ymAdd(latest, -lookback))
  const crossed = recent.filter((m) => m.units > threshold)
  const isProtected = crossed.length > 0 ? false : recent.length < lookback ? null : true
  let canReturn: YearMonth | null = null
  if (crossed.length > 0) {
    const maxCrossed = crossed.map((c) => c.month).sort(cmp).pop()!
    canReturn = ymAdd(maxCrossed, lookback + 1)
    if (latest != null && !(canReturn > latest)) canReturn = null
  }
  return {
    isProtected,
    monthsChecked: recent,
    crossedMonths: [...crossed].sort((a, b) => cmp(a.month, b.month)),
    canReturnFrom: canReturn,
    monthsOfHistory: byMonth.length,
  }
}

// ------------------------------------------------------------------ meter dashboard

export interface MeterReading {
  at: LDT
  value: number
  id: number
}

export interface DashboardInput {
  meterId: number
  limitUnits: number
  safetyBuffer: number
  cycleStartDate: LocalDate | null
  cycleStartReading: number | null
  expectedReadingDate: LocalDate | null
  categoryOverride: ConsumerCategory | null
  billingModeOverride: BillingMode | null
  calibrationMultiplier: number | null
  meterDigits: number
  readings: MeterReading[]
  history: MonthUsage[]
  now: LDT
}

export interface MeterDashboard {
  meterId: number
  limit: number
  buffer: number
  cycleStart: LocalDate | null
  cycleEnd: LocalDate | null
  status: LimitStatus | null
  protected: ProtectedStatus
  category: ConsumerCategory
  categoryIsAssumed: boolean
  projectedUnits: number | null
  estimateUnder: BillEstimate | null
  estimateOver: BillEstimate | null
  sixMonthExtra: number | null
  nextBoundary: number | null
  slip: [number, number][]
  lastReadingAt: LDT | null
  lastReading: number | null
  daysSinceLastReading: number | null
  needsBaseline: boolean
  readingOverdue: boolean
}

export function computeDashboard(input: DashboardInput, tariff: TariffCalculator): MeterDashboard {
  const protectedStatus = evaluateProtected(input.history, tariff.protectedThreshold)
  const category: ConsumerCategory =
    input.categoryOverride ?? (protectedStatus.isProtected === false ? 'NON_PROTECTED' : 'PROTECTED')
  const assumed = input.categoryOverride == null && protectedStatus.isProtected == null

  const firstReading = [...input.readings].sort((a, b) => a.at - b.at)[0]
  const start = input.cycleStartDate ?? (firstReading ? ldtDate(firstReading.at) : null)
  const end = input.expectedReadingDate ?? (start ? addDays(start, 30) : null)
  const baseline = input.cycleStartReading ?? (input.cycleStartDate == null ? (firstReading?.value ?? null) : null)
  const needsBaseline = input.cycleStartReading == null

  const lastBillMonth = [...input.history].sort((a, b) => cmp(b.month, a.month))[0]
  const priorRate = lastBillMonth ? lastBillMonth.units / 30 : null

  let status: LimitStatus | null = null
  if (start != null && end != null) {
    const observations: Observation[] = input.readings
      .filter((r) => input.cycleStartDate == null || ldtDate(r.at) >= start)
      .filter((r) => !(baseline != null && input.cycleStartDate == null && r.id === firstReading?.id))
      .map((r) => ({ at: r.at, value: r.value, id: r.id }))
    status = evaluateLimit({
      limit: input.limitUnits,
      buffer: input.safetyBuffer,
      periodStart: start,
      periodEnd: end,
      mode: 'CUMULATIVE_READING',
      baseline,
      observations,
      now: input.now,
      meterDigits: input.meterDigits,
      priorDailyRate: priorRate,
    })
  }

  const projected = status?.projectedAtPeriodEnd != null ? Math.ceil(status.projectedAtPeriodEnd - 1e-9) : null
  const limit = input.limitUnits
  // A household that has lost protected status pays the higher rates under 200 units too: never promise it less.
  const estimateUnder = tariff.estimate(Math.min(projected ?? limit, limit), category === 'NON_PROTECTED' ? 'NON_PROTECTED' : 'PROTECTED', input.billingModeOverride, input.calibrationMultiplier)
  const overUnits = projected != null && projected > limit ? projected : limit + 1
  const estimateOver = tariff.estimate(overUnits, category, input.billingModeOverride, input.calibrationMultiplier)

  const positives = protectedStatus.monthsChecked.map((m) => m.units).filter((u) => u > 0)
  const typical = positives.length ? Math.round(positives.reduce((a, b) => a + b, 0) / positives.length) : (projected ?? limit)
  const typicalCapped = Math.min(typical, limit)
  let sixMonth: number | null = null
  if (category === 'PROTECTED' || category === 'LIFELINE') {
    const p = tariff.estimate(typicalCapped, 'PROTECTED', input.billingModeOverride, input.calibrationMultiplier).total
    const np = tariff.estimate(typicalCapped, 'NON_PROTECTED', input.billingModeOverride, input.calibrationMultiplier).total
    sixMonth = Math.max(0, (np - p) * 6)
  }

  const used = status ? Math.round(status.usedSoFar) : 0
  const boundary = category === 'NON_PROTECTED' ? tariff.nextBoundary(Math.max(used, projected ?? used), 'NON_PROTECTED') : limit

  const slip: [number, number][] = []
  if (status?.dailyRate != null && status.daysRemaining > 0) {
    for (let d = 1; d <= 5; d++) {
      const v = projectedWithDelay(status, d)
      if (v != null) slip.push([d, v])
    }
  }

  const last = [...input.readings].sort((a, b) => b.at - a.at)[0]
  const today = ldtDate(input.now)
  const daysSince = last ? daysBetween(ldtDate(last.at), today) : null
  const overdue = end != null && today > addDays(end, 2)

  return {
    meterId: input.meterId,
    limit,
    buffer: input.safetyBuffer,
    cycleStart: start,
    cycleEnd: end,
    status,
    protected: protectedStatus,
    category,
    categoryIsAssumed: assumed,
    projectedUnits: projected,
    estimateUnder,
    estimateOver,
    sixMonthExtra: sixMonth,
    nextBoundary: boundary,
    slip,
    lastReadingAt: last?.at ?? null,
    lastReading: last?.value ?? null,
    daysSinceLastReading: daysSince,
    needsBaseline,
    readingOverdue: overdue,
  }
}

/** Daily units between consecutive readings, for the history chart. */
export function dailyUsage(readings: MeterReading[], baseline: [LDT, number] | null): [LocalDate, number][] {
  const points: [LDT, number][] = [...(baseline ? [baseline] : []), ...[...readings].sort((a, b) => a.at - b.at).map((r) => [r.at, r.value] as [LDT, number])]
  const out: [LocalDate, number][] = []
  for (let i = 1; i < points.length; i++) {
    const [a, va] = points[i - 1]
    const [b, vb] = points[i]
    const d = Math.max(1, daysBetween(ldtDate(a), ldtDate(b)))
    if (vb < va) continue
    out.push([ldtDate(b), (vb - va) / d])
  }
  return out
}

// ------------------------------------------------------------------ appliance advisor

export interface ApplianceTypeInfo {
  defaultWatts: number
  defaultHours: number
  canCut: boolean
  stepHours: number
}

const A = (w: number, h: number, step = 1, canCut = true): ApplianceTypeInfo => ({ defaultWatts: w, defaultHours: h, canCut, stepHours: step })

export const APPLIANCE_TYPES = {
  AC_1_TON: A(1100, 6, 1.5),
  AC_1_5_TON: A(1600, 6, 1.5),
  AC_1_TON_INVERTER: A(650, 8, 1.5),
  AC_1_5_TON_INVERTER: A(950, 8, 1.5),
  FRIDGE: A(110, 24, 1, false),
  FRIDGE_INVERTER: A(60, 24, 1, false),
  DEEP_FREEZER: A(130, 24, 1, false),
  WATER_MOTOR: A(750, 1, 0.5),
  IRON: A(1000, 0.5, 0.25),
  WASHING_MACHINE: A(500, 1, 0.5),
  CEILING_FAN: A(75, 12, 2),
  INVERTER_FAN: A(35, 12, 2),
  PEDESTAL_FAN: A(60, 6, 2),
  AIR_COOLER: A(180, 8, 2),
  LED_LIGHT: A(12, 6, 2),
  TUBE_LIGHT: A(40, 6, 2),
  ENERGY_SAVER: A(25, 6, 2),
  ELECTRIC_GEYSER: A(2000, 1, 0.5),
  ROOM_HEATER: A(1000, 3, 1),
  TV: A(90, 5, 1),
  COMPUTER: A(150, 4, 1),
  MICROWAVE: A(1200, 0.25, 1, false),
  ELECTRIC_KETTLE: A(1500, 0.25, 1, false),
  UPS_CHARGING: A(150, 6, 1, false),
  OTHER: A(100, 2),
} as const

export type ApplianceType = keyof typeof APPLIANCE_TYPES

export interface Appliance {
  id: number
  type: ApplianceType
  label: string
  watts: number
  quantity: number
  hoursPerDay: number
}

export const unitsPerDay = (a: Appliance) => (a.watts * a.quantity * a.hoursPerDay) / 1000

export interface CutSuggestion {
  applianceId: number
  type: ApplianceType
  label: string
  reduceHours: number
  unitsSavedPerDay: number
}

export interface ApplianceAdvice {
  estimatedUnitsPerDay: number
  breakdown: [Appliance, number][]
  neededSavingPerDay: number
  suggestions: CutSuggestion[]
}

function minimumHours(t: ApplianceType): number {
  if (t === 'CEILING_FAN' || t === 'INVERTER_FAN') return 4
  if (t === 'LED_LIGHT' || t === 'TUBE_LIGHT' || t === 'ENERGY_SAVER') return 2
  return 0
}

function roundUpTo(value: number, step: number): number {
  const steps = Math.ceil(value / step - 1e-9)
  return Math.max(step, steps * step)
}

export function adviseAppliances(appliances: Appliance[], currentDailyRate: number | null, dailyAllowance: number | null): ApplianceAdvice {
  const breakdown = appliances.map((a) => [a, unitsPerDay(a)] as [Appliance, number]).sort((x, y) => y[1] - x[1])
  const estimate = breakdown.reduce((s, b) => s + b[1], 0)
  const actual = currentDailyRate ?? estimate
  const needed = dailyAllowance == null ? 0 : Math.max(0, actual - dailyAllowance)
  const suggestions: CutSuggestion[] = []
  let covered = 0
  for (const [a, perDay] of breakdown) {
    const info = APPLIANCE_TYPES[a.type] ?? APPLIANCE_TYPES.OTHER
    if (!info.canCut || perDay <= 0.05) continue
    const step = info.stepHours
    const maxCut = Math.max(0, a.hoursPerDay - minimumHours(a.type))
    if (maxCut <= 0) continue
    const perHour = (a.watts * a.quantity) / 1000
    const stillNeeded = needed - covered
    const hours = stillNeeded > 0 ? Math.min(maxCut, roundUpTo(stillNeeded / perHour, step)) : Math.min(maxCut, step)
    if (hours <= 0) continue
    const saved = hours * perHour
    suggestions.push({ applianceId: a.id, type: a.type, label: a.label, reduceHours: hours, unitsSavedPerDay: saved })
    covered += saved
    if ((needed > 0 && covered >= needed && suggestions.length >= 1) || (needed === 0 && suggestions.length >= 2)) break
    if (suggestions.length >= 4) break
  }
  return { estimatedUnitsPerDay: estimate, breakdown, neededSavingPerDay: needed, suggestions }
}
