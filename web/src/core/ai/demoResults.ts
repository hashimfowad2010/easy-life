// Canned results for Demo mode ONLY (MockProvider.kt in the app). Every one is labelled "Demo data" in the UI.
// All names, numbers and references are fictional.
import type { BillExtractResult, DocExplainResult, MeterReadResult, ReceiptExtractResult } from './schemas'

/** The demo family's LESCO bill: crossed 200 units in July 2026, so it is non-protected now. */
export const DEMO_BILL: BillExtractResult = {
  billType: 'electricity',
  provider: 'LESCO',
  referenceNo: '99 11234 0001234 U',
  billingMonth: '2026-10',
  issueDate: '2026-10-11',
  dueDate: '2026-10-23',
  readingDate: '2026-10-09',
  amountWithinDue: 6_407,
  amountAfterDue: 6_945,
  unitsConsumed: 186,
  previousReading: 10_425,
  presentReading: 10_611,
  consumerStatusPrinted: 'non_protected',
  history: [
    ['2025-10', 152, 2_185], ['2025-11', 118, 1_642], ['2025-12', 97, 1_288], ['2026-01', 104, 1_402],
    ['2026-02', 99, 1_320], ['2026-03', 121, 1_689], ['2026-04', 148, 2_120], ['2026-05', 176, 2_598],
    ['2026-06', 195, 2_941], ['2026-07', 201, 7_320], ['2026-08', 188, 6_890], ['2026-09', 183, 6_705],
  ].map(([month, units, amount]) => ({ month: month as string, units: units as number, amount: amount as number })),
  confidence: 0.96,
  uncertainFields: [],
}

export const DEMO_METER: MeterReadResult = {
  reading: 10_697, digitsSeen: '10697', unit: 'kWh', confidence: 0.93, issues: [], uncertainFields: [], candidates: [],
}

export const DEMO_RECEIPT: ReceiptExtractResult = {
  storeName: 'SAMPLE MART',
  storeArea: 'Model Town',
  date: '2026-10-20',
  items: [
    { name: 'Basmati Rice 5kg', qty: 1, packSize: 5, unit: 'kg', lineTotal: 1_850, unitPrice: 1_850 },
    { name: 'Sugar 1kg', qty: 2, packSize: 1, unit: 'kg', lineTotal: 330, unitPrice: 165 },
    { name: 'Dalda Cooking Oil 5 Litre', qty: 1, packSize: 5, unit: 'l', lineTotal: 2_950, unitPrice: 2_950 },
    { name: 'Eggs 1 Dozen', qty: 1, packSize: 1, unit: 'dozen', lineTotal: 390, unitPrice: 390 },
    { name: 'Milk 1L', qty: 2, packSize: 1, unit: 'l', lineTotal: 440, unitPrice: 220 },
  ],
  total: 5_960,
  confidence: 0.92,
  uncertainFields: [],
}

export const DEMO_CIRCULAR_URDU = [
  'سیمپل گرامر اسکول (فرضی)',
  'سرکلر نمبر 14/2026',
  'تاریخ: 20 اکتوبر 2026',
  'موضوع: سالانہ کھیلوں کا دن اور فیس کی یاد دہانی',
  'محترم والدین،',
  'سالانہ کھیلوں کا دن 5 نومبر 2026 کو صبح 9 بجے سے دوپہر 1 بجے تک اسکول گراؤنڈ میں ہوگا۔',
  'طلبہ ہاؤس ٹی شرٹ اور سفید جوگرز پہنیں۔ کھیلوں کی فیس Rs 1,500 نومبر کی فیس کے ساتھ جمع ہوگی۔',
  'دستخط شدہ اجازت نامہ جمع کروانے کی آخری تاریخ 28 اکتوبر 2026 ہے۔',
  'جن والدین نے اکتوبر کی فیس ادا نہیں کی وہ Rs 500 جرمانے سے بچنے کے لیے 31 اکتوبر 2026 سے پہلے ادا کریں۔',
].join('\n')

export const DEMO_CIRCULAR_EXPLAINED: DocExplainResult = {
  docType: 'school_circular',
  summaryUr: [
    'اسکول کا کھیلوں کا دن 5 نومبر کو ہے۔',
    'بچہ ہاؤس ٹی شرٹ اور سفید جوگرز پہن کر جائے۔',
    'کھیلوں کی فیس Rs 1,500 نومبر کی فیس کے ساتھ دینی ہے۔',
    'اجازت نامہ 28 اکتوبر تک دستخط کر کے واپس بھیجیں۔',
    'اکتوبر کی فیس 31 اکتوبر سے پہلے دیں، ورنہ Rs 500 جرمانہ۔',
  ],
  actions: [
    { textUr: 'اجازت نامے پر دستخط کر کے جمع کروائیں', dueDate: '2026-10-28', amount: null, textEn: 'Sign and return the consent form' },
    { textUr: 'اکتوبر کی فیس ادا کریں', dueDate: '2026-10-31', amount: null, textEn: 'Pay the October fee' },
    { textUr: 'کھیلوں کی فیس نومبر کی فیس کے ساتھ دیں', dueDate: null, amount: 1_500, textEn: 'Add the sports fee to the November fee' },
  ],
  keyDetails: [
    { labelUr: 'کھیلوں کا دن', value: '2026-11-05', labelEn: 'Sports Day', kind: 'event' },
    { labelUr: 'آخری تاریخ (اجازت نامہ)', value: '2026-10-28', labelEn: 'Consent form deadline', kind: 'deadline' },
    { labelUr: 'آخری تاریخ (فیس)', value: '2026-10-31', labelEn: 'Fee deadline', kind: 'deadline' },
    { labelUr: 'کھیلوں کی فیس', value: '1500.0', labelEn: 'Sports fee', kind: 'amount' },
    { labelUr: 'جرمانہ', value: '500.0', labelEn: 'Late fee', kind: 'amount' },
  ],
  summaryEn: [
    'Sports Day is on 5 November.',
    'Your child should wear the house T-shirt and white joggers.',
    'Sports fee Rs 1,500 comes with the November fee.',
    'Return the signed consent form by 28 October.',
    'Pay the October fee before 31 October to avoid a Rs 500 fine.',
  ],
  confidence: 0.9,
}
