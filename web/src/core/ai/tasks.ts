// The AI tasks (same keys as AiTypes.kt and /ai-prompts). `sensitive` tasks carry financial data and are NEVER sent
// to a free-tier provider (spec rule 5).
import type {
  ClassifyResult, DocExplainResult, ListNormalizeResult, MeterReadResult, ReceiptExtractResult, SmsParseResult,
  TranslateResult, WeeklySummaryResult, BillExtractResult,
} from './schemas'

export interface TaskResults {
  classify_image: ClassifyResult
  meter_read: MeterReadResult
  bill_extract: BillExtractResult
  receipt_extract: ReceiptExtractResult
  sms_parse: SmsParseResult
  translate: TranslateResult
  doc_explain: DocExplainResult
  list_normalize: ListNormalizeResult
  weekly_summary: WeeklySummaryResult
}

export type TaskKey = keyof TaskResults

export const TASKS: Record<TaskKey, { usesImage: boolean; sensitive: boolean }> = {
  classify_image: { usesImage: true, sensitive: false },
  meter_read: { usesImage: true, sensitive: false },
  bill_extract: { usesImage: true, sensitive: false },
  receipt_extract: { usesImage: true, sensitive: false },
  sms_parse: { usesImage: false, sensitive: true },
  translate: { usesImage: false, sensitive: false },
  doc_explain: { usesImage: true, sensitive: false },
  list_normalize: { usesImage: false, sensitive: false },
  weekly_summary: { usesImage: false, sensitive: false },
}

export type ProviderId = 'ON_DEVICE' | 'GEMINI_FREE' | 'MOCK'
