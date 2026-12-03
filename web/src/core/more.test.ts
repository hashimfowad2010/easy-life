// Same cases as MeterReceiptClassifierTest.kt, ListAndDocTest.kt, PriceMathTest.kt, BudgetCoreTest.kt and MaskerTest (AiCoreTest.kt).
import { describe, expect, it } from 'vitest'
import groceryReceipt from '@app-fixtures/receipts/grocery_receipt.txt?raw'
import lescoClean from '@app-fixtures/bills/lesco_clean.txt?raw'
import schoolVoucher from '@app-fixtures/bills/school_fee_voucher.txt?raw'
import schoolCircular from '@app-fixtures/docs/school_circular.txt?raw'
import { Masker } from './ai/masker'
import { PastedSms, Exclusions, Pairing, bankForSender, bankInText, categorize, dedupeKey, isDuplicate, matchBill, parseCsvStatement, type ExclusionRule, type Tx } from './budget/budgetCore'
import { classifyText, explainDoc, packOf, parseMeter, parseReceipt } from './parse/scanParsers'
import { parseShoppingList } from './parse/shoppingList'
import { docFromText, type OcrLine } from './parse/textTools'
import { buildWeeklySummary } from './parse/weeklySummary'
import { compareBasket, lineCost, quantityOf, unitPrice, withoutOutliers, type ListNeed, type PricePoint } from './shopping/priceMath'
import { atTime, ldOf, type LDT } from './time'

describe('MeterReadingParser', () => {
  const line = (text: string, height: number, y: number): OcrLine => ({ text, box: { left: 10, top: y, right: 10 + text.length * 10, bottom: y + height } })
  const ctx = { previousReading: 10425, daysSincePrevious: 15 }

  it('picks the big display number', () => {
    const doc = { lines: [line('Class 1 IEC 62053-21', 20, 10), line('230V 10(60)A 50Hz', 20, 40), line('1600 imp/kWh', 20, 70), line('10611 kWh', 80, 120), line('No. 00123456', 20, 220)] }
    const r = parseMeter(doc, ctx)
    expect(r.reading).toBe(10611)
    expect(r.digitsSeen).toBe('10611')
    expect(r.confidence).toBeGreaterThanOrEqual(0.8)
    expect(r.issues).toEqual([])
  })
  it('lower than previous forces a manual check', () => {
    const r = parseMeter({ lines: [line('10380 kWh', 80, 100)] }, { previousReading: 10425, daysSincePrevious: 5 })
    expect(r.reading).toBe(10380)
    expect(r.issues).toContain('lower_than_previous')
    expect(r.confidence).toBeLessThan(0.8)
    expect(r.uncertainFields).toEqual(['reading'])
  })
  it('drum digits with spaces are joined', () => {
    const r = parseMeter({ lines: [line('0 1 0 6 1 1', 80, 100), line('kWh', 20, 190)] }, ctx)
    expect(r.reading).toBe(10611)
    expect(r.digitsSeen).toBe('010611')
  })
  it('trailing decimal drum is dropped', () => {
    const r = parseMeter({ lines: [line('106114', 80, 100)] }, ctx)
    expect(r.reading).toBe(10611)
    expect(r.issues).toContain('decimal_digit_ignored')
  })
  it('no digits', () => {
    const r = parseMeter(docFromText('kWh'))
    expect(r.reading).toBeNull()
    expect(r.confidence).toBe(0)
  })
})

describe('ReceiptParser', () => {
  it('grocery receipt', () => {
    const r = parseReceipt(docFromText(groceryReceipt))
    expect(r.storeName).toBe('SAMPLE MART (FICTIONAL)')
    expect(r.date).toBe('2026-10-20')
    expect(r.total).toBe(5960)
    expect(r.items).toHaveLength(5)
    const rice = r.items.find((i) => i.name.startsWith('Basmati'))!
    expect([rice.packSize, rice.unit, rice.lineTotal]).toEqual([5, 'kg', 1850])
    const sugar = r.items.find((i) => i.name.startsWith('Sugar'))!
    expect([sugar.qty, sugar.unitPrice]).toEqual([2, 165])
    const oil = r.items.find((i) => i.name.startsWith('Dalda'))!
    expect([oil.packSize, oil.unit]).toEqual([5, 'l'])
    expect(r.items.find((i) => i.name.startsWith('Eggs'))!.unit).toBe('dozen')
    expect(r.confidence).toBeGreaterThanOrEqual(0.85)
  })
  it('pack sizes', () => {
    expect(packOf('Daal Masoor 0.5 kg')).toEqual([0.5, 'kg'])
    expect(packOf('Tea 500gm')).toEqual([500, 'g'])
    expect(packOf('Cola 1.5 Ltr')).toEqual([1.5, 'l'])
    expect(packOf('Bread')).toBeNull()
  })
})

describe('ImageClassifier', () => {
  it('classifies the fixtures', () => {
    expect(classifyText(lescoClean).kind).toBe('electricity_bill')
    expect(classifyText(schoolVoucher).kind).toBe('school_fee')
    expect(classifyText(groceryReceipt).kind).toBe('receipt')
    expect(classifyText(schoolCircular).kind).toBe('document')
    expect(classifyText('1600 imp/kWh\n10611 kWh\n50Hz').kind).toBe('meter')
    expect(classifyText('').kind).toBe('unknown')
  })
})

describe('ShoppingListParser', () => {
  it('five-item Roman-Urdu list normalises on device (spec 6.5)', () => {
    const r = parseShoppingList('2 kg cheeni, 1 dozen anday, Dalda 5 litre, aadha kilo dahi, 3 packet doodh')
    expect(r.items).toHaveLength(5)
    const [sugar, eggs, oil, yogurt, milk] = r.items
    expect([sugar.itemKey, sugar.qty, sugar.unit]).toEqual(['sugar', 2, 'kg'])
    expect(sugar.nameUr).toBe('چینی')
    expect([eggs.itemKey, eggs.qty, eggs.unit]).toEqual(['eggs', 1, 'dozen'])
    expect([oil.itemKey, oil.qty, oil.unit, oil.brandPref]).toEqual(['cooking_oil', 5, 'l', 'Dalda'])
    expect([yogurt.itemKey, yogurt.qty, yogurt.unit]).toEqual(['yogurt', 0.5, 'kg'])
    expect([milk.itemKey, milk.qty, milk.unit]).toEqual(['milk', 3, 'packet'])
    expect(r.items.every((i) => i.recognized)).toBe(true)
    expect(r.confidence).toBeGreaterThan(0.9)
  })
  it('Urdu script and number words', () => {
    const r = parseShoppingList('دو کلو چینی\nایک درجن انڈے\npao adrak')
    expect([r.items[0].itemKey, r.items[0].qty, r.items[0].unit]).toEqual(['sugar', 2, 'kg'])
    expect([r.items[1].itemKey, r.items[1].unit]).toEqual(['eggs', 'dozen'])
    expect([r.items[2].itemKey, r.items[2].qty, r.items[2].unit]).toEqual(['ginger', 0.25, 'kg'])
  })
  it('bare number uses count unit and typos are forgiven', () => {
    const r = parseShoppingList('anday 12 aur cheni 1kg; tamater')
    expect(r.items.map((i) => i.itemKey)).toEqual(['eggs', 'sugar', 'tomato'])
    expect(r.items[0].unit).toBe('piece')
  })
  it('unknown item kept for editing', () => {
    const r = parseShoppingList('2 purple crayons')
    expect(r.items).toHaveLength(1)
    expect(r.items[0].recognized).toBe(false)
    expect(r.items[0].qty).toBe(2)
  })
  it('masoor daal beats plain daal', () => {
    expect(parseShoppingList('1 kg masoor daal').items[0].itemKey).toBe('lentils_masoor')
  })
})

describe('DocInsights', () => {
  it('circular dates, amounts and actions', () => {
    const r = explainDoc(schoolCircular)
    expect(r.docType).toBe('school_circular')
    const dates = new Set(r.keyDetails.filter((k) => ['deadline', 'event', 'date'].includes(k.kind ?? '')).map((k) => k.value))
    for (const d of ['2026-11-05', '2026-10-28', '2026-10-31']) expect(dates.has(d)).toBe(true)
    expect(r.keyDetails.some((k) => k.kind === 'deadline' && k.value === '2026-10-28')).toBe(true)
    expect(r.keyDetails.some((k) => k.kind === 'amount' && k.value === '1500.0')).toBe(true)
    expect(r.keyDetails.some((k) => k.kind === 'amount' && k.value === '500.0')).toBe(true)
    expect(r.keyDetails.some((k) => k.kind === 'phone')).toBe(true)
    expect(r.actions.some((a) => a.dueDate === '2026-10-28' && a.textUr.startsWith('جمع'))).toBe(true)
    expect(r.actions.some((a) => a.dueDate === '2026-10-31' && a.textUr.startsWith('ادائیگی'))).toBe(true)
    expect(r.summaryEn[0]).toBe('Annual Sports Day and Fee Reminder')
  })
  it('medical documents get the safety line', () => {
    const r = explainDoc('Prescription\nPatient: sample\nTablet Panadol 500 mg twice daily\nDr. Sample, Sample Clinic')
    expect(r.docType).toBe('medical')
    expect(r.summaryEn[0]).toContain('not advice')
    expect(r.summaryUr[0]).toContain('مشورہ نہیں')
  })
})

describe('PriceMath', () => {
  const t = atTime('2026-10-20', 10)
  const p = (storeId: string, itemKey: string, pricePkr: number, packSize: number, unit: string): PricePoint => ({ storeId, itemKey, pricePkr, packSize, unit, reportedAt: t })

  it('unit prices', () => {
    expect(unitPrice(p('a', 'sugar', 165, 1, 'kg'))).toEqual([165, 'MASS'])
    expect(unitPrice(p('a', 'tea', 200, 500, 'g'))).toEqual([400, 'MASS'])
    expect(unitPrice(p('a', 'cooking_oil', 2950, 5, 'l'))).toEqual([590, 'VOLUME'])
    expect(unitPrice(p('a', 'eggs', 390, 1, 'dozen'))).toEqual([32.5, 'COUNT'])
  })
  it('outliers are dropped', () => {
    const clean = withoutOutliers([160, 165, 162, 168, 400])
    expect(clean).not.toContain(400)
    expect(clean).toHaveLength(4)
    expect(withoutOutliers([10, 900])).toEqual([10, 900])
  })
  it('spec 6.5 acceptance list compares with unit-price math', () => {
    const list = parseShoppingList('2 kg cheeni, 1 dozen anday, Dalda 5 litre, aadha kilo dahi, 3 packet doodh').items
    const needs: ListNeed[] = list.map((i) => ({ itemKey: i.itemKey!, quantity: quantityOf(i.qty ?? 1, i.unit) }))
    const points = [
      p('alfatah', 'sugar', 165, 1, 'kg'), p('alfatah', 'eggs', 390, 1, 'dozen'), p('alfatah', 'cooking_oil', 2950, 5, 'l'),
      p('alfatah', 'yogurt', 220, 1, 'kg'), p('alfatah', 'milk', 230, 1, 'packet'),
      p('imtiaz', 'sugar', 158, 1, 'kg'), p('imtiaz', 'eggs', 32, 1, 'piece'), p('imtiaz', 'cooking_oil', 610, 1, 'l'),
      p('imtiaz', 'milk', 225, 1, 'packet'),
      p('karyana', 'sugar', 170, 1, 'kg'), p('karyana', 'eggs', 360, 1, 'dozen'), p('karyana', 'yogurt', 200, 1, 'kg'),
    ]
    const c = compareBasket(needs, points)
    expect(c.itemsWithoutPrices).toEqual([])
    expect(c.cheapestPerItem.get('sugar')!.storeId).toBe('imtiaz')
    expect(c.cheapestPerItem.get('sugar')!.cost).toBeCloseTo(316, 9)
    expect(c.cheapestPerItem.get('eggs')!.storeId).toBe('karyana')
    expect(c.cheapestPerItem.get('cooking_oil')!.cost).toBeCloseTo(2950, 9)
    expect(c.cheapestPerItem.get('yogurt')!.cost).toBeCloseTo(100, 9)
    const single = c.bestSingleStore!
    expect(single.storeIds).toEqual(['alfatah'])
    expect(single.covered).toBe(5)
    expect(single.total).toBeCloseTo(330 + 390 + 2950 + 110 + 690, 9)
    const split = c.bestSplit!
    expect(split.covered).toBe(5)
    expect(split.total).toBeLessThan(single.total)
    expect(split.storeIds.length).toBeLessThanOrEqual(2)
    expect(c.savingsVsMostExpensive).toBeGreaterThan(0)
    expect(c.savingsVsAverage).toBeGreaterThanOrEqual(0)
    expect(c.savingsVsAverage).toBeLessThanOrEqual(c.savingsVsMostExpensive)
  })
  it('incomparable units are skipped', () => {
    const c = compareBasket([{ itemKey: 'milk', quantity: quantityOf(2, 'packet') }], [p('a', 'milk', 240, 1, 'l')])
    expect(c.itemsWithoutPrices).toEqual(['milk'])
  })
  it('line cost scales the priced pack to the need', () => {
    expect(lineCost(900, 'g', 860, 450, 'g')).toBeCloseTo(1720, 3)
    expect(lineCost(2, 'l', 2950, 5, 'l')).toBeCloseTo(1180, 3)
    expect(lineCost(1, 'dozen', 32.5, 1, 'piece')).toBeCloseTo(390, 3)
    expect(lineCost(3, 'packet', 240, 1, 'l')).toBeCloseTo(720, 3)
    expect(lineCost(2, 'kg', 240, 1, 'packet')).toBeCloseTo(240, 3)
  })
})

describe('BudgetCore', () => {
  const at = (day: number, hour: number, minute = 0): LDT => atTime(ldOf(2026, 10, day)!, hour, minute)
  const tx = (id: number, amount: number, o: Partial<Tx> & { cp?: string | null; ref?: string | null; refund?: boolean; account?: number | null } = {}): Tx => ({
    id, amount, at: o.at ?? at(10, 12), debit: o.debit ?? true, counterparty: o.cp ?? null, merchant: o.merchant ?? null,
    channel: o.channel ?? 'card', accountId: o.account === undefined ? 1 : o.account, category: 'other', excluded: o.excluded ?? false,
    isRefund: o.refund ?? false, referenceId: o.ref ?? null,
  })

  it('excluded transactions never count', () => {
    const txs = [tx(1, 1000), tx(2, 2500, { excluded: true }), tx(3, 500), tx(4, 3000, { debit: false })]
    expect(Exclusions.spent(txs)).toBe(1500)
    expect(Exclusions.received(txs)).toBe(3000)
    expect(Exclusions.spent(txs.map((t) => (t.id === 2 ? { ...t, excluded: false } : t)))).toBe(4000)
  })
  it('rules match case-insensitively and paused rules do nothing', () => {
    const rule: ExclusionRule = { id: 1, field: 'COUNTERPARTY', value: 'Ali Raza', paused: false }
    expect(Exclusions.matches(rule, tx(1, 100, { cp: 'ALI RAZA ' }))).toBe(true)
    expect(Exclusions.matches({ ...rule, paused: true }, tx(1, 100, { cp: 'Ali Raza' }))).toBe(false)
    expect(Exclusions.matches(rule, tx(1, 100, { cp: 'Sara Khan' }))).toBe(false)
    expect(Exclusions.matches({ id: 2, field: 'CHANNEL', value: 'atm', paused: false }, tx(1, 100, { channel: 'atm' }))).toBe(true)
    expect(Exclusions.matches({ id: 3, field: 'ACCOUNT', value: '7', paused: false }, tx(1, 100, { account: 7 }))).toBe(true)
  })
  it('a retroactive rule changes past totals', () => {
    const past = [tx(1, 5000, { cp: 'Mother' }), tx(2, 5000, { cp: 'Mother' }), tx(3, 800, { merchant: 'FOODPANDA' })]
    const rule: ExclusionRule = { id: 9, field: 'COUNTERPARTY', value: 'mother', paused: false }
    const applied = past.map((t) => (Exclusions.ruleFor([rule], t) ? { ...t, excluded: true } : t))
    expect(Exclusions.spent(past)).toBe(10800)
    expect(Exclusions.spent(applied)).toBe(800)
  })
  it('self-transfer pair within ten minutes', () => {
    const txs = [
      tx(1, 20000, { at: at(22, 9, 0), account: 1, channel: 'ibft' }),
      tx(2, 20000, { debit: false, at: at(22, 9, 2), account: 2, channel: 'ibft' }),
      tx(3, 20000, { debit: false, at: at(22, 11, 30), account: 2, channel: 'ibft' }),
      tx(4, 999, { at: at(22, 9, 1), account: 1 }),
    ]
    const pairs = Pairing.selfTransfers(txs)
    expect(pairs).toHaveLength(1)
    expect([pairs[0].debitId, pairs[0].creditId, pairs[0].kind]).toEqual([1, 2, 'SELF_TRANSFER'])
  })
  it('same account is not a self-transfer', () => {
    expect(Pairing.selfTransfers([tx(1, 500, { at: at(22, 9, 0), account: 1 }), tx(2, 500, { debit: false, at: at(22, 9, 1), account: 1 })])).toEqual([])
  })
  it('refund pairs with an earlier purchase', () => {
    const p = Pairing.refunds([tx(1, 1299, { at: at(10, 12), merchant: 'DARAZ' }), tx(2, 1299, { debit: false, at: at(17, 9), cp: 'DARAZ', refund: true })])
    expect(p).toHaveLength(1)
    expect([p[0].debitId, p[0].creditId]).toEqual([1, 2])
  })
  it('categorizer', () => {
    expect(categorize(tx(1, 1, { merchant: 'FOODPANDA' }), [])).toBe('food')
    expect(categorize(tx(1, 1, { channel: 'atm' }), [])).toBe('cash')
    expect(categorize(tx(1, 1, { merchant: 'LESCO', channel: 'bill' }), [])).toBe('bills')
    expect(categorize(tx(1, 1, { cp: 'Someone', channel: 'ibft' }), [])).toBe('transfers')
    expect(categorize(tx(1, 1, { debit: false, cp: 'SAMPLE CO' }), [])).toBe('income')
    expect(categorize(tx(1, 1, { merchant: 'FOODPANDA' }), [{ field: 'MERCHANT', pattern: 'foodpanda', category: 'groceries' }])).toBe('groceries')
  })
  it('bill payment matches within one percent', () => {
    const bills = [{ id: 5, provider: 'LESCO', billType: 'electricity', issueDate: '2026-10-11', amountWithin: 6407, amountAfter: 6945 }]
    const today = '2026-10-22'
    const bill = (amount: number, o: Partial<Tx> = {}) => tx(1, amount, { merchant: 'LESCO', channel: 'bill', at: at(20, 10), ...o })
    expect(matchBill(bill(6407), bills, today)).toBe(5)
    expect(matchBill(bill(6440), bills, today)).toBe(5)
    expect(matchBill(bill(6600), bills, today)).toBeNull()
    expect(matchBill(bill(6407, { at: at(5, 10) }), bills, today)).toBeNull()
    expect(matchBill(bill(6407, { merchant: 'KFC', channel: 'card' }), bills, today)).toBeNull()
    expect(matchBill(bill(6407, { debit: false }), bills, today)).toBeNull()
  })
  it('dedupe', () => {
    const a = tx(1, 500, { at: at(22, 9, 0), ref: 'TID123' })
    expect(isDuplicate(a, tx(2, 500, { at: at(22, 9, 30), ref: 'tid123' }))).toBe(true)
    expect(isDuplicate(a, tx(2, 500, { at: at(22, 9, 1), ref: 'TID999' }))).toBe(false)
    expect(isDuplicate(tx(1, 500, { at: at(22, 9, 0) }), tx(2, 500, { at: at(22, 9, 3) }))).toBe(true)
    expect(isDuplicate(tx(1, 500, { at: at(22, 9, 0) }), tx(2, 500, { at: at(22, 9, 10) }))).toBe(false)
    expect(dedupeKey(500, true, at(22, 9, 0), 'TID1')).toBe(dedupeKey(500, true, at(22, 9, 4), 'tid1'))
  })
  it('sender to bank', () => {
    expect(bankForSender('MeezanBank')?.id).toBe('MEEZAN')
    expect(bankForSender('JazzCash')?.id).toBe('JAZZCASH')
    expect(bankForSender('8079')).toBeNull()
  })
  it('CSV statement with debit/credit columns', () => {
    const csv = ['Account statement (fictional)', 'Date,Description,Debit,Credit,Balance', '01/10/2026,"SALARY SAMPLE CO",,85000.00,90000.00',
      '03/10/2026,POS FOODPANDA,"1,250.00",,88750.00', '05/10/2026,ATM CASH,5000,,83750'].join('\n')
    const rows = parseCsvStatement(csv)
    expect(rows).toHaveLength(3)
    expect([rows[0].debit, rows[0].amount]).toEqual([false, 85000])
    expect([rows[1].amount, rows[1].debit, rows[1].date]).toEqual([1250, true, '2026-10-03'])
  })
})

describe('PastedSms', () => {
  it('splits on blank lines and drops fragments', () => {
    const text = 'PKR 1,250.00 debited from your HBL A/C **1234 at FOODPANDA on 22-10-26.\n\nok\n\r\n' +
      'Rs. 5,000 received from SAMPLE PERSON in your JazzCash account. TID 123456789\n   \nYour OTP is 445566. Do not share it.'
    const parts = PastedSms.split(text)
    expect(parts).toHaveLength(3)
    expect(parts[0].startsWith('PKR 1,250.00')).toBe(true)
    expect(parts[2].startsWith('Your OTP')).toBe(true)
  })
  it('finds the bank named in the text', () => {
    expect(bankInText('PKR 500 debited from HBL A/C')?.id).toBe('HBL')
    expect(bankInText('Rs 300 sent via Jazz Cash')?.id).toBe('JAZZCASH')
    expect(bankInText('Your JS Bank account was credited')?.id).toBe('JS')
    expect(bankInText('Meezan Bank: PKR 900 withdrawn at ATM')?.id).toBe('MEEZAN')
    expect(bankInText('Paid to a shop in Lahore, Punjab')).toBeNull()
    expect(bankInText('Ref SHBL7 paid')).toBeNull()
    expect(PastedSms.senderFor('PKR 500 debited from HBL A/C')).toBe('HBL')
    expect(PastedSms.senderFor('PKR 500 debited from your account')).toBe('PASTED')
  })
  it('shared bank alerts go to budget, other text does not', () => {
    expect(PastedSms.isBankAlert('PKR 1,250.00 debited from your HBL A/C **1234 at FOODPANDA on 22-10-26.')).toBe(true)
    expect(PastedSms.isBankAlert('School fee Rs 5,000 is due on 30 Oct. Please pay at the office.')).toBe(false)
    expect(PastedSms.isBankAlert('Your HBL OTP is 445566. Do not share it with anyone.')).toBe(false)
  })
})

describe('Masker', () => {
  it('masks identifiers, keeps amounts and dates', () => {
    const sms = 'PKR 1,250.00 debited from A/C 01234567890123 on 22-10-2026. CNIC 35202-1234567-1. Call 0300-1234567. ' +
      'IBAN PK36SCBL0000001123456702 card 4111 1111 1111 1111 ref 99 11234 0001234 U'
    const r = Masker.forCloud(sms)
    expect(r.text).toContain('1,250.00')
    expect(r.text).toContain('22-10-2026')
    for (const s of ['01234567890123', '35202-1234567-1', '0300-1234567', 'PK36SCBL0000001123456702', '4111 1111 1111 1111', '0001234']) expect(r.text).not.toContain(s)
    expect(r.maskedCount).toBeGreaterThanOrEqual(6)
  })
  it('sharing also masks names but not price tags', () => {
    const out = Masker.forSharing('NAME & ADDRESS: Sample Person\nS/O Someone\nMRP 250\nUnits 186').text
    expect(out).not.toContain('Sample Person')
    expect(out).not.toContain('Someone')
    expect(out).toContain('MRP 250')
    expect(out).toContain('Units 186')
  })
})

describe('Weekly summary', () => {
  it('builds lines from rounded numbers', () => {
    const r = buildWeeklySummary({ units_used: '120', units_limit: '200', units_projected: '230', next_bill_provider: 'LESCO', next_bill_days: '1', budget_category_en: 'Food', budget_category_ur: 'کھانا', budget_pct: '85', spend_week: '12000', spend_prev_week: '10000' }, '2026-10-20')
    expect(r.linesEn).toHaveLength(4)
    expect(r.linesEn[0]).toContain('may reach 230')
    expect(r.linesEn[1]).toBe('LESCO bill is due tomorrow.')
    expect(r.linesEn[2]).toBe('Food budget is 85% used.')
    expect(r.linesEn[3]).toContain('20% more')
    expect(r.linesUr).toHaveLength(4)
  })
  it('all calm when nothing to say', () => {
    expect(buildWeeklySummary({}).linesEn[0]).toMatch(/^All calm/)
  })
})
