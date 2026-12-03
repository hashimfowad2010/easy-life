// Demo mode: a FICTIONAL family's data (every row isDemo and labelled "Demo data") so the website can be shown
// without anyone's real bills. Dates are relative to today so the demo always looks current.
// Port of DemoDataSeeder.kt + BudgetDemo + ShoppingDemo + UrduDemo.
import sampleCircular from '@app-assets/demo/sample_circular.txt?raw'
import type { BillExtractResult } from '../core/ai/schemas'
import { DEMO_BILL, DEMO_CIRCULAR_EXPLAINED, DEMO_CIRCULAR_URDU } from '../core/ai/demoResults'
import { APPLIANCE_TYPES, type ApplianceType } from '../core/limits/tariff'
import { parseShoppingList } from '../core/parse/shoppingList'
import { addDays, atTime, dayOfMonth, nowLdt, todayLd, withDayOfMonth, ymAdd, ymLength, ymOf, type LocalDate } from '../core/time'
import { addAccount, addReading, addReminder, createList, newId, saveConfirmedBill, saveDocument, saveTransaction, setBudget } from './repo'
import type { AppData } from './types'

export function loadDemo(d: AppData, today: LocalDate = todayLd()): void {
  clearDemo(d)
  const month = ymOf(today)
  const readingDate = addDays(today, -13)
  const bill: BillExtractResult = {
    ...DEMO_BILL,
    billingMonth: month,
    readingDate,
    issueDate: addDays(readingDate, 2),
    dueDate: addDays(today, 2),
    history: DEMO_BILL.history.map((h, i) => ({ ...h, month: ymAdd(month, -(12 - i)) })),
  }
  const billId = saveConfirmedBill(d, bill, 'DEMO', null, true)
  const meterId = d.bills.find((b) => b.id === billId)?.meterId
  if (meterId == null) return
  // This cycle: about 8 units a day, heading past 200 before the next reading.
  const base = bill.presentReading ?? 10_611
  for (const [days, plus] of [[3, 21], [6, 44], [9, 69], [12, 93]]) {
    addReading(d, meterId, base + plus, atTime(addDays(readingDate, days), 20), 'DEMO', 0.95, true)
  }
  const appliances: [ApplianceType, string, number, number][] = [
    ['AC_1_5_TON', 'AC', 1, 5], ['FRIDGE', 'Fridge', 1, 24], ['CEILING_FAN', 'Fans', 4, 10],
    ['LED_LIGHT', 'Lights', 6, 6], ['WATER_MOTOR', 'Motor', 1, 1], ['IRON', 'Iron', 1, 0.5],
  ]
  for (const [type, label, quantity, hoursPerDay] of appliances) {
    d.appliances.push({ id: newId(d), type, label, watts: APPLIANCE_TYPES[type].defaultWatts, quantity, hoursPerDay, isDemo: true })
  }
  // Other bills: a gas bill due next week and a school fee already paid.
  const now = nowLdt()
  const bill0 = { referenceNo: null, readingDate: null, unitsConsumed: null, previousReading: null, presentReading: null, consumerStatusPrinted: null, paidTransactionId: null, uncertainFields: [], ocrText: null, meterId: null, notes: null, isDemo: true, createdAt: now, source: 'DEMO' as const, confidence: 0.9 }
  d.bills.push({ ...bill0, id: newId(d), billType: 'gas', provider: 'SNGPL', billingMonth: month, issueDate: addDays(today, -3), dueDate: addDays(today, 8), amountWithinDue: 1_840, amountAfterDue: 2_020, status: 'UNPAID', paidAt: null, paidVia: null })
  d.bills.push({ ...bill0, id: newId(d), billType: 'school_fee', provider: 'SAMPLE GRAMMAR SCHOOL', billingMonth: month, issueDate: addDays(today, -21), dueDate: addDays(today, -12), amountWithinDue: 13_500, amountAfterDue: 14_000, status: 'PAID', paidAt: atTime(addDays(today, -14), 11), paidVia: 'MANUAL' })
  const limitId = newId(d)
  d.customLimits.push({ id: limitId, name: 'Mobile data', unit: 'GB', limitValue: 30, buffer: 2, mode: 'ADDITIVE_AMOUNT', periodStart: withDayOfMonth(today, 1), periodDays: ymLength(month), baseline: null, isDemo: true, createdAt: now })
  for (const [day, gb] of [[2, 3.5], [6, 4.0], [10, 6.5], [15, 5.0]]) {
    if (day < dayOfMonth(today)) d.customEntries.push({ id: newId(d), limitId, at: atTime(withDayOfMonth(today, day), 21), value: gb, note: null })
  }
  loadBudgetDemo(d, today)
  loadShoppingDemo(d, today)
  loadUrduDemo(d, today)
  d.prefs.selectedMeterId = meterId
  d.prefs.demoMode = true
}

function loadBudgetDemo(d: AppData, today: LocalDate): void {
  const hbl = addAccount(d, 'HBL', 'Salary account', '1234', true)
  const jazz = addAccount(d, 'JAZZCASH', 'JazzCash', null, true)
  const start = withDayOfMonth(today, 1)
  const at = (day: number, h: number, m = 0) => atTime(addDays(start, Math.min(day - 1, dayOfMonth(today) - 1)), h, m)
  const rows: [number, number, boolean, string | null, string | null, string, number, string][] = [
    [at(1, 10), 85_000, false, 'SAMPLE COMPANY', null, 'ibft', hbl, 'income'],
    [at(2, 19), 4_250, true, null, 'AL-FATAH', 'card', hbl, 'groceries'],
    [at(3, 13), 1_150, true, null, 'FOODPANDA', 'card', hbl, 'food'],
    [at(5, 9), 15_000, true, 'AMMI (MOTHER)', null, 'ibft', hbl, 'family'],
    [at(6, 18), 2_600, true, null, 'NAHEED', 'card', hbl, 'groceries'],
    [at(8, 8), 3_000, true, null, 'PSO', 'card', hbl, 'transport'],
    [at(9, 20), 999, true, null, 'JAZZ PACKAGE', 'wallet', jazz, 'mobile'],
    [at(10, 9, 0), 10_000, true, 'OWN JAZZCASH', null, 'ibft', hbl, 'transfers'],
    [at(10, 9, 3), 10_000, false, 'HBL', null, 'wallet', jazz, 'transfers'],
    [at(12, 17), 5_600, true, null, 'IMTIAZ', 'card', hbl, 'groceries'],
    [at(14, 21), 850, true, null, 'CHEEZIOUS', 'card', hbl, 'food'],
    [at(15, 11), 12_000, true, null, 'SAMPLE SCHOOL', 'bill', hbl, 'education'],
    [at(17, 12), 1_840, true, null, 'SNGPL', 'bill', jazz, 'bills'],
    [at(18, 19), 3_900, true, null, 'AL-FATAH', 'card', hbl, 'groceries'],
    [at(20, 16), 5_000, true, null, null, 'atm', hbl, 'cash'],
  ]
  for (const [ts, amount, debit, counterparty, merchant, channel, accountId, category] of rows) {
    saveTransaction(d, { id: 0, at: ts, amount, debit, counterparty, merchant, channel, accountId, category, excluded: false }, { origin: 'DEMO', source: 'DEMO', isDemo: true, category })
  }
  // The money sent to Mother is family support, not household spending: excluded with a rule.
  const ruleId = newId(d)
  d.exclusionRules.push({ id: ruleId, field: 'COUNTERPARTY', value: 'AMMI (MOTHER)', paused: false, isDemo: true, createdAt: nowLdt() })
  for (const t of d.transactions) if (t.isDemo && t.counterparty === 'AMMI (MOTHER)') Object.assign(t, { excluded: true, excludeReason: 'RULE', ruleId })
  setBudget(d, 'groceries', 18_000)
  setBudget(d, 'food', 4_000)
  setBudget(d, 'transport', 8_000)
}

function loadShoppingDemo(d: AppData, _today: LocalDate): void {
  d.stores.push(
    { id: 'demo:superstore', name: 'Sample Superstore', area: 'Model Town', city: 'Lahore', isLocalOnly: true, isDemo: true },
    { id: 'demo:mart', name: 'Sample Mart', area: 'Wapda Town', city: 'Lahore', isLocalOnly: true, isDemo: true },
    { id: 'demo:karyana', name: 'Sample Karyana', area: 'Johar Town', city: 'Lahore', isLocalOnly: true, isDemo: true },
  )
  const P: [string, string, string, number, number, string, number][] = [
    ['demo:superstore', 'sugar', 'Sugar 1kg', 165, 1, 'kg', 2], ['demo:superstore', 'sugar', 'Sugar 1kg', 168, 1, 'kg', 6],
    ['demo:mart', 'sugar', 'Sugar 1kg', 158, 1, 'kg', 1], ['demo:mart', 'sugar', 'Sugar 1kg', 160, 1, 'kg', 4], ['demo:mart', 'sugar', 'Sugar', 159, 1, 'kg', 9],
    ['demo:karyana', 'sugar', 'Cheeni', 170, 1, 'kg', 3],
    ['demo:superstore', 'eggs', 'Eggs 1 dozen', 390, 1, 'dozen', 2], ['demo:mart', 'eggs', 'Eggs', 32, 1, 'piece', 3],
    ['demo:karyana', 'eggs', 'Anday 1 darjan', 360, 1, 'dozen', 1], ['demo:karyana', 'eggs', 'Anday', 365, 1, 'dozen', 5],
    ['demo:superstore', 'cooking_oil', 'Dalda Cooking Oil 5L', 2950, 5, 'l', 4], ['demo:mart', 'cooking_oil', 'Cooking oil 1L', 610, 1, 'l', 2],
    ['demo:superstore', 'yogurt', 'Dahi 1kg', 220, 1, 'kg', 2], ['demo:karyana', 'yogurt', 'Dahi', 200, 1, 'kg', 1],
    ['demo:superstore', 'milk', 'Milk 1L pack', 230, 1, 'packet', 1], ['demo:mart', 'milk', 'Milk pack', 225, 1, 'packet', 3],
    ['demo:superstore', 'flour', 'Atta 5kg', 640, 5, 'kg', 5], ['demo:karyana', 'flour', 'Chakki atta 10kg', 1240, 10, 'kg', 2],
    ['demo:mart', 'rice', 'Basmati 5kg', 1850, 5, 'kg', 6], ['demo:superstore', 'rice', 'Basmati rice 1kg', 395, 1, 'kg', 3],
    ['demo:mart', 'tea', 'Tea 900g', 1650, 900, 'g', 8], ['demo:superstore', 'tea', 'Tea 450g', 860, 450, 'g', 4],
    ['demo:karyana', 'lentils_masoor', 'Masoor daal 1kg', 330, 1, 'kg', 2], ['demo:superstore', 'lentils_masoor', 'Masoor 1kg', 345, 1, 'kg', 5],
    ['demo:karyana', 'onion', 'Piyaz 1kg', 120, 1, 'kg', 1], ['demo:karyana', 'tomato', 'Tamatar 1kg', 160, 1, 'kg', 1],
    // One silly report (typo) that the outlier filter removes.
    ['demo:mart', 'sugar', 'Sugar', 1600, 1, 'kg', 2],
  ]
  const now = nowLdt()
  P.forEach(([storeId, itemKey, itemName, pricePkr, packSize, unit, daysAgo], i) => {
    d.prices.push({ id: `demo:${i}`, storeId, itemKey, itemName, pricePkr, packSize, unit, reportedAt: now - daysAgo * 86_400_000, isMine: false, uploaded: true, isDemo: true })
  })
  const items = parseShoppingList('2 kg cheeni, 1 dozen anday, Dalda 5 litre, aadha kilo dahi, 3 packet doodh, 5 kg aata, chips').items
  const listId = createList(d, 'Weekly groceries', items, true)
  // "Chips" can be skipped if the budget is tight.
  const chips = d.items.find((x) => x.listId === listId && x.itemKey === 'chips')
  if (chips) chips.priority = 2
}

function loadUrduDemo(d: AppData, today: LocalDate): void {
  const id = saveDocument(d, {
    title: 'Annual Sports Day and Fee Reminder',
    docType: DEMO_CIRCULAR_EXPLAINED.docType,
    sourceText: sampleCircular,
    translatedText: DEMO_CIRCULAR_URDU,
    insightsJson: JSON.stringify(DEMO_CIRCULAR_EXPLAINED),
    source: 'DEMO',
    isDemo: true,
  })
  addReminder(d, 'Sign and return the consent form', addDays(today, 2), id, true)
}

/** Removes every demo row (real data is untouched). */
export function clearDemo(d: AppData): void {
  const demoMeters = new Set(d.meters.filter((m) => m.isDemo).map((m) => m.id))
  const demoLimits = new Set(d.customLimits.filter((l) => l.isDemo).map((l) => l.id))
  const demoLists = new Set(d.lists.filter((l) => l.isDemo).map((l) => l.id))
  d.meters = d.meters.filter((m) => !m.isDemo)
  d.readings = d.readings.filter((r) => !r.isDemo && !demoMeters.has(r.meterId))
  d.usage = d.usage.filter((u) => !u.isDemo && !demoMeters.has(u.meterId))
  d.customLimits = d.customLimits.filter((l) => !l.isDemo)
  d.customEntries = d.customEntries.filter((e) => !demoLimits.has(e.limitId))
  d.appliances = d.appliances.filter((a) => !a.isDemo)
  d.bills = d.bills.filter((b) => !b.isDemo)
  d.accounts = d.accounts.filter((a) => !a.isDemo)
  d.transactions = d.transactions.filter((t) => !t.isDemo)
  d.rawMessages = d.rawMessages.filter((r) => !r.isDemo)
  d.exclusionRules = d.exclusionRules.filter((r) => !r.isDemo)
  d.lists = d.lists.filter((l) => !l.isDemo)
  d.items = d.items.filter((i) => !demoLists.has(i.listId))
  d.stores = d.stores.filter((s) => !s.isDemo)
  d.prices = d.prices.filter((p) => !p.isDemo)
  d.documents = d.documents.filter((x) => !x.isDemo)
  d.reminders = d.reminders.filter((r) => !r.isDemo)
  d.reviews = d.reviews.filter((r) => !r.isDemo)
  if (d.prefs.demoMode) {
    for (const key of ['groceries', 'food', 'transport']) {
      const c = d.categories.find((x) => x.key === key)
      if (c && [18_000, 4_000, 8_000].includes(c.monthlyBudget ?? -1)) c.monthlyBudget = null
    }
  }
  d.prefs.demoMode = false
  if (d.prefs.selectedMeterId != null && demoMeters.has(d.prefs.selectedMeterId)) d.prefs.selectedMeterId = d.meters[0]?.id ?? null
  if (d.prefs.activeShoppingListId != null && demoLists.has(d.prefs.activeShoppingListId)) d.prefs.activeShoppingListId = d.lists[0]?.id ?? null
}
