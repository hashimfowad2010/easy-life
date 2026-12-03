// Same cases as app/src/test/.../LimitEngineTest.kt and TariffCalculatorTest.kt.
import { describe, expect, it } from 'vitest'
import tariffJson from '@app-assets/config/tariffs.json'
import { atTime, ldOf, type LDT } from '../time'
import { evaluateLimit, projectedWithDelay, type Observation } from './limitEngine'
import { TariffCalculator, adviseAppliances, evaluateProtected, type Appliance, type TariffConfig } from './tariff'

const start = '2026-10-01'
const end = '2026-10-31'
const at = (day: number, hour = 12): LDT => atTime(ldOf(2026, 10, day)!, hour)

function meter(baseline: number | null, readings: [LDT, number][], opts: { now?: LDT; buffer?: number; digits?: number | null; prior?: number | null } = {}) {
  return evaluateLimit({
    limit: 200,
    buffer: opts.buffer ?? 5,
    periodStart: start,
    periodEnd: end,
    mode: 'CUMULATIVE_READING',
    baseline,
    observations: readings.map(([a, v], i) => ({ at: a, value: v, id: i })),
    now: opts.now ?? at(16),
    meterDigits: opts.digits === undefined ? 5 : opts.digits,
    priorDailyRate: opts.prior ?? null,
  })
}

describe('LimitEngine', () => {
  it('steady use matches hand calculation', () => {
    const s = meter(10_000, [[at(6), 10_030], [at(11), 10_060], [at(16), 10_090]])
    expect(s.usedSoFar).toBeCloseTo(90, 9)
    expect(s.dailyRate!).toBeCloseTo(6, 9)
    expect(s.daysElapsed).toBeCloseTo(15.5, 6)
    expect(Math.abs(s.daysRemaining - 15.5)).toBeLessThan(1e-3)
    expect(Math.abs(s.projectedAtPeriodEnd! - (90 + 6 * 15.5))).toBeLessThan(1e-2)
    expect(s.risk).toBe('WATCH')
    expect(Math.abs(s.dailyAllowance! - 105 / 15.5)).toBeLessThan(1e-3)
    expect(s.rateConfidence).toBe('HIGH')
    expect(s.projectedCrossDate).toBeNull()
  })

  it('fast use is DANGER with a cross date', () => {
    const s = meter(10_000, [[at(6), 10_050], [at(11), 10_100], [at(16), 10_150]])
    expect(s.risk).toBe('DANGER')
    expect(s.projectedCrossDate).toBe('2026-10-21')
  })

  it('200 is safe, 201 crosses', () => {
    expect(meter(10_000, [[at(30), 10_200]], { now: at(31) }).risk).not.toBe('CROSSED')
    expect(meter(10_000, [[at(30), 10_201]], { now: at(31) }).risk).toBe('CROSSED')
  })

  it('recent behaviour counts more', () => {
    const s = meter(10_000, [[at(8), 10_021], [at(15), 10_084]], { now: at(15) })
    expect(s.dailyRate!).toBeGreaterThan(84 / 14)
    expect(s.dailyRate!).toBeLessThan(9)
  })

  it('single reading asks for another', () => {
    const s = meter(null, [[at(5), 10_040]])
    expect(s.issues.some((i) => i.kind === 'NeedMoreReadings')).toBe(true)
    expect(s.dailyRate).toBeNull()
    expect(s.rateConfidence).toBe('NONE')
  })

  it('prior rate is used until enough data', () => {
    const s = meter(null, [[at(2), 10_000]], { prior: 5, now: at(2) })
    expect(s.dailyRate).toBe(5)
    expect(s.rateConfidence).toBe('PRIOR')
  })

  it('a reading that goes down is flagged and ignored', () => {
    const s = meter(10_000, [[at(6), 10_030], [at(8), 10_013], [at(11), 10_060]])
    const issues = s.issues.filter((i) => i.kind === 'ReadingWentDown')
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({ previous: 10_030, current: 10_013 })
    expect(s.usedSoFar).toBeCloseTo(60, 9)
  })

  it('meter rollover is unwrapped', () => {
    const s = meter(99_950, [[at(6), 99_990], [at(11), 30]], { digits: 5 })
    expect(s.usedSoFar).toBeCloseTo(80, 9)
    expect(s.issues.some((i) => i.kind === 'RolloverAssumed')).toBe(true)
  })

  it('long gap is spread and flagged', () => {
    const s = meter(10_000, [[at(14), 10_078]], { now: at(14) })
    expect(s.dailyRate!).toBeCloseTo(6, 9)
    expect(s.issues.some((i) => i.kind === 'LongGap')).toBe(true)
  })

  it('readings before the period start are ignored', () => {
    const s = meter(10_000, [[atTime('2026-09-20', 12), 9_900], [at(6), 10_030]])
    expect(s.usedSoFar).toBeCloseTo(30, 9)
    expect(s.issues.some((i) => i.kind === 'ReadingWentDown')).toBe(false)
  })

  it('reading-date slip adds days', () => {
    const s = meter(10_000, [[at(6), 10_030], [at(11), 10_060], [at(16), 10_090]])
    expect(projectedWithDelay(s, 3)!).toBeCloseTo(s.projectedAtPeriodEnd! + 18, 6)
  })

  it('after the period ends: no allowance, flagged', () => {
    const s = meter(10_000, [[at(20), 10_120]], { now: atTime('2026-11-03', 9) })
    expect(s.dailyAllowance).toBeNull()
    expect(s.issues.some((i) => i.kind === 'PeriodEnded')).toBe(true)
    expect(s.daysRemaining).toBe(0)
  })

  it('budget additive mode projects month end', () => {
    const obs: Observation[] = Array.from({ length: 10 }, (_, i) => ({ at: at(i + 1, 15), value: 500 }))
    const s = evaluateLimit({ limit: 15_000, periodStart: start, periodEnd: end, mode: 'ADDITIVE_AMOUNT', observations: obs, now: at(10, 20) })
    expect(s.usedSoFar).toBeCloseTo(5_000, 9)
    expect(s.dailyRate!).toBeCloseTo(500, 6)
    expect(s.projectedAtPeriodEnd).not.toBeNull()
    expect(s.risk).toBe('DANGER')
  })

  it('budget with no spending is safe', () => {
    const s = evaluateLimit({ limit: 15_000, buffer: 0, periodStart: start, periodEnd: end, mode: 'ADDITIVE_AMOUNT', observations: [], now: at(12) })
    expect(s.usedSoFar).toBe(0)
    expect(s.risk).toBe('SAFE')
  })
})

describe('TariffCalculator (bundled tariffs.json)', () => {
  const calc = new TariffCalculator(tariffJson as TariffConfig)

  it('protected 200 incremental by hand', () => {
    const e = calc.estimate(200, 'PROTECTED')
    expect(e.category).toBe('PROTECTED')
    expect(e.mode).toBe('INCREMENTAL')
    expect(e.energyCharge).toBeCloseTo(2355, 6)
  })
  it('protected 150', () => expect(calc.estimate(150, 'PROTECTED').energyCharge).toBeCloseTo(1704.5, 6))
  it('201 becomes non-protected, single slab, flagged', () => {
    const e = calc.estimate(201, 'PROTECTED')
    expect(e.category).toBe('NON_PROTECTED')
    expect(e.mode).toBe('SINGLE_SLAB')
    expect(e.energyCharge).toBeCloseTo(201 * 33.1, 6)
    expect(e.needsVerification).toBe(true)
  })
  it('non-protected incremental override', () => expect(calc.estimate(250, 'NON_PROTECTED', 'INCREMENTAL').energyCharge).toBeCloseTo(6790, 6))
  it('last open slab', () => expect(calc.estimate(750, 'NON_PROTECTED', 'SINGLE_SLAB').energyCharge).toBeCloseTo(750 * 47.69, 6))
  it('lifeline up to 100', () => {
    const e = calc.estimate(80, 'LIFELINE')
    expect(e.category).toBe('LIFELINE')
    expect(e.energyCharge).toBeCloseTo(429.7, 6)
    expect(calc.estimate(120, 'LIFELINE').category).toBe('PROTECTED')
  })
  it('zero units cost nothing', () => expect(calc.estimate(0, 'PROTECTED').total).toBe(0))
  it('calibration multiplier', () => {
    const m = calc.calibrate(180, 'PROTECTED', 3000)
    expect(m).not.toBeNull()
    expect(m!).toBeCloseTo(3000 / 2094.8, 9)
    expect(Math.abs(calc.estimate(180, 'PROTECTED', null, m).total - 3000)).toBeLessThanOrEqual(0.5)
    expect(calc.calibrate(180, 'PROTECTED', 50)).toBeNull()
  })
  it('next boundary', () => {
    expect(calc.nextBoundary(280, 'NON_PROTECTED')).toBe(300)
    expect(calc.nextBoundary(150, 'PROTECTED')).toBe(200)
    expect(calc.nextBoundary(800, 'NON_PROTECTED')).toBeNull()
  })
})

describe('Protected status', () => {
  const ym = (m: number, y = 2026) => `${y}-${String(m).padStart(2, '0')}`
  it('six months all under is protected', () => {
    const s = evaluateProtected([1, 2, 3, 4, 5, 6].map((i) => ({ month: ym(i + 3), units: 150 + i * 5 })))
    expect(s.isProtected).toBe(true)
    expect(s.crossedMonths).toHaveLength(0)
  })
  it('exactly 200 is still protected', () => {
    expect(evaluateProtected([4, 5, 6, 7, 8, 9].map((m) => ({ month: ym(m), units: 200 }))).isProtected).toBe(true)
  })
  it('one month at 201 loses status and shows the return date', () => {
    const s = evaluateProtected([[4, 160], [5, 190], [6, 198], [7, 201], [8, 185], [9, 170]].map(([m, u]) => ({ month: ym(m), units: u })))
    expect(s.isProtected).toBe(false)
    expect(s.crossedMonths.map((c) => c.month)).toEqual(['2026-07'])
    expect(s.canReturnFrom).toBe('2027-02')
  })
  it('crossing older than six months no longer counts', () => {
    const s = evaluateProtected([{ month: ym(2), units: 260 }, ...[4, 5, 6, 7, 8, 9].map((m) => ({ month: ym(m), units: 150 }))])
    expect(s.isProtected).toBe(true)
  })
  it('not enough history is unknown', () => {
    const s = evaluateProtected([7, 8, 9].map((m) => ({ month: ym(m), units: 150 })))
    expect(s.isProtected).toBeNull()
    expect(s.monthsChecked.length).toBeGreaterThan(0)
  })
})

describe('Appliance advisor', () => {
  it('suggests an AC cut, never the fridge', () => {
    const appliances: Appliance[] = [
      { id: 1, type: 'AC_1_5_TON', label: 'AC', watts: 1600, quantity: 1, hoursPerDay: 6 },
      { id: 2, type: 'FRIDGE', label: 'Fridge', watts: 110, quantity: 1, hoursPerDay: 24 },
      { id: 3, type: 'CEILING_FAN', label: 'Fans', watts: 75, quantity: 4, hoursPerDay: 12 },
    ]
    const advice = adviseAppliances(appliances, 8, 5.5)
    expect(advice.neededSavingPerDay).toBeCloseTo(2.5, 9)
    expect(advice.suggestions[0].type).toBe('AC_1_5_TON')
    expect(advice.suggestions[0].reduceHours).toBeCloseTo(3, 9)
    expect(advice.suggestions.reduce((s, x) => s + x.unitsSavedPerDay, 0)).toBeGreaterThanOrEqual(2.5)
    expect(advice.suggestions.some((s) => s.type === 'FRIDGE')).toBe(false)
  })
})
