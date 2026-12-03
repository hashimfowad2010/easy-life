// A scan in progress (port of ScanDraftStore + ScanKind). Kept only in memory: photos are never saved, and a
// draft disappears when the page is closed or the result is saved.
import billSample from '@app-assets/demo/sample_lesco_bill.txt?raw'
import circularSample from '@app-assets/demo/sample_circular.txt?raw'
import receiptSample from '@app-assets/demo/sample_receipt.txt?raw'
import { docFromText, plainText, type OcrDocument } from '../core/parse/textTools'
import type { ModuleId } from '../data/types'
import { SScan } from '../i18n/appStrings'
import type { Txt } from '../i18n/txt'

export const SAMPLES = {
  sample_lesco_bill: { text: billSample, label: SScan.sampleBill },
  sample_circular: { text: circularSample, label: SScan.sampleCircular },
  sample_receipt: { text: receiptSample, label: SScan.sampleReceipt },
} as const
export type SampleName = keyof typeof SAMPLES

export interface ScanDraft {
  id: string
  /** Downscaled photos, in memory only. */
  images: Blob[]
  /** Fictional sample name, or "shared" for text shared from another app. */
  sampleName: string | null
  text: string | null
  ocr: OcrDocument | null
  kind: string | null
  kindSource: string | null
}

const drafts = new Map<string, ScanDraft>()
const newId = () => crypto.randomUUID().slice(0, 12)

export function createFromImages(images: Blob[]): ScanDraft {
  const d: ScanDraft = { id: newId(), images, sampleName: null, text: null, ocr: null, kind: null, kindSource: null }
  drafts.set(d.id, d)
  return d
}

export function createFromText(text: string, sampleName: string | null): ScanDraft {
  const d: ScanDraft = { id: newId(), images: [], sampleName, text, ocr: docFromText(text), kind: null, kindSource: null }
  drafts.set(d.id, d)
  return d
}

export const createSample = (name: SampleName) => createFromText(SAMPLES[name].text, name)

export const getDraft = (id: string | null | undefined) => (id ? drafts.get(id) ?? null : null)
export const saveDraft = (d: ScanDraft) => { drafts.set(d.id, d) }
export const deleteDraft = (id: string | null | undefined) => { if (id) drafts.delete(id) }
export const isSample = (d: ScanDraft) => d.sampleName != null && d.sampleName !== 'shared'
export const draftText = (d: ScanDraft) => (d.ocr ? plainText(d.ocr) : d.text ?? '')

// ------------------------------------------------------------------ kinds

export interface ScanKind {
  key: string
  label: Txt
  module: ModuleId
  billType: string | null
}

const K = (key: string, label: Txt, module: ModuleId, billType: string | null = null): ScanKind => ({ key, label, module, billType })

export const SCAN_KINDS: ScanKind[] = [
  K('electricity_bill', SScan.kindElectricity, 'BILLS', 'electricity'),
  K('gas_bill', SScan.kindGas, 'BILLS', 'gas'),
  K('water_bill', SScan.kindWater, 'BILLS', 'water'),
  K('internet_bill', SScan.kindInternet, 'BILLS', 'internet'),
  K('mobile_bill', SScan.kindMobile, 'BILLS', 'mobile_postpaid'),
  K('school_fee', SScan.kindSchool, 'BILLS', 'school_fee'),
  K('other_bill', SScan.kindOtherBill, 'BILLS', 'other'),
  K('meter', SScan.kindMeter, 'LIMITS'),
  K('receipt', SScan.kindReceipt, 'BUDGET'),
  K('price_tag', SScan.kindPriceTag, 'SHOPPING'),
  K('document', SScan.kindDocument, 'URDU'),
  K('unknown', SScan.kindUnknown, 'URDU'),
]

export const scanKind = (key: string | null | undefined): ScanKind => SCAN_KINDS.find((k) => k.key === key) ?? SCAN_KINDS[SCAN_KINDS.length - 1]

/** Choices offered on the confirm screen (one tap to correct the guess). */
export const KIND_CHOICES = ['electricity_bill', 'gas_bill', 'school_fee', 'internet_bill', 'other_bill', 'meter', 'receipt', 'price_tag', 'document'].map(scanKind)

/** The scan kind for a stored bill type (for "Type it instead" and bill confirm). */
export const kindForBillType = (t: string) => SCAN_KINDS.find((k) => k.billType === t) ?? scanKind('other_bill')
