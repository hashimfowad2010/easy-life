// Same cases and fixtures as BillParserTest.kt / TextToolsTest / SmsParserTest.kt in the Android app.
import { describe, expect, it } from 'vitest'
import lescoClean from '@app-fixtures/bills/lesco_clean.txt?raw'
import lescoNoisy from '@app-fixtures/bills/lesco_scrambled_noisy.txt?raw'
import schoolFee from '@app-fixtures/bills/school_fee_voucher.txt?raw'
import ptcl from '@app-fixtures/bills/ptcl_internet.txt?raw'
import { atTime } from '../time'
import { parseBill } from './billParser'
import { isSecurityMessage, parseSms, type SmsKind } from './smsParser'
import { Dates, Labels, Num, docFromText, rows, type OcrDocument } from './textTools'

describe('BillParser', () => {
  it('clean LESCO bill: all fields', () => {
    const r = parseBill(docFromText(lescoClean))
    expect(r.billType).toBe('electricity')
    expect(r.provider).toBe('LESCO')
    expect(r.referenceNo).toBe('99 11234 0001234 U')
    expect(r.billingMonth).toBe('2026-10')
    expect(r.readingDate).toBe('2026-10-09')
    expect(r.issueDate).toBe('2026-10-11')
    expect(r.dueDate).toBe('2026-10-23')
    expect(r.amountWithinDue).toBe(6407)
    expect(r.amountAfterDue).toBe(6945)
    expect(r.unitsConsumed).toBe(186)
    expect(r.previousReading).toBe(10425)
    expect(r.presentReading).toBe(10611)
    expect(r.consumerStatusPrinted).toBe('non_protected')
    expect(r.history).toHaveLength(12)
    expect(r.history[0].month).toBe('2025-10')
    expect(r.history.find((h) => h.month === '2026-07')!.units).toBe(201)
    expect(r.history[0].amount).toBe(2185)
    expect(r.uncertainFields).toEqual([])
    expect(r.confidence).toBeGreaterThanOrEqual(0.85)
  })

  it('scrambled noisy LESCO still reads and flags guesses', () => {
    const r = parseBill(docFromText(lescoNoisy))
    expect(r.provider).toBe('LESCO')
    expect(r.readingDate).toBe('2026-10-09')
    expect(r.issueDate).toBe('2026-10-11')
    expect(r.dueDate).toBe('2026-10-23')
    expect(r.billingMonth).toBe('2026-10')
    expect(r.amountWithinDue).toBe(6407)
    expect(r.amountAfterDue).toBe(6945)
    expect(r.unitsConsumed).toBe(186)
    expect(r.presentReading).toBe(10611)
    expect(r.previousReading).toBe(10425)
    expect(r.referenceNo).toBe('99 11234 0001234 U')
    expect(r.uncertainFields).toContain('dueDate')
    expect(r.confidence).toBeLessThan(0.85)
  })

  it('header row rebuilt from boxes', () => {
    const doc: OcrDocument = {
      lines: [
        { text: 'LESCO', box: { left: 10, top: 10, right: 120, bottom: 40 } },
        { text: 'READING DATE', box: { left: 10, top: 100, right: 150, bottom: 120 } },
        { text: 'ISSUE DATE', box: { left: 200, top: 102, right: 330, bottom: 122 } },
        { text: 'DUE DATE', box: { left: 400, top: 98, right: 500, bottom: 118 } },
        { text: '09-OCT-26', box: { left: 12, top: 140, right: 140, bottom: 160 } },
        { text: '11-OCT-26', box: { left: 202, top: 141, right: 330, bottom: 161 } },
        { text: '23-OCT-26', box: { left: 402, top: 139, right: 520, bottom: 159 } },
      ],
    }
    expect(rows(doc)).toEqual(['LESCO', 'READING DATE   ISSUE DATE   DUE DATE', '09-OCT-26   11-OCT-26   23-OCT-26'])
    const r = parseBill(doc)
    expect(r.readingDate).toBe('2026-10-09')
    expect(r.issueDate).toBe('2026-10-11')
    expect(r.dueDate).toBe('2026-10-23')
    expect(r.uncertainFields).not.toContain('dueDate')
  })

  it('school fee voucher', () => {
    const r = parseBill(docFromText(schoolFee))
    expect(r.billType).toBe('school_fee')
    expect(r.provider).toBe('SAMPLE GRAMMAR SCHOOL (FICTIONAL)')
    expect(r.billingMonth).toBe('2026-10')
    expect(r.issueDate).toBe('2026-10-01')
    expect(r.dueDate).toBe('2026-10-10')
    expect(r.amountWithinDue).toBe(13500)
    expect(r.amountAfterDue).toBe(14000)
    expect(r.unitsConsumed).toBeNull()
  })

  it('PTCL internet bill', () => {
    const r = parseBill(docFromText(ptcl))
    expect(r.billType).toBe('internet')
    expect(r.provider).toBe('PTCL')
    expect(r.billingMonth).toBe('2026-09')
    expect(r.issueDate).toBe('2026-10-05')
    expect(r.dueDate).toBe('2026-10-20')
    expect(r.amountWithinDue).toBe(3499)
    expect(r.amountAfterDue).toBe(3649)
  })

  it('empty text gives low confidence, no crash', () => {
    const r = parseBill(docFromText(''))
    expect(r.billType).toBe('other')
    expect(r.confidence).toBeLessThanOrEqual(0.2)
  })
})

describe('Text tools', () => {
  it('OCR digit fixes', () => {
    expect(Num.fixDigits('2,4l2')).toBe('2,412')
    expect(Num.fixDigits('1O425')).toBe('10425')
    expect(Num.fixDigits('OCT25')).toBe('OCT25')
    expect(Num.fixDigits('L000123')).toBe('L000123')
    expect(Num.fixDigits('A-1(01)T')).toBe('A-1(01)T')
  })
  it('amounts', () => {
    expect(Num.parseAmount('Rs. 1,250')).toBe(1250)
    expect(Num.parseAmount('PKR 1,250.50')).toBe(1250.5)
    expect(Num.parseAmount('12,500/-')).toBe(12500)
    expect(Num.amounts('due 23-10-2026 pay 6,407').map((a) => a.value)).toEqual([6407])
  })
  it('Pakistani dates', () => {
    expect(Dates.parse('23-OCT-26')).toBe('2026-10-23')
    expect(Dates.parse('23-0CT-26')).toBe('2026-10-23')
    expect(Dates.parse('23/10/2026')).toBe('2026-10-23')
    expect(Dates.parse('2026-10-23')).toBe('2026-10-23')
    expect(Dates.parse('Oct 23, 2026')).toBe('2026-10-23')
    expect(Dates.parse('5th November 2026')).toBe('2026-11-05')
    expect(Dates.parse('12/01/2026')).toBe('2026-01-12')
    expect(Dates.parse('01/12/2026')).toBe('2026-12-01')
    expect(Dates.parse('10/25/2026')).toBe('2026-10-25')
    expect(Dates.parse('Voucher 2026-10-00123')).toBeNull()
    const months = Dates.findMonths('BILL MONTH OCT 26')
    expect(months).toHaveLength(1)
    expect(months[0].value).toBe('2026-10')
    expect(Dates.monthOf('MARKET')).toBeNull()
  })
  it('fuzzy labels', () => {
    expect(Labels.contains('DUE DAIE   23-OCT-26', 'DUE DATE')).toBe(true)
    expect(Labels.contains('PAYABLE WlTHIN DUE DATE', 'PAYABLE WITHIN DUE DATE')).toBe(true)
    expect(Labels.contains('ISSUE DATE', 'DUE DATE')).toBe(false)
    expect(Labels.contains('CONNECTED LOAD', 'CONNECTION DATE')).toBe(false)
  })
})

interface Case {
  name: string
  sender: string
  body: string
  kind: SmsKind
  amount?: number
  direction?: string
  channel?: string
  counterparty?: string
  merchant?: string
  currency?: string
  refund?: boolean
  balance?: number
  timestamp?: string
}

const C = (name: string, sender: string, body: string, kind: SmsKind, extra: Partial<Case> = {}): Case => ({ name, sender, body, kind, ...extra })

// 33 FICTIONAL bank/wallet SMS, identical to the app's SmsParserTest.
const cases: Case[] = [
  C('hbl card purchase', 'HBL', 'Dear Customer, PKR 2,450.00 has been debited from your A/C ****1234 for purchase at SAMPLE MART LAHORE on 21-10-2026 14:32. Avl Bal PKR 45,210.55', 'TRANSACTION', { amount: 2450, direction: 'debit', channel: 'card', merchant: 'SAMPLE MART LAHORE', balance: 45210.55, timestamp: '2026-10-21T14:32' }),
  C('ubl atm', 'UBL', 'UBL: Cash withdrawal of Rs.10,000 from ATM on 20-Oct-26 at 18:05 from A/C XX5678. Avail Bal Rs.23,400', 'TRANSACTION', { amount: 10000, direction: 'debit', channel: 'atm', timestamp: '2026-10-20T18:05' }),
  C('mcb ibft out', 'MCB', 'MCB: Funds Transfer of PKR 15,000.00 to ALI RAZA (Meezan Bank) from your A/C *9012 on 19/10/2026 10:15 AM. Ref# 4839201746', 'TRANSACTION', { amount: 15000, direction: 'debit', channel: 'ibft', counterparty: 'ALI RAZA', timestamp: '2026-10-19T10:15' }),
  C('meezan raast in', 'MEEZANBANK', 'Meezan Bank: You have received PKR 3,500.00 via Raast from SARA KHAN in your account ending 3344 on 18-10-2026. TID: RST882716', 'TRANSACTION', { amount: 3500, direction: 'credit', channel: 'raast', counterparty: 'SARA KHAN' }),
  C('jazzcash sent', 'JazzCash', 'You have sent Rs. 1,000.00 to 0300XXXXXXX AHMED. TID: 1234567890. Fee: Rs. 0.00. Balance: Rs. 2,345.67', 'TRANSACTION', { amount: 1000, direction: 'debit', channel: 'wallet', counterparty: '0300XXXXXXX AHMED', balance: 2345.67 }),
  C('easypaisa received', 'easypaisa', 'Rs 750.00 received from 0345XXXXXXX BILAL in your Easypaisa account. Trx ID 99887766.', 'TRANSACTION', { amount: 750, direction: 'credit', channel: 'wallet', counterparty: '0345XXXXXXX BILAL' }),
  C('lesco bill via bank', 'HBL', 'Dear Customer, your LESCO bill of PKR 6,407.00 for Ref No. 99XXXXXXXX has been paid from A/C ****1234 on 20-10-2026. TID 5566778899', 'TRANSACTION', { amount: 6407, direction: 'debit', channel: 'bill', merchant: 'LESCO' }),
  C('refund', 'HBL', 'HBL: PKR 1,299.00 refund credited to your card ending 4321 from DARAZ on 17-10-2026.', 'TRANSACTION', { amount: 1299, direction: 'credit', channel: 'card', counterparty: 'DARAZ', refund: true }),
  C('reversal', 'UBL', 'UBL: Transaction of Rs.2,000 reversed to your A/C XX5678 on 16-10-2026.', 'TRANSACTION', { amount: 2000, direction: 'credit', refund: true }),
  C('foreign currency', 'ALFALAH', 'Alfalah: USD 12.99 charged on your card **7788 at NETFLIX.COM on 15-10-2026. Avl limit PKR 80,000', 'TRANSACTION', { amount: 12.99, direction: 'debit', channel: 'card', merchant: 'NETFLIX', currency: 'USD' }),
  C('salary', 'MCB', 'MCB: Your A/C *9012 has been credited with PKR 85,000.00 SALARY from SAMPLE COMPANY PVT LTD on 01-10-2026.', 'TRANSACTION', { amount: 85000, direction: 'credit', counterparty: 'SAMPLE COMPANY PVT LTD' }),
  C('cheque deposit', 'ABL', 'Allied Bank: Cheque of Rs. 25,000 deposited in A/C ...3322 on 12-10-2026 for clearing.', 'TRANSACTION', { amount: 25000, direction: 'credit', channel: 'cheque' }),
  C('bop pos', 'BOP', 'BOP: Rs 3,150 spent on Debit Card ending 1122 at ALFATAH MODEL TOWN on 22-10-26 at 7:45 PM', 'TRANSACTION', { amount: 3150, direction: 'debit', channel: 'card', merchant: 'ALFATAH MODEL TOWN', timestamp: '2026-10-22T19:45' }),
  C('askari online', 'ASKARI', 'Askari Bank: PKR 4,999 debited for online purchase at FOODPANDA on 21/10/2026', 'TRANSACTION', { amount: 4999, direction: 'debit', channel: 'card', merchant: 'FOODPANDA' }),
  C('nayapay raast in', 'NayaPay', 'You received Rs. 2,000 from Usman via Raast. Tx ID: NP12345678', 'TRANSACTION', { amount: 2000, direction: 'credit', channel: 'raast', counterparty: 'Usman' }),
  C('sadapay card', 'SadaPay', 'You paid Rs 450 to CAFE SAMPLE using your SadaPay card.', 'TRANSACTION', { amount: 450, direction: 'debit', channel: 'card', counterparty: 'CAFE SAMPLE' }),
  C('js ibft in', 'JSBANK', 'JS Bank: IBFT of PKR 12,000 received from HAMZA ALI A/C ***4455 on 20-10-2026', 'TRANSACTION', { amount: 12000, direction: 'credit', channel: 'ibft', counterparty: 'HAMZA ALI' }),
  C('credit card used', 'SCB', 'SC: Your credit card ending 9988 was used for PKR 7,500.00 at SAMPLE PHARMACY on 19-10-2026.', 'TRANSACTION', { amount: 7500, direction: 'debit', channel: 'card', merchant: 'SAMPLE PHARMACY' }),
  C('faysal atm', 'FAYSALBANK', 'Faysal Bank: ATM Cash Withdrawal PKR 5,000 on 18-10-2026 13:00 A/C xx7766', 'TRANSACTION', { amount: 5000, direction: 'debit', channel: 'atm' }),
  C('jazzcash bill', 'JazzCash', 'Your PTCL bill of Rs. 3,499 has been paid successfully. TID: 7766554433', 'TRANSACTION', { amount: 3499, direction: 'debit', channel: 'bill', merchant: 'PTCL' }),
  C('self transfer out', 'HBL', 'HBL: PKR 20,000.00 transferred to your own A/C ****8899 (Meezan) on 22-10-2026 09:00', 'TRANSACTION', { amount: 20000, direction: 'debit', channel: 'ibft' }),
  C('self transfer in', 'MEEZANBANK', 'Meezan Bank: PKR 20,000.00 received from HBL A/C ****1234 on 22-10-2026 09:02', 'TRANSACTION', { amount: 20000, direction: 'credit', counterparty: 'HBL' }),
  C('cashback is a credit not a promo', 'JazzCash', 'JazzCash: Cashback of Rs. 50 has been credited to your account. Enjoy!', 'TRANSACTION', { amount: 50, direction: 'credit' }),
  C('promo without amount', 'HBL', 'HBL: Get 20% OFF at partner restaurants with your HBL card! Offer valid till 31 Oct. T&Cs apply.', 'PROMO'),
  C('loan promo with amount', 'UBL', 'Apply now for a personal loan up to PKR 500,000! Visit www.sample.pk', 'PROMO'),
  C('otp english', 'HBL', '123456 is your OTP for HBL Mobile. Do not share it with anyone.', 'SECURITY'),
  C('otp urdu', '8079', 'آپ کا او ٹی پی 4567 ہے۔ کسی کو مت بتائیں', 'SECURITY'),
  C('login alert', 'UBL', 'UBL Digital: New device login attempt on your account at 10:30. If not you, call 111-825-888', 'SECURITY'),
  C('pin changed', 'MCB', 'Your ATM PIN has been changed successfully.', 'SECURITY'),
  C('verification code', 'NayaPay', 'Your verification code is 889911', 'SECURITY'),
  C('otp with amount is still discarded', 'DARAZ', 'Use OTP 4321 to confirm payment of PKR 2,500 at DARAZ', 'SECURITY'),
  C('service message', 'HBL', 'Dear customer, your cheque book request has been received.', 'UNKNOWN'),
  C('balance inquiry', 'HBL', 'Your A/C ****1234 balance is PKR 45,000.00 as of 22-10-2026', 'UNKNOWN'),
]

describe('SmsParser (33 fictional fixtures)', () => {
  it('has at least thirty fixtures, five security', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30)
    expect(cases.filter((c) => c.kind === 'SECURITY').length).toBeGreaterThanOrEqual(5)
  })

  it('every fixture', () => {
    const received = atTime('2026-10-22', 12)
    const failures: string[] = []
    for (const c of cases) {
      const o = parseSms(c.sender, c.body, received)
      const check = (field: string, expected: unknown, actual: unknown) => {
        if (expected !== undefined && expected !== actual) failures.push(`${c.name}: ${field} expected <${expected}> but was <${actual}>`)
      }
      check('kind', c.kind, o.kind)
      if (c.kind === 'TRANSACTION') {
        const r = o.result
        if (!r) {
          failures.push(`${c.name}: no result`)
          continue
        }
        check('amount', c.amount, r.amount)
        check('direction', c.direction, r.direction)
        check('channel', c.channel, r.channel)
        check('counterparty', c.counterparty, r.counterparty)
        check('merchant', c.merchant, r.merchant)
        check('currency', c.currency ?? 'PKR', r.currency)
        check('refund', c.refund, r.isRefund)
        check('balance', c.balance, r.balanceAfter)
        check('timestamp', c.timestamp, r.timestamp)
      }
    }
    expect(failures).toEqual([])
  })

  it('OTP is detected before anything else', () => {
    expect(isSecurityMessage('Your One-Time Password is 1234')).toBe(true)
    expect(isSecurityMessage('Never share your PIN')).toBe(true)
    expect(isSecurityMessage('PKR 500 debited from your account')).toBe(false)
  })

  it('no date uses the received time', () => {
    const r = parseSms('UBL', 'Rs 500 debited from A/C XX1111', atTime('2026-10-22', 8, 30)).result!
    expect(r.timestamp).toBe('2026-10-22T08:30')
    expect(r.counterparty).toBeNull()
  })
})
