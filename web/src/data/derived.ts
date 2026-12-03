// Read-only views computed from the stored data: meter dashboards, custom limits, budgets and the Today feed.
// Same rules as LimitsRepository.dashboard/customStatus and TodayViewModel in the app.
import tariffJson from '@app-assets/config/tariffs.json'
import { evaluateLimit, type LimitStatus } from '../core/limits/limitEngine'
import { TariffCalculator, computeDashboard, type BillingMode, type ConsumerCategory, type MeterDashboard, type TariffConfig } from '../core/limits/tariff'
import { budgetStatus } from '../core/budget/budgetCore'
import { addDays, daysBetween, ldtDate, nowLdt, todayLd, ymOf, type LDT, type LocalDate } from '../core/time'
import { billState, feedbackDue, toTx, type BillState } from './repo'
import type { AppData, Bill, Category, CustomLimit, CustomLimitEntry, Meter, MeterReadingRow, Reminder, UsageMonth } from './types'

export const tariff = new TariffCalculator(tariffJson as TariffConfig)

const CATEGORIES: ConsumerCategory[] = ['LIFELINE', 'PROTECTED', 'NON_PROTECTED']
const MODES: BillingMode[] = ['INCREMENTAL', 'SINGLE_SLAB']

export interface MeterBundle {
  meter: Meter
  readings: MeterReadingRow[]
  usage: UsageMonth[]
  dashboard: MeterDashboard
}

export function meterDashboard(meter: Meter, readings: MeterReadingRow[], usage: UsageMonth[], now: LDT = nowLdt()): MeterDashboard {
  return computeDashboard(
    {
      meterId: meter.id,
      limitUnits: meter.limitUnits,
      safetyBuffer: meter.safetyBuffer,
      cycleStartDate: meter.cycleStartDate,
      cycleStartReading: meter.cycleStartReading,
      expectedReadingDate: meter.expectedReadingDate,
      categoryOverride: CATEGORIES.find((c) => c === meter.categoryOverride) ?? null,
      billingModeOverride: MODES.find((m) => m === meter.billingModeOverride) ?? null,
      calibrationMultiplier: meter.calibrationMultiplier,
      meterDigits: meter.meterDigits,
      readings: readings.map((r) => ({ at: r.takenAt, value: r.reading, id: r.id })),
      history: usage.map((u) => ({ month: u.month, units: u.units })),
      now,
    },
    tariff,
  )
}

export function bundleFor(d: AppData, meterId: number, now: LDT = nowLdt()): MeterBundle | null {
  const meter = d.meters.find((m) => m.id === meterId)
  if (!meter) return null
  const readings = d.readings.filter((r) => r.meterId === meterId).sort((a, b) => a.takenAt - b.takenAt)
  const usage = d.usage.filter((u) => u.meterId === meterId).sort((a, b) => (a.month < b.month ? -1 : 1))
  return { meter, readings, usage, dashboard: meterDashboard(meter, readings, usage, now) }
}

/** The meter shown on the dashboard: the user's selection, else the first one. */
export function selectedBundle(d: AppData, now: LDT = nowLdt()): MeterBundle | null {
  const m = d.meters.find((x) => x.id === d.prefs.selectedMeterId) ?? d.meters[0]
  return m ? bundleFor(d, m.id, now) : null
}

export const allBundles = (d: AppData, now: LDT = nowLdt()) => d.meters.map((m) => bundleFor(d, m.id, now)!).filter(Boolean)

export function customStatus(limit: CustomLimit, entries: CustomLimitEntry[], now: LDT = nowLdt()): LimitStatus {
  // Rolling periods: the current period is the one containing today.
  const today = ldtDate(now)
  let start = limit.periodStart
  const days = Math.max(1, limit.periodDays)
  while (!(addDays(start, days) > today)) start = addDays(start, days)
  const cumulative = limit.mode === 'CUMULATIVE_READING'
  const before = entries.filter((e) => ldtDate(e.at) < start).sort((a, b) => b.at - a.at)[0]
  return evaluateLimit({
    limit: limit.limitValue,
    buffer: limit.buffer,
    periodStart: start,
    periodEnd: addDays(start, days - 1),
    mode: limit.mode,
    baseline: cumulative ? before?.value ?? limit.baseline : null,
    observations: entries.map((e) => ({ at: e.at, value: e.value, id: e.id })),
    now,
  })
}

export const entriesFor = (d: AppData, limitId: number) => d.customEntries.filter((e) => e.limitId === limitId).sort((a, b) => a.at - b.at)

export interface BudgetRow {
  category: Category
  status: LimitStatus
}

export function monthTx(d: AppData, ym = ymOf(todayLd())) {
  return d.transactions.filter((t) => ymOf(ldtDate(t.timestamp)) === ym)
}

export function budgetRows(d: AppData, now: LDT = nowLdt()): BudgetRow[] {
  const ym = ymOf(ldtDate(now))
  const txs = monthTx(d, ym).map(toTx)
  return d.categories
    .filter((c) => (c.monthlyBudget ?? 0) > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({ category: c, status: budgetStatus(c.monthlyBudget!, c.key, ym, txs, now) }))
}

export const unpaidBills = (d: AppData) => d.bills.filter((b) => b.status === 'UNPAID')
export const openReviews = (d: AppData) => d.reviews.filter((r) => !r.resolved)
export const openReminders = (d: AppData) => d.reminders.filter((r) => !r.done).sort((a, b) => (a.date < b.date ? -1 : 1))

// ------------------------------------------------------------------ Today feed

export type TodayCard =
  | { kind: 'meter'; priority: number; bundle: MeterBundle }
  | { kind: 'meterPhoto'; priority: number; bundle: MeterBundle; days: number }
  | { kind: 'bill'; priority: number; bill: Bill; state: BillState; daysLeft: number | null }
  | { kind: 'reminder'; priority: number; reminder: Reminder }
  | { kind: 'review'; priority: number; count: number }
  | { kind: 'feedback'; priority: number }
  | { kind: 'setupMeter'; priority: number }
  | { kind: 'budget'; priority: number; row: BudgetRow }

const riskPriority = { CROSSED: 100, DANGER: 90, WATCH: 70, SAFE: 20 } as const

export function todayCards(d: AppData, now: LDT = nowLdt()): TodayCard[] {
  const today: LocalDate = ldtDate(now)
  const on = (m: string) => d.prefs.enabledModules.includes(m as never)
  const cards: TodayCard[] = []
  if (on('LIMITS')) {
    const bundle = selectedBundle(d, now)
    if (bundle) {
      const risk = bundle.dashboard.status?.risk
      cards.push({ kind: 'meter', priority: risk ? riskPriority[risk] : 20, bundle })
      const days = bundle.dashboard.daysSinceLastReading ?? (bundle.dashboard.cycleStart ? daysBetween(bundle.dashboard.cycleStart, today) : null)
      if (days != null && days >= bundle.meter.photoReminderDays) cards.push({ kind: 'meterPhoto', priority: 40, bundle, days: Math.floor(days) })
    } else if (!d.meters.length) {
      cards.push({ kind: 'setupMeter', priority: 5 })
    }
  }
  if (on('BILLS')) {
    for (const b of unpaidBills(d)) {
      const state = billState(b, today)
      const daysLeft = b.dueDate ? daysBetween(today, b.dueDate) : null
      const priority = state === 'OVERDUE' ? 85 : daysLeft != null && daysLeft <= 2 ? 80 : state === 'DUE_SOON' ? 60 : 10
      cards.push({ kind: 'bill', priority, bill: b, state, daysLeft })
    }
  }
  if (on('BUDGET')) {
    for (const row of budgetRows(d, now)) {
      if (row.status.risk === 'SAFE') continue
      cards.push({ kind: 'budget', priority: row.status.risk === 'CROSSED' ? 75 : row.status.risk === 'DANGER' ? 65 : 45, row })
    }
  }
  for (const r of openReminders(d)) if (!(r.date > addDays(today, 3))) cards.push({ kind: 'reminder', priority: 55, reminder: r })
  const reviews = openReviews(d).length
  if (reviews > 0) cards.push({ kind: 'review', priority: 30, count: reviews })
  if (feedbackDue(d, now)) cards.push({ kind: 'feedback', priority: 20 })
  return cards.sort((a, b) => b.priority - a.priority)
}

/** Aggregated, rounded numbers only, for the weekly summary (never raw data). */
export function weeklyParams(d: AppData, now: LDT = nowLdt()): Record<string, string> {
  const p: Record<string, string> = {}
  const b = allBundles(d, now)[0]
  if (b) {
    const dash = b.dashboard
    if (dash.status) p.units_used = String(Math.trunc(dash.status.usedSoFar))
    p.units_limit = String(dash.limit)
    if (dash.projectedUnits != null) p.units_projected = String(dash.projectedUnits)
  }
  const today = ldtDate(now)
  const next = unpaidBills(d).filter((x) => x.dueDate).sort((a, b2) => (a.dueDate! < b2.dueDate! ? -1 : 1))[0]
  if (next) {
    p.next_bill_provider = next.provider ?? next.billType
    p.next_bill_days = String(daysBetween(today, next.dueDate!))
    if (next.amountWithinDue != null) p.next_bill_amount = String(Math.trunc(next.amountWithinDue))
  }
  return p
}
