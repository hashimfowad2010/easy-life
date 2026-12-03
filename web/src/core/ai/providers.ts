// The providers: ON_DEVICE (rule-based parsers + browser translator + templates), MOCK (Demo mode only) and
// GEMINI_FREE (loaded only when Smart AI is used; see gemini.ts).
import { buildWeeklySummary } from '../parse/weeklySummary'
import { parseBill } from '../parse/billParser'
import { classifyText, explainDoc, parseMeter, parseReceipt } from '../parse/scanParsers'
import { parseShoppingList } from '../parse/shoppingList'
import { parseSms } from '../parse/smsParser'
import { docFromText, plainText, rowText, type OcrDocument } from '../parse/textTools'
import { translateOnDevice, translatorState } from '../translate'
import { toNum, toInt } from '../parse/textTools'
import { DEMO_BILL, DEMO_CIRCULAR_EXPLAINED, DEMO_CIRCULAR_URDU, DEMO_METER, DEMO_RECEIPT } from './demoResults'
import { failure, type AiInput, type AiProvider, type AiResult } from './router'
import type { TaskKey, TaskResults } from './tasks'

function ok<T>(value: T, source: AiResult<T>['source']): AiResult<T> {
  const v = value as { confidence?: number; uncertainFields?: string[] }
  return { value, confidence: v.confidence ?? 0.5, uncertainFields: v.uncertainFields ?? [], source, error: null, attempts: [] }
}

const doc = (input: AiInput): OcrDocument => input.ocr ?? docFromText(input.text ?? '')

export const onDeviceProvider: AiProvider = {
  id: 'ON_DEVICE',
  supports: () => true,
  async availability(task) {
    if (task !== 'translate') return null
    return null
  },
  async run<K extends TaskKey>(task: K, input: AiInput): Promise<AiResult<TaskResults[K]>> {
    const p = input.params ?? {}
    const hasInput = input.ocr != null || !!input.text?.trim()
    let value: unknown
    switch (task) {
      case 'classify_image': value = classifyText(plainText(doc(input))); break
      case 'meter_read':
        if (!hasInput) return failure('ON_DEVICE', 'no_result')
        value = parseMeter(doc(input), { previousReading: toNum(p.previousReading), daysSincePrevious: toNum(p.daysSincePrevious), meterDigits: toInt(p.meterDigits) })
        break
      case 'bill_extract':
        if (!hasInput) return failure('ON_DEVICE', 'no_result')
        value = parseBill(doc(input))
        break
      case 'receipt_extract':
        if (!hasInput) return failure('ON_DEVICE', 'no_result')
        value = parseReceipt(doc(input))
        break
      case 'sms_parse': {
        const r = parseSms(p.sender ?? '', input.text ?? '').result
        if (!r) return failure('ON_DEVICE', 'no_result')
        value = r
        break
      }
      case 'translate': {
        if ((p.mode ?? 'normal') !== 'normal') return failure('ON_DEVICE', 'not_supported')
        const from = p.from === 'ur' ? 'ur' : 'en'
        const to = p.to === 'en' ? 'en' : 'ur'
        if ((await translatorState(from, to)) === 'unsupported') return failure('ON_DEVICE', 'translator_unsupported')
        value = { text: await translateOnDevice(input.text ?? '', from, to), notes: [], confidence: 0.7 }
        break
      }
      case 'doc_explain': value = explainDoc(input.text ?? rowText(doc(input))); break
      case 'list_normalize': value = parseShoppingList(input.text ?? ''); break
      case 'weekly_summary': value = buildWeeklySummary(p); break
    }
    return ok(value as TaskResults[K], 'ON_DEVICE')
  },
}

/** Realistic canned results for Demo mode ONLY. Every result is labelled "Demo data" in the UI. */
export const mockProvider: AiProvider = {
  id: 'MOCK',
  supports: () => true,
  availability: async () => null,
  async run<K extends TaskKey>(task: K, input: AiInput): Promise<AiResult<TaskResults[K]>> {
    const p = input.params ?? {}
    let value: unknown
    switch (task) {
      case 'classify_image': value = { kind: p.hint ?? 'electricity_bill', alternatives: ['document', 'receipt'], confidence: 0.95 }; break
      case 'meter_read': value = { ...DEMO_METER, reading: toNum(p.demoReading) ?? DEMO_METER.reading }; break
      case 'bill_extract': value = DEMO_BILL; break
      case 'receipt_extract': value = DEMO_RECEIPT; break
      case 'sms_parse': value = { isTransaction: true, kind: 'transaction', amount: 1_250, currency: 'PKR', direction: 'debit', channel: 'card', merchant: 'SAMPLE MART', confidence: 0.9 }; break
      case 'translate':
        if (p.demo !== 'circular') return failure('MOCK', 'not_supported')
        value = { text: DEMO_CIRCULAR_URDU, confidence: 0.9 }
        break
      case 'doc_explain': value = DEMO_CIRCULAR_EXPLAINED; break
      case 'list_normalize': value = parseShoppingList(input.text ?? ''); break
      case 'weekly_summary': value = buildWeeklySummary(p); break
    }
    return ok(value as TaskResults[K], 'MOCK')
  },
}
