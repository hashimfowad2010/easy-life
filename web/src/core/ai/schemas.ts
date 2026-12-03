// One type per AI task (mirrors core/ai/schema/Schemas.kt and ai-prompts/schemas). Every provider returns these.

export const CLASSIFY_KINDS = [
  'electricity_bill', 'gas_bill', 'water_bill', 'internet_bill', 'mobile_bill', 'school_fee', 'other_bill',
  'meter', 'receipt', 'price_tag', 'document', 'unknown',
] as const

export interface ClassifyResult {
  kind: string
  alternatives: string[]
  confidence: number
  uncertainFields?: string[]
}

export interface MeterReadResult {
  reading: number | null
  digitsSeen: string
  unit: string
  confidence: number
  issues: string[]
  uncertainFields: string[]
  candidates: number[]
}

export interface BillHistoryRow {
  month: string
  units: number | null
  amount: number | null
}

export interface BillExtractResult {
  billType: string
  provider: string | null
  referenceNo: string | null
  billingMonth: string | null
  issueDate: string | null
  dueDate: string | null
  readingDate: string | null
  amountWithinDue: number | null
  amountAfterDue: number | null
  unitsConsumed: number | null
  previousReading: number | null
  presentReading: number | null
  consumerStatusPrinted: string
  history: BillHistoryRow[]
  confidence: number
  uncertainFields: string[]
}

export interface ReceiptItem {
  name: string
  qty: number
  packSize: number | null
  unit: string | null
  lineTotal: number | null
  unitPrice: number | null
}

export interface ReceiptExtractResult {
  storeName: string | null
  storeArea: string | null
  date: string | null
  items: ReceiptItem[]
  total: number | null
  confidence: number
  uncertainFields: string[]
}

export interface SmsParseResult {
  isTransaction: boolean
  kind: string | null
  amount?: number | null
  currency?: string | null
  direction?: string | null
  channel?: string | null
  counterparty?: string | null
  merchant?: string | null
  referenceId?: string | null
  balanceAfter?: number | null
  timestamp?: string | null
  isRefund?: boolean | null
  confidence: number
  uncertainFields?: string[]
  templateId?: string | null
}

export interface TranslateResult {
  text: string
  notes?: string[]
  confidence: number
}

export interface DocAction {
  textUr: string
  dueDate: string | null
  amount: number | null
  textEn: string | null
}

export interface KeyDetail {
  labelUr: string
  value: string
  labelEn: string | null
  kind: string | null
}

export interface DocExplainResult {
  docType: string
  summaryUr: string[]
  actions: DocAction[]
  keyDetails: KeyDetail[]
  summaryEn: string[]
  confidence: number
}

export interface ListItemResult {
  nameEn: string
  nameUr: string
  itemKey: string
  qty: number
  unit: string | null
  brandPref: string | null
  category: string
  rawText: string | null
  recognized: boolean
}

export interface ListNormalizeResult {
  items: ListItemResult[]
  confidence: number
}

export interface WeeklySummaryResult {
  linesEn: string[]
  linesUr: string[]
  confidence: number
}
