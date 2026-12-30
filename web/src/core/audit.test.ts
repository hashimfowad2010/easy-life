// Regression tests for the December 2026 audit (v0.11.0). Mirrored in app/src/test (AuditTest.kt).
import { describe, expect, it } from 'vitest'
import tariffs from '@app-assets/config/tariffs.json'
import { Masker } from './ai/masker'
import { categorize, isDuplicate, Pairing, parseCsvStatement, type Tx } from './budget/budgetCore'
import { computeDashboard, evaluateProtected, TariffCalculator, type DashboardInput, type TariffConfig } from './limits/tariff'
import { CommunityPrices } from './shopping/priceMath'
import { parseBill } from './parse/billParser'
import { isSecurityMessage, parseSms } from './parse/smsParser'
import { docFromText } from './parse/textTools'
import { atTime } from './time'
import { dueAlerts } from '../app/alerts'
import { emptyData } from '../data/defaults'
import { loadDemo } from '../data/demo'
import type { AppData } from '../data/types'
import { applyElectricityBill, ingestPasted, saveConfirmedBill } from '../data/repo'
import type { BillExtractResult } from './ai/schemas'

const calc = new TariffCalculator(tariffs as unknown as TariffConfig)
const months = (rows: [string, number][]) => rows.map(([month, units]) => ({ month, units }))

function dash(over: Partial<DashboardInput>) {
  return computeDashboard({
    meterId: 1, limitUnits: 200, safetyBuffer: 5, cycleStartDate: '2026-12-01', cycleStartReading: 1000, expectedReadingDate: '2026-12-31',
    categoryOverride: null, billingModeOverride: null, calibrationMultiplier: null, meterDigits: 5,
    readings: [{ at: atTime('2026-12-13', 12), value: 1096, id: 1 }], history: [], now: atTime('2026-12-13', 13), ...over,
  }, calc)
}

describe('electricity estimate', () => {
  const july = months([['2026-06', 195], ['2026-07', 201], ['2026-08', 188], ['2026-09', 183], ['2026-10', 186], ['2026-11', 118]])
  const calm = months([['2026-06', 150], ['2026-07', 150], ['2026-08', 150], ['2026-09', 150], ['2026-10', 150], ['2026-11', 118]])
  it('does not promise protected rates to a household that has lost them', () => {
    const d = dash({ history: july })
    expect(d.category).toBe('NON_PROTECTED')
    expect(d.estimateUnder!.category).toBe('NON_PROTECTED')
    expect(d.estimateUnder!.total).toBe(calc.estimate(200, 'NON_PROTECTED').total)
  })
  it('still uses protected rates for a protected household', () => {
    expect(dash({ history: calm }).estimateUnder!.category).toBe('PROTECTED')
  })
  it('looks back six calendar months, not six rows', () => {
    // January crossed, then months are missing: by October that no longer counts.
    const s = evaluateProtected(months([['2026-01', 260], ['2026-07', 150], ['2026-08', 150], ['2026-09', 150], ['2026-10', 150]]))
    expect(s.crossedMonths).toEqual([])
    expect(s.isProtected).toBeNull()
  })
})

const bill = (over: Partial<BillExtractResult>): BillExtractResult => ({
  billType: 'electricity', provider: 'LESCO', referenceNo: null, billingMonth: '2026-12', issueDate: '2026-12-11', dueDate: '2026-12-25', readingDate: '2026-12-09',
  amountWithinDue: 3000, amountAfterDue: 3300, unitsConsumed: 120, previousReading: 1000, presentReading: 1120, consumerStatusPrinted: 'protected', history: [], confidence: 0.9, uncertainFields: [], ...over,
})

describe('two meters, two children', () => {
  it('a second meter gets its own record instead of overwriting the first', () => {
    const d = emptyData()
    const a = saveConfirmedBill(d, bill({ referenceNo: '11 11234 0001234 U' }), 'ON_DEVICE', null)
    const b = saveConfirmedBill(d, bill({ referenceNo: '11 11234 0009999 U', presentReading: 7000, previousReading: 6900 }), 'ON_DEVICE', null)
    expect(a).not.toBe(b)
    expect(d.meters).toHaveLength(2)
    expect(d.meters[0].cycleStartReading).toBe(1120)
    expect(new Set(d.meters.map((m) => m.name)).size).toBe(2)
  })
  it('the same meter is recognised however the reference is spaced', () => {
    const d = emptyData()
    saveConfirmedBill(d, bill({ referenceNo: '11 11234 0001234 U' }), 'ON_DEVICE', null)
    saveConfirmedBill(d, bill({ referenceNo: '11112340001234', billingMonth: '2027-01', readingDate: '2027-01-09' }), 'ON_DEVICE', null)
    expect(d.meters).toHaveLength(1)
  })
  it('a hand-entered meter without a reference is adopted by the first bill', () => {
    const d = emptyData()
    applyElectricityBill(d, { provider: 'LESCO', referenceNo: null, readingDate: '2026-11-09', presentReading: 1000, billingMonth: null, unitsConsumed: null, amount: null, history: [], source: 'MANUAL' })
    saveConfirmedBill(d, bill({ referenceNo: '11 11234 0001234 U' }), 'ON_DEVICE', null)
    expect(d.meters).toHaveLength(1)
  })
  it('two fee vouchers from one school in one month are both kept', () => {
    const d = emptyData()
    const fee = { billType: 'school_fee', provider: 'Sample School', readingDate: null, unitsConsumed: null, previousReading: null, presentReading: null }
    saveConfirmedBill(d, bill({ ...fee, referenceNo: '1000000001' }), 'ON_DEVICE', null)
    saveConfirmedBill(d, bill({ ...fee, referenceNo: '1000000002' }), 'ON_DEVICE', null)
    saveConfirmedBill(d, bill({ ...fee, referenceNo: '1000000002', amountWithinDue: 3100 }), 'ON_DEVICE', null)
    expect(d.bills).toHaveLength(2)
  })
  it('a new cycle never starts from last month’s reading', () => {
    const d = emptyData()
    saveConfirmedBill(d, bill({}), 'ON_DEVICE', null)
    saveConfirmedBill(d, bill({ billingMonth: '2027-01', readingDate: '2027-01-09', presentReading: null, previousReading: null }), 'ON_DEVICE', null)
    expect(d.meters[0].cycleStartDate).toBe('2027-01-09')
    expect(d.meters[0].cycleStartReading).toBeNull()
  })
})

describe('one-time codes', () => {
  it.each([
    'Your JazzCash code: 482913',
    'Use 493021 to complete your payment of Rs 5,000 at DARAZ',
    'Enter 4821 to authorise purchase of PKR 1,200',
    'PKR 9,000 purchase at KFC. 118204 to confirm.',
    'آپ کا کوڈ ۴۸۲۹۱۳ ہے',
    'Rs 5000 will be debited. Code 123456. Never share your PIN.',
    'Use 123456 to pay Rs 500 debited from your account. Do not share this code.',
  ])('dropped: %s', (m) => expect(isSecurityMessage(m)).toBe(true))
  it.each([
    'PKR 5,000.00 was debited from your A/C ***1234 at DARAZ on 12-Dec-26. Never share your OTP, PIN or password with anyone.',
    'Rs 2,000 received from ALI in your account. Do not share your PIN.',
  ])('a real alert with a safety reminder is kept: %s', (m) => {
    expect(isSecurityMessage(m)).toBe(false)
    expect(parseSms('HBL', m).kind).toBe('TRANSACTION')
  })
  it('a branch or till code is not a one-time code', () => {
    expect(isSecurityMessage('Rs 500 debited at branch code: 0123')).toBe(false)
  })
})

describe('masking', () => {
  it.each(['0300 123 4567', '+92 300 123 4567', '0300-123-4567', '۰۳۰۰۱۲۳۴۵۶۷', '35202 1234567 1', '042 35761234', '1234567890'])('hides %s', (n) => {
    expect(Masker.forCloud(`Call ${n} now`).text).toBe('Call [MASKED] now')
  })
  it('keeps amounts and dates', () => {
    const s = 'Rs 1,250.00 due 22-10-2026, 201 units, 10611 kWh'
    expect(Masker.forCloud(s).text).toBe(s)
  })
  it('hides the name when the label is not first on the line', () => {
    const r = Masker.forFreeTier('REFERENCE NO   NAME AND ADDRESS\n99 11234 0001234 U   AHMED KHAN\nHOUSE 12 STREET 4\nBLOCK C JOHAR TOWN\nUNITS CONSUMED 112').text
    expect(r).not.toMatch(/AHMED|HOUSE|JOHAR/)
    expect(r).toContain('UNITS CONSUMED 112')
  })
})

const tx = (o: Partial<Tx>): Tx => ({ id: 1, at: 0, amount: 500, debit: true, counterparty: null, merchant: null, channel: 'card', accountId: 1, category: 'other', excluded: false, isRefund: false, referenceId: null, ...o })

describe('budget', () => {
  it('two payments of the same amount to different shops are both kept', () => {
    expect(isDuplicate(tx({ merchant: 'KFC' }), tx({ merchant: 'AL-FATAH' }))).toBe(false)
    expect(isDuplicate(tx({ merchant: 'DARAZ PK' }), tx({ merchant: 'Daraz.pk' }))).toBe(true)
    expect(isDuplicate(tx({ merchant: 'KFC' }), tx({ merchant: null }))).toBe(true)
    const d = emptyData()
    const s = ingestPasted(d, 'PKR 500 debited from your HBL account at KFC\n\nPKR 500 debited from your HBL account at AL-FATAH')
    expect(s.duplicates).toBe(0)
    expect(d.transactions).toHaveLength(2)
  })
  it('a refund is not matched to a different shop', () => {
    expect(Pairing.refunds([tx({ id: 1, merchant: 'AL-FATAH' }), tx({ id: 2, at: 1000, debit: false, isRefund: true, merchant: 'DARAZ' })])).toEqual([])
  })
  it('category words match whole words', () => {
    expect(categorize(tx({ merchant: 'SMARTPHONE HUB' }), [])).toBe('other')
    expect(categorize(tx({ merchant: 'FACEBOOK ADS' }), [])).toBe('other')
    expect(categorize(tx({ merchant: 'CURRENT CAFETERIA' }), [])).toBe('food')
    expect(categorize(tx({ merchant: 'GREENMART' }), [])).toBe('groceries')
    expect(categorize(tx({ merchant: 'SHAUKAT KHANUM TRUST' }), [])).toBe('charity')
    expect(categorize(tx({ merchant: 'LIBERTY BOOKS' }), [])).toBe('education')
  })
  it('a statement with one amount column and a DR/CR column', () => {
    const r = parseCsvStatement('Date,Description,Amount,DR/CR\n12-12-2026,KFC,500,DR\n13-12-2026,SALARY,9000,CR')
    expect(r.map((x) => x.debit)).toEqual([true, false])
  })
})

describe('bill reading', () => {
  it('asks the user to check essentials it could not read', () => {
    const r = parseBill(docFromText('LESCO ELECTRICITY BILL\nBILL MONTH JAN 27\nISSUE DATE 11-JAN-27\nDUE DATE 25-JAN-27\nPAYABLE WITHIN DUE DATE 3,872'))
    expect(r.unitsConsumed).toBeNull()
    expect(r.uncertainFields).toEqual(expect.arrayContaining(['unitsConsumed', 'presentReading']))
    expect(r.uncertainFields).not.toContain('amountWithinDue')
  })
  it('repairs an impossible after-due amount from the surcharge, and still asks', () => {
    const r = parseBill(docFromText('LESCO ELECTRICITY BILL\nPAYABLE WITHIN DUE DATE 3,872\nL.P.SURCHARGE 324\nPAYABLE AFTER DUE DATE 41'))
    expect(r.amountAfterDue).toBe(4196)
    expect(r.uncertainFields).toContain('amountAfterDue')
  })
})

describe('shared prices', () => {
  it('one shop has one id, one device one vote per item, and old prices drop out', () => {
    expect(CommunityPrices.storeId(' Al-Fatah ', 'Johar Town')).toBe(CommunityPrices.storeId('al-fatah', 'johar town'))
    expect(CommunityPrices.storeId('Al-Fatah', null)).not.toBe(CommunityPrices.storeId('Imtiaz', null))
    expect(CommunityPrices.reportId('u1', 's', 'sugar')).toBe(CommunityPrices.reportId('u1', 's', 'sugar'))
    expect(CommunityPrices.reportId('u1', 's', 'sugar')).not.toBe(CommunityPrices.reportId('u2', 's', 'sugar'))
    const day = 86_400_000
    expect([89, 91].map((n) => CommunityPrices.isFresh(1000 * day - n * day, 1000 * day))).toEqual([true, false])
  })
})

describe('alerts', () => {
  const base = () => {
    const d = emptyData()
    d.prefs.notifyBills = true
    d.reminders.push({ id: 1, title: 'Form', date: '2026-12-31', sourceDocId: null, done: false, isDemo: false } as unknown as AppData['reminders'][number])
    return d
  }
  it('a reminder comes the day before and again on the day, with the right words', () => {
    const d = base()
    const eve = dueAlerts(d, 'en', '2026-12-30')
    expect(eve.map((a) => a.body)).toEqual(['Tomorrow is the date you saved.'])
    d.prefs.notified.push(eve[0].key)
    expect(dueAlerts(d, 'en', '2026-12-31').map((a) => a.body)).toEqual(['Today is the date you saved.'])
  })
  it('demo data is never counted as impact', () => {
    const d = emptyData()
    loadDemo(d)
    const demo = dueAlerts(d, 'en')
    expect(demo.some((a) => a.route === '/limits')).toBe(true)
    expect(demo.every((a) => a.impact === undefined)).toBe(true)
  })
})
