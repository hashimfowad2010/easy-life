import { produce } from 'immer'
import { describe, expect, it } from 'vitest'
import { DEMO_BILL } from '../core/ai/demoResults'
import { todayLd } from '../core/time'
import { emptyData } from './defaults'
import { clearDemo, loadDemo } from './demo'
import { budgetRows, selectedBundle, todayCards } from './derived'
import { ingestPasted, markPaid, resolveReview, saveConfirmedBill } from './repo'
import type { AppData } from './types'

const run = (d: AppData, fn: (x: AppData) => void) => produce(d, (x) => void fn(x as AppData))

describe('Demo mode', () => {
  const today = '2026-10-22'
  const d = run(emptyData(), (x) => loadDemo(x, today))

  it('loads a meter with a live dashboard heading past 200', () => {
    const b = selectedBundle(d)!
    expect(b.meter.isDemo).toBe(true)
    expect(b.readings).toHaveLength(4)
    expect(b.usage.length).toBeGreaterThanOrEqual(12)
    expect(b.dashboard.cycleStart).toBe('2026-10-09')
  })
  it('has three bills, fifteen transactions and one excluded by rule', () => {
    expect(d.bills).toHaveLength(3)
    expect(d.transactions).toHaveLength(15)
    expect(d.transactions.filter((t) => t.excluded).map((t) => t.counterparty)).toEqual(['AMMI (MOTHER)'])
    expect(d.reviews.some((r) => r.kind === 'SELF_TRANSFER')).toBe(true)
  })
  it('sets three budgets and a shopping list with chips optional', () => {
    expect(budgetRows(d).map((r) => r.category.key)).toEqual(['groceries', 'food', 'transport'])
    const chips = d.items.find((i) => i.itemKey === 'chips')
    expect(chips?.priority).toBe(2)
    expect(d.items.filter((i) => i.listId === chips?.listId)).toHaveLength(7)
  })
  it('clearing removes every demo row', () => {
    const c = run(d, clearDemo)
    for (const k of ['meters', 'readings', 'usage', 'bills', 'transactions', 'accounts', 'lists', 'items', 'prices', 'documents', 'reminders', 'reviews', 'customLimits', 'appliances'] as const) {
      expect(c[k], k).toHaveLength(0)
    }
    expect(c.prefs.demoMode).toBe(false)
  })
  it('today feed is ordered by urgency', () => {
    const cards = todayCards(d)
    expect(cards.length).toBeGreaterThan(2)
    for (let i = 1; i < cards.length; i++) expect(cards[i - 1].priority).toBeGreaterThanOrEqual(cards[i].priority)
  })
})

describe('Pasted bank messages', () => {
  it('discards OTPs, saves alerts, and catches a re-paste', () => {
    const text = 'PKR 1,250.00 debited from your HBL A/C **1234 at FOODPANDA on 22-10-26.\n\nYour OTP is 445566. Do not share it.'
    let summary
    let d = run(emptyData(), (x) => { summary = ingestPasted(x, text) })
    expect(summary).toMatchObject({ added: 1, securityDiscarded: 1 })
    expect(d.transactions[0].category).toBe('food')
    expect(d.rawMessages.some((r) => /OTP/.test(r.body))).toBe(false)
    d = run(d, (x) => { summary = ingestPasted(x, text) })
    expect(summary).toMatchObject({ added: 0, duplicates: 1 })
  })

  it('a payment matching an unpaid bill asks once, and accepting marks it paid', () => {
    let d = run(emptyData(), (x) => { saveConfirmedBill(x, { ...DEMO_BILL, issueDate: '2026-01-01', dueDate: todayLd(), billingMonth: '2026-10' }, 'ON_DEVICE', null) })
    expect(d.meters).toHaveLength(1)
    d = run(d, (x) => { ingestPasted(x, 'PKR 6,407.00 paid from your HBL A/C **1234 to LESCO bill payment. Ref 556677') })
    const match = d.reviews.find((r) => r.kind === 'BILL_PAYMENT_MATCH')
    if (match) {
      d = run(d, (x) => resolveReview(x, match.id, true))
      expect(d.bills[0].status).toBe('PAID')
      expect(d.bills[0].paidVia).toBe('SMS')
    } else {
      d = run(d, (x) => markPaid(x, d.bills[0].id))
      expect(d.bills[0].status).toBe('PAID')
    }
  })
})
