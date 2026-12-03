// Fresh-install state: default preferences and the spec 6.3 spending categories (same as DefaultCategories in the app).
import type { AppData, Category, Prefs } from './types'
import { MODULES } from './types'

export function defaultPrefs(): Prefs {
  return {
    language: null,
    onboardingDone: false,
    enabledModules: [...MODULES],
    city: 'Lahore',
    pilotCode: null,
    impactOptIn: false,
    impactOptInAt: null,
    anonId: '',
    smartAiEnabled: false,
    geminiConsentAt: null,
    communityPricesConsent: null,
    urduFont: 'NASTALIQ',
    themeMode: 'SYSTEM',
    palette: 'TEAL',
    textSize: 'NORMAL',
    quietStartHour: 22,
    quietEndHour: 8,
    notifyLimits: true,
    notifyBills: true,
    notifyBudget: true,
    notifyMeterPhoto: true,
    budgetLock: false,
    budgetLockCredential: null,
    demoMode: false,
    devToolsUnlocked: false,
    installedAt: null,
    feedbackDone: false,
    feedbackSnoozedAt: null,
    keepRawSms: true,
    selectedMeterId: null,
    activeShoppingListId: null,
    ttsGuideShown: false,
    geminiDay: null,
    geminiCount: 0,
    notified: [],
  }
}

const C = (key: string, nameEn: string, nameUr: string, icon: string, color: string, sortOrder: number): Category =>
  ({ key, nameEn, nameUr, icon, color, monthlyBudget: null, sortOrder, isCustom: false })

export const DEFAULT_CATEGORIES: Category[] = [
  C('groceries', 'Groceries', 'سودا سلف', 'basket', '#2E7D32', 0),
  C('food', 'Food & dining', 'کھانا پینا', 'food', '#EF6C00', 1),
  C('transport', 'Transport & fuel', 'سفر اور پیٹرول', 'fuel', '#1565C0', 2),
  C('bills', 'Bills & utilities', 'بل اور یوٹیلیٹی', 'receipt', '#6A1B9A', 3),
  C('mobile', 'Mobile & internet', 'موبائل اور انٹرنیٹ', 'phone', '#00838F', 4),
  C('education', 'Education', 'تعلیم', 'school', '#283593', 5),
  C('health', 'Health', 'صحت', 'health', '#C62828', 6),
  C('shopping', 'Shopping', 'خریداری', 'bag', '#AD1457', 7),
  C('family', 'Family & gifts', 'خاندان اور تحائف', 'gift', '#8D6E63', 8),
  C('charity', 'Charity / Zakat / Sadqa', 'خیرات / زکوٰۃ / صدقہ', 'heart', '#558B2F', 9),
  C('rent', 'Rent', 'کرایہ', 'home', '#5D4037', 10),
  C('transfers', 'Transfers', 'رقم کی منتقلی', 'swap', '#546E7A', 11),
  C('cash', 'Cash withdrawal', 'نقد رقم نکلوانا', 'cash', '#757575', 12),
  C('income', 'Income', 'آمدنی', 'savings', '#2E7D32', 13),
  C('other', 'Other', 'دیگر', 'other', '#9E9E9E', 14),
]

export function emptyData(): AppData {
  return {
    v: 1,
    nextId: 1,
    prefs: defaultPrefs(),
    meters: [],
    readings: [],
    usage: [],
    customLimits: [],
    customEntries: [],
    appliances: [],
    bills: [],
    accounts: [],
    transactions: [],
    rawMessages: [],
    exclusionRules: [],
    categoryRules: [],
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    lists: [],
    items: [],
    stores: [],
    prices: [],
    documents: [],
    reminders: [],
    reviews: [],
    impact: [],
    feedback: [],
    errors: [],
  }
}

/** Fills in anything a newer version added, so data saved by an older version keeps working. */
export function migrate(raw: Partial<AppData>): AppData {
  const base = emptyData()
  const out = { ...base, ...raw, prefs: { ...base.prefs, ...(raw.prefs ?? {}) } } as AppData
  const have = new Set(out.categories.map((c) => c.key))
  for (const c of DEFAULT_CATEGORIES) if (!have.has(c.key)) out.categories.push({ ...c })
  return out
}
