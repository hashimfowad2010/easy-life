// Bank / wallet SMS -> transaction, fully on the device. Port of core/parse/SmsParser.kt.
// Pipeline: OTP/security filter (discard, never stored) -> transaction templates -> promo filter -> unknown (review).
import type { SmsParseResult } from '../ai/schemas'
import { westernDigits } from '../ai/masker'
import { atTime, ldtDate, type LDT } from '../time'
import { Dates, allMatches, g, mStart } from './textTools'

export type SmsKind = 'SECURITY' | 'TRANSACTION' | 'PROMO' | 'UNKNOWN'

export interface SmsOutcome {
  kind: SmsKind
  result: SmsParseResult | null
  templateId?: string | null
}

const securityPatterns = [
  /\b(?:otp|o\.t\.p|tpin|mpin|cvv|cvc)\b/i,
  /\bpin\b/i,
  /\b(?:password|passcode|pass\s*code|passkey)\b/i,
  /\bone[\s-]?time\b/i,
  /\b(?:verification|verify|authentication|activation|security|confirmation|login|sign[\s-]?in)\s+(?:code|attempt|request|key)\b/i,
  /\b(?:do\s*not|don'?t|never)\s+share\b/i,
  /(?<!\b(?:branch|till|merchant|store|bank|area|postal|promo)\s)\bcode\s*(?:is\s*:?|[:=-])?\s*\d{4,8}\b/i,
  /\b\d{4,8}\s+is\s+your\b/i,
  // Codes sent without the word "OTP": "Use 493021 to complete...", "118204 to confirm".
  /\b(?:use|enter|type|quote)\s+(?:the\s+)?\d{4,8}\b(?!\s*(?:PKR|Rs))/i,
  /\b\d{4,8}\s+to\s+(?:authori[sz]e|verify|confirm|complete|approve|log\s?in|sign\s?in|activate)\b/i,
  /کوڈ[^0-9]{0,20}[0-9]{4,8}|(?<![0-9])[0-9]{4,8}[^0-9]{0,12}کوڈ/,
  /\b(?:device|new device)\s+(?:registration|linked|login)\b/i,
  /(?:او\s*ٹی\s*پی|پاس\s*ورڈ|خفیہ\s*کوڈ|کوڈ\s*کسی)/,
]

/** "Never share your OTP, PIN or password with anyone." at the end of ordinary bank alerts. */
const safetyAdvice = /[^.!\n]*\b(?:do\s*not|don'?t|never)\s+share\b[^.!\n]*(?:[.!\n]|$)/gi
const finishedTransaction = /\b(?:debited|credited|received|withdrawn|deducted)\b/i
const mayCarryCode = /\b(?:code|use|enter|will\s+be|to\s+(?:confirm|verify|complete|approve|authori[sz]e))\b/i

/**
 * OTPs, PINs, passwords and login alerts: dropped before anything else. A finished transaction that only ends with
 * the bank's "never share your PIN" advice is not one of them; if anything else looks like a code, it is dropped.
 */
export function isSecurityMessage(raw: string): boolean {
  const body = westernDigits(raw)
  if (!securityPatterns.some((p) => p.test(body))) return false
  const rest = body.replace(safetyAdvice, ' ')
  const onlyAdvice = rest !== body && finishedTransaction.test(rest) && /\b(?:PKR|Rs)\b/i.test(rest) && !mayCarryCode.test(rest) && !securityPatterns.some((p) => p.test(rest))
  return !onlyAdvice
}

const promoPatterns = [
  /\b(?:offer|discount|win|winner|lucky\s+draw|apply\s+now|avail|limited\s+time|sale|promo|congratulations|pre-?approved|upgrade|download|install)\b/i,
  /\d+\s*%\s*off/i,
  /(?:https?:\/\/|www\.)/i,
  /\bdial\s*\*/i,
]

export const isPromo = (body: string) => promoPatterns.some((p) => p.test(body))

const AMOUNT = String.raw`([\d,]+(?:\.\d{1,2})?)`
const amountPatterns = [
  new RegExp(String.raw`\b(PKR|Rs\.?|RS)\s?` + AMOUNT, 'i'),
  new RegExp(String.raw`\b(USD|EUR|GBP|AED|SAR|US\$)\s?` + AMOUNT, 'i'),
  new RegExp(AMOUNT + String.raw`\s?(PKR|Rs)\b`, 'i'),
]
const debitWords = /\b(?:debited|debit|deducted|withdrawn|withdrawal|spent|paid|payment\s+of|purchase|purchased|sent|charged|used\s+for|bill\s+paid)\b/i
const creditWords = /\b(?:credited|credit(?!\s*card)|received|deposited|deposit|refund(?:ed)?|reversal|reversed|cashback|salary|added\s+to\s+your)\b/i
const weakDebitWords = /\b(?:transferred\s+to|transfer\s+to|funds?\s+transfer(?:red)?|transfer\s+of)\b/i
const weakCreditWords = /\btransferred\s+from\b/i
const refundWords = /\b(?:refund(?:ed)?|reversal|reversed|chargeback)\b/i
const balanceLike = /\b(?:bal(?:ance)?|limit|avl|avail(?:able)?)\b\W{0,3}(?:is\s*|:\s*)?(?:PKR|Rs\.?)\s?[\d,]+(?:\.\d{1,2})?/i

const namePart = String.raw`([A-Za-z0-9][A-Za-z0-9 .&'*/-]{1,40}?)`
const stopAfterName = String.raw`(?=\s+(?:on|at|via|ref|tid|trx|from|to|for|in|using|with|dated|avl|avail|bal|is|has|was|your|a/c|acct|account|successfully)\b|\s*\(|[.,;!]|\s*$)`
const toPattern = new RegExp(String.raw`\b(?:sent\s+to|transferred\s+to|transfer\s+to|paid\s+to|to)\s+` + namePart + stopAfterName, 'i')
const fromPattern = new RegExp(String.raw`\b(?:received\s+from|transferred\s+from|from)\s+` + namePart + stopAfterName, 'i')
const atPattern = new RegExp(String.raw`\b(?:at|purchase\s+at|payment\s+at|POS\s+at)\s+` + namePart + stopAfterName, 'i')
const refPattern = /\b(?:ref(?:erence)?|tid|trx\s*id|txn\s*id|tx\s*id|tran(?:saction)?\s*id|rrn|stan)[\s.:#-]*(?:no\.?)?[\s.:#-]*([A-Za-z0-9]{5,24})\b/i
const balancePattern = new RegExp(String.raw`\b(?:avl\.?|avail(?:able)?|current|new)?\s*(?:bal(?:ance)?)\.?\s*(?:is|:)?\s*(?:PKR|Rs\.?)\s?` + AMOUNT, 'i')
const timePattern = /\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?\b/i

const billers = ['LESCO', 'IESCO', 'FESCO', 'GEPCO', 'MEPCO', 'PESCO', 'HESCO', 'SEPCO', 'QESCO', 'K-ELECTRIC', 'SNGPL', 'SSGC', 'PTCL', 'WASA', 'NAYATEL', 'STORMFIBER']
const walletSenders = ['JAZZCASH', 'EASYPAISA', 'NAYAPAY', 'SADAPAY', 'UPAISA', 'ZINDIGI']

/** receivedAt: naive local time the message arrived (used if the SMS has no date). */
export function parseSms(sender: string, body: string, receivedAt: LDT | null = null): SmsOutcome {
  if (isSecurityMessage(body)) return { kind: 'SECURITY', result: { isTransaction: false, kind: 'security', confidence: 1 } }
  const money = findAmount(body)
  const debit = debitWords.test(body) || weakDebitWords.test(body)
  const credit = creditWords.test(body) || weakCreditWords.test(body)
  if (money && (debit || credit)) {
    const tx = transaction(sender, body, money, debit, credit, receivedAt)
    return { kind: 'TRANSACTION', result: tx, templateId: tx.templateId }
  }
  if (isPromo(body)) return { kind: 'PROMO', result: { isTransaction: false, kind: 'promo', confidence: 0.9 } }
  return { kind: 'UNKNOWN', result: null }
}

interface Money {
  currency: string
  amount: number
  start: number
  end: number
}

function findAmount(body: string): Money | null {
  const skip = allMatches(balanceLike, body).map((m) => [m.index, m.index + m[0].length - 1])
  const cands: Money[] = []
  amountPatterns.forEach((p, index) => {
    for (const m of allMatches(p, body)) {
      const s = m.index
      const e = m.index + m[0].length - 1
      if (skip.some(([a, b]) => a <= s && e <= b)) continue
      const [cur, num] = index === 2 ? [g(m, 2), g(m, 1)] : [g(m, 1), g(m, 2)]
      const value = Number(num.replace(/,/g, ''))
      if (!Number.isFinite(value) || value <= 0 || num.replace(/,/g, '') === '') continue
      const c = cur.toUpperCase().replace(/\.+$/, '')
      const currency = c === 'PKR' || c === 'RS' ? 'PKR' : c === 'US$' ? 'USD' : cur.toUpperCase()
      cands.push({ currency, amount: value, start: s, end: e })
    }
  })
  if (!cands.length) return null
  return cands.reduce((a, b) => (b.start < a.start ? b : a))
}

const cleanName = (raw: string) => raw.trim().replace(/[.,\-/]+$/, '').replace(/\s+/g, ' ').slice(0, 40)
const looksLikeAccountWord = (s: string) => /^(?:your|you|a\/?c|acct|account|card|wallet|mobile\s+account|the)\b/i.test(s)

function transaction(sender: string, body: string, money: Money, debitWord: boolean, creditWord: boolean, receivedAt: LDT | null): SmsParseResult {
  const upper = body.toUpperCase()
  const senderUpper = sender.toUpperCase().replace(/ /g, '')
  const isRefund = refundWords.test(body)
  const uncertain: string[] = []
  const strongDebit = debitWords.test(body)
  const strongCredit = creditWords.test(body)
  let direction: string
  if (isRefund) direction = 'credit'
  else if (strongDebit && !strongCredit) direction = 'debit'
  else if (strongCredit && !strongDebit) direction = 'credit'
  else if (strongDebit && strongCredit) {
    const d = Math.min(...allMatches(debitWords, body).map((m) => Math.abs(mStart(m) - money.start)))
    const c = Math.min(...allMatches(creditWords, body).map((m) => Math.abs(mStart(m) - money.start)))
    uncertain.push('direction')
    direction = d <= c ? 'debit' : 'credit'
  } else if (weakCreditWords.test(body)) direction = 'credit'
  else if (debitWord) direction = 'debit'
  else direction = creditWord ? 'credit' : 'debit'

  const isWallet = walletSenders.some((w) => senderUpper.includes(w)) || /\b(?:wallet|mobile\s+account)\b/i.test(body)
  const biller = billers.find((b) => upper.includes(b)) ?? null
  const channel = /\bATM\b|cash\s+withdrawal/i.test(body) ? 'atm'
    : /\braast\b/i.test(body) ? 'raast'
    : /\bIBFT\b|inter\s*bank|funds?\s+transfer/i.test(body) ? 'ibft'
    : biller != null || /\bbill\b/i.test(body) ? 'bill'
    : /\bcheque\b|\bclearing\b/i.test(body) ? 'cheque'
    : /\b(?:card|POS|purchase|e-?com|online\s+shopping)\b/i.test(body) ? 'card'
    : isWallet ? 'wallet'
    : /\btransfer/i.test(body) ? 'ibft'
    : 'other'

  let merchant: string | null = biller
  if (merchant == null) {
    const m = atPattern.exec(body)
    if (m && (channel === 'card' || channel === 'bill' || channel === 'other')) merchant = cleanName(g(m, 1))
  }
  const cm = direction === 'debit' ? toPattern.exec(body) : fromPattern.exec(body)
  let counterparty: string | null = cm ? cleanName(g(cm, 1)) : null
  if (counterparty != null && (counterparty.trim() === '' || looksLikeAccountWord(counterparty))) counterparty = null

  const reference = allMatches(refPattern, body).map((m) => g(m, 1)).find((r) => /\d/.test(r)) ?? null
  const bm = balancePattern.exec(body)
  const balance = bm ? Number(g(bm, 1).replace(/,/g, '')) : null

  const timestamp = timestampIn(body, receivedAt)
  if (timestamp == null) uncertain.push('timestamp')
  const templateId = `${isWallet ? 'wallet' : 'bank'}_${channel}_${direction}`
  let confidence = 0.7
  if (counterparty != null || merchant != null) confidence += 0.1
  if (reference != null) confidence += 0.05
  if (balance != null && Number.isFinite(balance)) confidence += 0.05
  if (uncertain.includes('direction')) confidence -= 0.25
  if (money.currency !== 'PKR') {
    uncertain.push('currency')
    confidence -= 0.1
  }
  return {
    isTransaction: true,
    kind: 'transaction',
    amount: money.amount,
    currency: money.currency,
    direction,
    channel,
    counterparty,
    merchant,
    referenceId: reference,
    balanceAfter: balance != null && Number.isFinite(balance) ? balance : null,
    timestamp: timestamp != null ? new Date(timestamp).toISOString().slice(0, timestamp % 60_000 === 0 ? 16 : 19) : null,
    isRefund,
    confidence: Math.min(0.95, Math.max(0.1, confidence)),
    uncertainFields: uncertain,
    templateId,
  }
}

function timestampIn(body: string, receivedAt: LDT | null): LDT | null {
  const date = Dates.findAll(body)[0]?.value ?? null
  let time: [number, number] | null = null
  const m = timePattern.exec(body)
  if (m) {
    let h = Number(g(m, 1))
    const min = Number(g(m, 2))
    const ap = g(m, 3).toUpperCase()
    if (ap === 'PM' && h < 12) h += 12
    if (ap === 'AM' && h === 12) h = 0
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) time = [h, min]
  }
  if (date != null) {
    if (time) return atTime(date, time[0], time[1])
    if (receivedAt != null) return atTime(date) + (receivedAt - atTime(ldtDate(receivedAt)))
    return atTime(date, 12)
  }
  return receivedAt
}
