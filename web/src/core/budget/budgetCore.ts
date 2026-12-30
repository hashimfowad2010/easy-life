// Pure Budget logic: bank catalog, pasted SMS, exclusions, pairing, categories, bill matching, CSV, insights.
// Ports of core/budget/BudgetCore.kt and BudgetInsights.kt.
import { DAY_MS, atTime, ldtDate, ymFirstDay, ymLastDay, type LDT, type LocalDate, type YearMonth } from '../time'
import { evaluateLimit, type LimitStatus } from '../limits/limitEngine'
import { isSecurityMessage, parseSms } from '../parse/smsParser'
import { Dates, escapeRe } from '../parse/textTools'

export interface Bank {
  id: string
  nameEn: string
  nameUr: string
  senderKeys: string[]
  isWallet: boolean
}

const B = (id: string, en: string, ur: string, keys: string[], isWallet = false): Bank => ({ id, nameEn: en, nameUr: ur, senderKeys: keys, isWallet })

export const BANKS: Bank[] = [
  B('HBL', 'HBL', 'ایچ بی ایل', ['HBL']),
  B('UBL', 'UBL', 'یو بی ایل', ['UBL']),
  B('MCB', 'MCB', 'ایم سی بی', ['MCB']),
  B('MEEZAN', 'Meezan Bank', 'میزان بینک', ['MEEZAN']),
  B('ALLIED', 'Allied Bank', 'الائیڈ بینک', ['ABL', 'ALLIED']),
  B('ALFALAH', 'Bank Alfalah', 'بینک الفلاح', ['ALFALAH', 'BAFL']),
  B('BOP', 'Bank of Punjab', 'بینک آف پنجاب', ['BOP', 'BANKOFPUNJAB', 'PUNJAB']),
  B('FAYSAL', 'Faysal Bank', 'فیصل بینک', ['FAYSAL', 'FBL']),
  B('ASKARI', 'Askari Bank', 'عسکری بینک', ['ASKARI', 'AKBL']),
  B('SCB', 'Standard Chartered', 'اسٹینڈرڈ چارٹرڈ', ['SCB', 'STANCHART', 'STANDARDCHARTERED']),
  B('JS', 'JS Bank', 'جے ایس بینک', ['JSBANK', 'JSBL']),
  B('JAZZCASH', 'JazzCash', 'جاز کیش', ['JAZZCASH'], true),
  B('EASYPAISA', 'Easypaisa', 'ایزی پیسہ', ['EASYPAISA'], true),
  B('NAYAPAY', 'NayaPay', 'نیا پے', ['NAYAPAY'], true),
  B('SADAPAY', 'SadaPay', 'صدا پے', ['SADAPAY'], true),
  B('OTHER', 'Other', 'دیگر', []),
]

export const bankById = (id: string) => BANKS.find((b) => b.id === id) ?? BANKS[BANKS.length - 1]

export function bankForSender(sender: string): Bank | null {
  const s = sender.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '')
  return BANKS.find((b) => b.senderKeys.some((k) => s.includes(k))) ?? null
}

export function bankInText(text: string): Bank | null {
  const upper = text.toUpperCase()
  const squashed = upper.replace(/[^\p{L}\p{N}]/gu, '')
  return (
    BANKS.find((b) =>
      b.senderKeys.some((key) => {
        if (key === 'PUNJAB') return false
        if (key.length >= 6) return squashed.includes(key)
        return new RegExp(`\\b${escapeRe(key)}\\b`).test(upper)
      }),
    ) ?? null
  )
}

export const PastedSms = {
  split(text: string): string[] {
    return text.split(/\r?\n\s*\r?\n/).map((s) => s.trim()).filter((s) => s.length >= 15).slice(0, 100)
  },
  senderFor(body: string): string {
    return bankInText(body)?.senderKeys[0] ?? 'PASTED'
  },
  isBankAlert(text: string): boolean {
    return bankInText(text) != null && !isSecurityMessage(text) && parseSms(PastedSms.senderFor(text), text).result?.isTransaction === true
  },
}

/** A finished transaction as the pure logic sees it. `at` is naive local time. */
export interface Tx {
  id: number
  at: LDT
  amount: number
  debit: boolean
  counterparty: string | null
  merchant: string | null
  channel: string
  accountId: number | null
  category: string
  excluded: boolean
  isRefund?: boolean
  referenceId?: string | null
}

export type RuleField = 'COUNTERPARTY' | 'MERCHANT' | 'CHANNEL' | 'ACCOUNT'

export interface ExclusionRule {
  id: number
  field: RuleField
  value: string
  paused: boolean
}

export const Exclusions = {
  matches(rule: ExclusionRule, tx: Tx): boolean {
    if (rule.paused) return false
    const v = rule.value.trim().toLowerCase()
    switch (rule.field) {
      case 'COUNTERPARTY': return tx.counterparty?.trim().toLowerCase() === v
      case 'MERCHANT': return tx.merchant?.trim().toLowerCase() === v
      case 'CHANNEL': return tx.channel.toLowerCase() === v
      case 'ACCOUNT': return tx.accountId != null && String(tx.accountId) === v
    }
  },
  ruleFor(rules: ExclusionRule[], tx: Tx): ExclusionRule | null {
    return rules.find((r) => Exclusions.matches(r, tx)) ?? null
  },
  spent: (txs: Tx[]) => txs.filter((t) => t.debit && !t.excluded).reduce((s, t) => s + t.amount, 0),
  received: (txs: Tx[]) => txs.filter((t) => !t.debit && !t.excluded).reduce((s, t) => s + t.amount, 0),
}

export interface PairSuggestion {
  debitId: number
  creditId: number
  kind: 'SELF_TRANSFER' | 'REFUND'
}

export const Pairing = {
  selfTransfers(txs: Tx[], windowMinutes = 10): PairSuggestion[] {
    const out: PairSuggestion[] = []
    const used = new Set<number>()
    const debits = txs.filter((t) => t.debit && !t.excluded).sort((a, b) => a.at - b.at)
    const credits = txs.filter((t) => !t.debit && !t.excluded && !t.isRefund)
    for (const d of debits) {
      if (used.has(d.id)) continue
      const cands = credits
        .filter((c) => !used.has(c.id) && Math.abs(c.amount - d.amount) < 0.01 && c.accountId !== d.accountId)
        .filter((c) => Math.abs(Math.trunc((c.at - d.at) / 60_000)) <= windowMinutes)
      if (!cands.length) continue
      const c = cands.reduce((a, b) => (Math.abs(b.at - d.at) < Math.abs(a.at - d.at) ? b : a))
      out.push({ debitId: d.id, creditId: c.id, kind: 'SELF_TRANSFER' })
      used.add(d.id)
      used.add(c.id)
    }
    return out
  },
  refunds(txs: Tx[], windowDays = 60): PairSuggestion[] {
    const out: PairSuggestion[] = []
    const used = new Set<number>()
    for (const r of txs.filter((t) => !t.debit && t.isRefund && !t.excluded)) {
      const cands = txs
        .filter((o) => o.debit && !o.excluded && !used.has(o.id) && Math.abs(o.amount - r.amount) < 0.01 && o.at <= r.at)
        .filter((o) => Math.trunc((r.at - o.at) / DAY_MS) <= windowDays)
        .filter((o) => r.merchant == null || o.merchant == null || o.merchant.toLowerCase() === r.merchant.toLowerCase() || (o.counterparty != null && r.counterparty != null && o.counterparty.toLowerCase() === r.counterparty.toLowerCase()))
      if (!cands.length) continue
      const original = cands.reduce((a, b) => (b.at > a.at ? b : a))
      out.push({ debitId: original.id, creditId: r.id, kind: 'REFUND' })
      used.add(original.id)
    }
    return out
  },
}

const keywordRules: [RegExp, string][] = [
  [/FOODPANDA|KFC|MCDONALD|PIZZA|CAFE|RESTAURANT|BURGER|BAKERY|DHABA|CHEEZIOUS/, 'food'],
  [/LESCO|IESCO|FESCO|GEPCO|MEPCO|PESCO|HESCO|SEPCO|QESCO|K-?ELECTRIC|SNGPL|SSGC|WASA/, 'bills'],
  [/PTCL|NAYATEL|STORM|JAZZ\s?(PACKAGE|LOAD)|ZONG|TELENOR|UFONE|MOBILINK|INTERNET|BROADBAND/, 'mobile'],
  [/PSO|SHELL|TOTAL\s?PARCO|ATTOCK|HASCOL|FUEL|PETROL|CAREEM|UBER|INDRIVE|BYKEA|YANGO|METRO\s?BUS/, 'transport'],
  [/SCHOOL|COLLEGE|UNIVERSITY|ACADEMY|BEACONHOUSE|TUITION|\bBOOKS?\b|\bBOOK\s?(SHOP|STORE)/, 'education'],
  // Before health: the hospital's charity is a donation, not a medical bill.
  [/EDHI|SHAUKAT\s?KHANUM|ZAKAT|SADQA|CHARITY|AKHUWAT|MOSQUE|MASJID/, 'charity'],
  [/PHARMA|PHARMACY|HOSPITAL|CLINIC|MEDICAL|\bLABS?\b|CHUGHTAI|SHAUKAT/, 'health'],
  [/AL-?FATAH|NAHEED|IMTIAZ|METRO|CARREFOUR|HYPERSTAR|GROCER|(?<!S)MART\b|SUPERSTORE|KARYANA|DALDA/, 'groceries'],
  [/DARAZ|KHAADI|SAPPHIRE|OUTFITTERS|BATA|SERVIS|GUL\s?AHMED|J\.\s?JUNAID/, 'shopping'],
  [/\bRENT\b|LANDLORD/, 'rent'],
  [/SALARY|PAYROLL/, 'income'],
]

export interface CategoryRule {
  field: 'MERCHANT' | 'COUNTERPARTY'
  pattern: string
  category: string
}

export function categorize(tx: Tx, userRules: CategoryRule[]): string {
  const r = userRules.find((u) => {
    const target = u.field === 'MERCHANT' ? tx.merchant : tx.counterparty
    return target != null && target.trim().toLowerCase() === u.pattern.trim().toLowerCase()
  })
  if (r) return r.category
  if (tx.channel === 'atm') return 'cash'
  const text = [tx.merchant, tx.counterparty].filter(Boolean).join(' ').toUpperCase()
  const k = keywordRules.find(([re]) => re.test(text))
  if (k) return k[1]
  if (!tx.debit) return 'income'
  if (tx.channel === 'ibft' || tx.channel === 'raast' || tx.channel === 'wallet') return 'transfers'
  if (tx.channel === 'bill') return 'bills'
  return 'other'
}

export interface OpenBill {
  id: number
  provider: string | null
  billType: string
  issueDate: LocalDate | null
  amountWithin: number | null
  amountAfter: number | null
}

const billerWords: Record<string, string[]> = {
  electricity: ['LESCO', 'IESCO', 'FESCO', 'GEPCO', 'MEPCO', 'PESCO', 'HESCO', 'SEPCO', 'QESCO', 'K-ELECTRIC', 'ELECTRIC'],
  gas: ['SNGPL', 'SSGC', 'SUI', 'GAS'],
  water: ['WASA', 'WATER'],
  internet: ['PTCL', 'NAYATEL', 'STORM', 'INTERNET'],
  mobile_postpaid: ['JAZZ', 'ZONG', 'TELENOR', 'UFONE'],
  school_fee: ['SCHOOL', 'FEE', 'TUITION', 'ACADEMY', 'COLLEGE'],
}

export function matchBill(tx: Tx, bills: OpenBill[], today: LocalDate): number | null {
  if (!tx.debit || tx.excluded) return null
  const text = [tx.merchant, tx.counterparty].filter(Boolean).join(' ').toUpperCase()
  const txDate = ldtDate(tx.at)
  const b = bills.find((bill) => {
    const amountOk = [bill.amountWithin, bill.amountAfter].some((a) => a != null && a > 0 && Math.abs(tx.amount - a) <= a * 0.01)
    const dateOk = bill.issueDate == null || !(txDate < bill.issueDate)
    const words = [...(billerWords[bill.billType] ?? []), ...(bill.provider ? [bill.provider.toUpperCase()] : [])]
    const billerOk = tx.channel === 'bill' || words.some((w) => text.includes(w))
    return amountOk && dateOk && billerOk && !(txDate > today)
  })
  return b?.id ?? null
}

export function dedupeKey(amount: number, debit: boolean, at: LDT, reference: string | null | undefined): string {
  if (reference && reference.trim() !== '') return `ref:${reference.toUpperCase()}:${amount.toFixed(2)}`
  return `t:${debit ? 'D' : 'C'}:${amount.toFixed(2)}:${Math.floor(at / 1000 / 300)}`
}

/** Both name a shop or person and the names have nothing in common ("KFC" and "AL-FATAH"; not "DARAZ PK" and "Daraz.pk"). */
function differentParty(a: Tx, b: Tx): boolean {
  const name = (t: Tx) => (t.merchant ?? t.counterparty ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const [x, y] = [name(a), name(b)]
  return x !== '' && y !== '' && !x.includes(y) && !y.includes(x) && x.slice(0, 4) !== y.slice(0, 4)
}

export function isDuplicate(a: Tx, b: Tx): boolean {
  if (Math.abs(a.amount - b.amount) >= 0.01 || a.debit !== b.debit) return false
  if (a.referenceId && b.referenceId) return a.referenceId.toLowerCase() === b.referenceId.toLowerCase()
  // Two different shops that charged the same amount are two payments, even when pasted together without a time.
  if (differentParty(a, b)) return false
  return Math.abs(a.at - b.at) <= 300_000
}

export interface CsvRow {
  date: LocalDate
  description: string
  amount: number
  debit: boolean
}

function splitCsv(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    else if (ch === ',' && !quoted) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out
}

export function parseCsvStatement(csv: string): CsvRow[] {
  const ls = csv.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (!ls.length) return []
  const headerIdx = ls.findIndex((l) => {
    const u = l.toUpperCase()
    return u.includes('DATE') && (u.includes('DEBIT') || u.includes('AMOUNT') || u.includes('WITHDRAW'))
  })
  if (headerIdx < 0) return []
  const header = splitCsv(ls[headerIdx]).map((h) => h.toUpperCase().trim())
  const col = (...names: string[]) => header.findIndex((h) => names.some((n) => h.includes(n)))
  const dateCol = col('DATE')
  const descCol = col('DESCRIPTION', 'NARRATION', 'DETAIL', 'PARTICULAR', 'REMARK')
  const debitCol = col('DEBIT', 'WITHDRAW')
  const creditCol = col('CREDIT', 'DEPOSIT')
  const amountCol = col('AMOUNT')
  // One amount column plus a "DR/CR" or "Type" column that says which way the money went.
  const typeCol = header.findIndex((h) => /^(?:DR\s*\/\s*CR|CR\s*\/\s*DR|D\/C|C\/D|(?:TRANSACTION\s+)?TYPE)$/.test(h))
  const out: CsvRow[] = []
  for (const line of ls.slice(headerIdx + 1)) {
    const cells = splitCsv(line)
    const date = cells[dateCol] != null ? Dates.parse(cells[dateCol]) : null
    if (!date) continue
    const desc = (cells[descCol] ?? '').trim()
    const num = (i: number) => {
      const raw = cells[i]?.replace(/,/g, '').replace(/PKR/gi, '').trim()
      if (raw == null || raw === '') return null
      const n = Number(raw)
      return Number.isFinite(n) ? n : null
    }
    const debit = debitCol >= 0 ? num(debitCol) : null
    const credit = creditCol >= 0 ? num(creditCol) : null
    if (debit != null && debit > 0) out.push({ date, description: desc, amount: debit, debit: true })
    else if (credit != null && credit > 0) out.push({ date, description: desc, amount: credit, debit: false })
    else if (amountCol >= 0) {
      const a = num(amountCol)
      if (a != null && a !== 0) out.push({ date, description: desc, amount: Math.abs(a), debit: a < 0 || /^(?:DR?|DEBIT|WITHDRAWAL)\.?$/i.test((cells[typeCol] ?? '').trim()) })
    }
  }
  return out
}

// ------------------------------------------------------------------ insights

export interface MonthSummary {
  spent: number
  received: number
  byCategory: [string, number][]
  topMerchants: [string, number][]
  previousSpent: number
}

export const changeVsPrevious = (s: MonthSummary) => (s.previousSpent > 0 ? (s.spent - s.previousSpent) / s.previousSpent : null)

function sumBy(txs: Tx[], key: (t: Tx) => string): [string, number][] {
  const m = new Map<string, number>()
  for (const t of txs) m.set(key(t), (m.get(key(t)) ?? 0) + t.amount)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}

export function summarizeMonth(month: Tx[], previous: Tx[]): MonthSummary {
  const debits = month.filter((t) => !t.excluded && t.debit)
  return {
    spent: Exclusions.spent(month),
    received: Exclusions.received(month),
    byCategory: sumBy(debits, (t) => t.category),
    topMerchants: sumBy(debits, (t) => (t.merchant ?? t.counterparty ?? '—').trim().toUpperCase()).slice(0, 5),
    previousSpent: Exclusions.spent(previous),
  }
}

export function budgetStatus(limit: number, category: string, month: YearMonth, txs: Tx[], now: LDT): LimitStatus {
  return evaluateLimit({
    limit,
    periodStart: ymFirstDay(month),
    periodEnd: ymLastDay(month),
    mode: 'ADDITIVE_AMOUNT',
    observations: txs.filter((t) => t.debit && !t.excluded && t.category === category).map((t) => ({ at: t.at, value: t.amount, id: t.id })),
    now,
    halfLifeDays: 10,
    watchRatio: 0.8,
  })
}

export const monthStart = (ym: YearMonth) => atTime(ymFirstDay(ym))
