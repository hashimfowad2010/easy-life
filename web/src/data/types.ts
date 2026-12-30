// Everything the website keeps, mirroring the app's Room entities (core/data/db/Entities.kt).
// Stored only in this browser, encrypted (see store.ts). `isDemo` rows belong to Demo mode and go when it is turned off.
// Times are naive local milliseconds (LDT), dates are "YYYY-MM-DD", months "YYYY-MM".
import type { Lang } from '../i18n/txt'
import type { LDT, LocalDate, YearMonth } from '../core/time'

export type Provenance = 'ON_DEVICE' | 'GEMINI_FREE' | 'CLAUDE' | 'DEMO' | 'MANUAL' | 'IMPORTED' | 'COMMUNITY'
export type ModuleId = 'LIMITS' | 'BILLS' | 'BUDGET' | 'URDU' | 'SHOPPING'
export const MODULES: ModuleId[] = ['LIMITS', 'BILLS', 'BUDGET', 'URDU', 'SHOPPING']

export type UrduFont = 'NASTALIQ' | 'NASKH'
export type ThemeMode = 'SYSTEM' | 'LIGHT' | 'DARK'
export type Palette = 'TEAL' | 'BLUE' | 'GREEN' | 'PURPLE' | 'ORANGE' | 'ROSE'
export type TextSize = 'NORMAL' | 'LARGE' | 'LARGER'

export interface Prefs {
  language: Lang | null
  onboardingDone: boolean
  enabledModules: ModuleId[]
  city: string
  pilotCode: string | null
  impactOptIn: boolean
  impactOptInAt: LDT | null
  anonId: string
  smartAiEnabled: boolean
  geminiConsentAt: LDT | null
  /** null = never asked. */
  communityPricesConsent: boolean | null
  urduFont: UrduFont
  themeMode: ThemeMode
  palette: Palette
  textSize: TextSize
  quietStartHour: number
  quietEndHour: number
  notifyLimits: boolean
  notifyBills: boolean
  notifyBudget: boolean
  notifyMeterPhoto: boolean
  /** Ask for the phone's screen lock (fingerprint/face/PIN, via the browser) before showing Budget. */
  budgetLock: boolean
  budgetLockCredential: string | null
  /** The account revision this browser last had, and a hash of the data at that moment. */
  accountRev?: number
  accountHash?: string
  demoMode: boolean
  devToolsUnlocked: boolean
  installedAt: LDT | null
  feedbackDone: boolean
  feedbackSnoozedAt: LDT | null
  keepRawSms: boolean
  selectedMeterId: number | null
  activeShoppingListId: number | null
  ttsGuideShown: boolean
  geminiDay: LocalDate | null
  geminiCount: number
  /** De-duplication keys of alerts already shown. */
  notified: string[]
}

export interface Meter {
  id: number
  name: string
  provider: string
  referenceNo: string | null
  limitUnits: number
  safetyBuffer: number
  cycleStartDate: LocalDate | null
  cycleStartReading: number | null
  expectedReadingDate: LocalDate | null
  /** AUTO, LIFELINE, PROTECTED or NON_PROTECTED */
  categoryOverride: string
  billingModeOverride: string | null
  calibrationMultiplier: number | null
  meterDigits: number
  photoReminderDays: number
  isDemo: boolean
  createdAt: LDT
}

export interface MeterReadingRow {
  id: number
  meterId: number
  takenAt: LDT
  reading: number
  source: Provenance
  confidence: number | null
  note: string | null
  isDemo: boolean
}

export interface UsageMonth {
  meterId: number
  month: YearMonth
  units: number
  amount: number | null
  source: Provenance
  isDemo: boolean
}

export interface CustomLimit {
  id: number
  name: string
  unit: string
  limitValue: number
  buffer: number
  mode: 'CUMULATIVE_READING' | 'ADDITIVE_AMOUNT'
  periodStart: LocalDate
  periodDays: number
  baseline: number | null
  isDemo: boolean
  createdAt: LDT
}

export interface CustomLimitEntry {
  id: number
  limitId: number
  at: LDT
  value: number
  note: string | null
}

export interface ApplianceRow {
  id: number
  type: string
  label: string
  watts: number
  quantity: number
  hoursPerDay: number
  isDemo: boolean
}

export type BillStatus = 'UNPAID' | 'PAID'

export interface Bill {
  id: number
  /** electricity, gas, water, internet, mobile_postpaid, school_fee, rent, other */
  billType: string
  provider: string | null
  referenceNo: string | null
  billingMonth: YearMonth | null
  issueDate: LocalDate | null
  dueDate: LocalDate | null
  readingDate: LocalDate | null
  amountWithinDue: number | null
  amountAfterDue: number | null
  unitsConsumed: number | null
  previousReading: number | null
  presentReading: number | null
  consumerStatusPrinted: string | null
  status: BillStatus
  paidAt: LDT | null
  paidVia: 'MANUAL' | 'SMS' | null
  paidTransactionId: number | null
  source: Provenance
  confidence: number
  uncertainFields: string[]
  /** Masked OCR text kept for "Show in Urdu". */
  ocrText: string | null
  meterId: number | null
  notes: string | null
  isDemo: boolean
  createdAt: LDT
}

export interface Account {
  id: number
  bankId: string
  nickname: string
  /** Optional last 4 digits only. Never a full account number. */
  last4: string | null
  isDemo: boolean
  createdAt: LDT
}

export interface Transaction {
  id: number
  timestamp: LDT
  amount: number
  direction: 'DEBIT' | 'CREDIT'
  counterparty: string | null
  merchant: string | null
  /** CARD, IBFT, RAAST, ATM, WALLET, BILL, CHEQUE, CASH, OTHER */
  channel: string
  accountLabel: string | null
  accountId: number | null
  category: string
  /** SMS, PASTE, STATEMENT, RECEIPT, MANUAL, DEMO */
  origin: string
  source: Provenance
  excluded: boolean
  /** USER, RULE, SELF_TRANSFER, REFUND */
  excludeReason: string | null
  ruleId: number | null
  notes: string | null
  rawRef: number | null
  referenceId: string | null
  balanceAfter: number | null
  isRefund: boolean
  dedupeKey: string | null
  categoryConfirmed: boolean
  isDemo: boolean
  createdAt: LDT
}

export interface RawMessage {
  id: number
  sender: string
  body: string
  receivedAt: LDT
  channel: string
  /** PARSED, REVIEW, PROMO, DUPLICATE */
  status: string
  transactionId: number | null
  templateId: string | null
  isDemo: boolean
}

export interface ExclusionRuleRow {
  id: number
  field: 'COUNTERPARTY' | 'MERCHANT' | 'CHANNEL' | 'ACCOUNT'
  value: string
  paused: boolean
  isDemo: boolean
  createdAt: LDT
}

export interface CategoryRuleRow {
  id: number
  field: 'MERCHANT' | 'COUNTERPARTY'
  pattern: string
  category: string
  createdAt: LDT
}

export interface Category {
  key: string
  nameEn: string
  nameUr: string
  icon: string
  color: string
  monthlyBudget: number | null
  sortOrder: number
  isCustom: boolean
}

export interface ShoppingList {
  id: number
  name: string
  isDemo: boolean
  createdAt: LDT
  updatedAt: LDT
}

export interface ShoppingItem {
  id: number
  listId: number
  itemKey: string | null
  nameEn: string
  nameUr: string
  rawText: string | null
  qty: number
  unit: string | null
  brandPref: string | null
  category: string | null
  /** 1 = must have, 2 = can skip */
  priority: number
  checked: boolean
  manualPrice: number | null
  manualPriceSource: string | null
  manualPriceAt: LDT | null
  sortOrder: number
}

export interface Store {
  id: string
  name: string
  area: string | null
  city: string
  isLocalOnly: boolean
  isDemo: boolean
}

export interface PriceReport {
  id: string
  storeId: string
  itemKey: string
  itemName: string
  pricePkr: number
  packSize: number
  unit: string
  reportedAt: LDT
  isMine: boolean
  uploaded: boolean
  /** The user unticked "share" for this receipt: never uploaded. */
  keepLocal?: boolean
  isDemo: boolean
}

export interface SavedDocument {
  id: number
  title: string
  docType: string
  sourceText: string
  translatedText: string | null
  /** JSON of DocExplainResult. */
  insightsJson: string | null
  source: Provenance
  isDemo: boolean
  createdAt: LDT
}

export interface Reminder {
  id: number
  title: string
  date: LocalDate
  sourceDocId: number | null
  done: boolean
  isDemo: boolean
  createdAt: LDT
}

export interface ReviewItem {
  id: number
  /** SMS, TRANSACTION, BILL_PAYMENT_MATCH, SELF_TRANSFER, REFUND */
  kind: string
  refId: number | null
  refId2: number | null
  title: string
  payload: string | null
  reason: string
  resolved: boolean
  isDemo: boolean
  createdAt: LDT
}

export interface ImpactEvent {
  id: number
  event: string
  module: string
  value: number | null
  detail: string | null
  createdAt: LDT
  uploaded: boolean
}

/** The 3-question feedback, kept until it is sent (FeedbackRepository in the app). */
export interface PendingFeedback {
  usefulness: number
  /** Fixed keys only: electricity, bills, budget, documents, shopping, other */
  helped: string[]
  changedSomething: boolean
  comment: string
  lang: 'en' | 'ur'
}

export interface ErrorEntry {
  at: LDT
  where: string
  message: string
}

export interface AppData {
  v: 1
  /** Account data only the Android app uses, kept so it is not lost when this browser saves. */
  carry?: Record<string, unknown[]>
  nextId: number
  prefs: Prefs
  meters: Meter[]
  readings: MeterReadingRow[]
  usage: UsageMonth[]
  customLimits: CustomLimit[]
  customEntries: CustomLimitEntry[]
  appliances: ApplianceRow[]
  bills: Bill[]
  accounts: Account[]
  transactions: Transaction[]
  rawMessages: RawMessage[]
  exclusionRules: ExclusionRuleRow[]
  categoryRules: CategoryRuleRow[]
  categories: Category[]
  lists: ShoppingList[]
  items: ShoppingItem[]
  stores: Store[]
  prices: PriceReport[]
  documents: SavedDocument[]
  reminders: Reminder[]
  reviews: ReviewItem[]
  impact: ImpactEvent[]
  feedback: PendingFeedback[]
  errors: ErrorEntry[]
}
