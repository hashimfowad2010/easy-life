// On-device `weekly_summary`: template sentences from aggregated, rounded numbers only (never raw data).
// Port of core/parse/WeeklySummaryTemplates.kt.
import type { WeeklySummaryResult } from '../ai/schemas'
import { Fmt } from '../../i18n/fmt'
import { addDays, todayLd } from '../time'
import { toNum } from './textTools'

export interface WeeklySummaryParams {
  units_used?: string
  units_limit?: string
  units_projected?: string
  next_bill_provider?: string
  next_bill_days?: string
  next_bill_amount?: string
  budget_category_en?: string
  budget_category_ur?: string
  budget_pct?: string
  spend_week?: string
  spend_prev_week?: string
  docs_read?: string
}

export function buildWeeklySummary(p: WeeklySummaryParams, today = todayLd()): WeeklySummaryResult {
  const en: string[] = []
  const ur: string[] = []
  const d = (k: keyof WeeklySummaryParams) => toNum(p[k])
  const L = (s: string) => Fmt.ltr(s, 'ur')

  const used = d('units_used')
  const limit = d('units_limit')
  const projected = d('units_projected')
  if (used != null && limit != null) {
    if (projected != null && projected > limit) {
      en.push(`Electricity: ${Fmt.smart(used)} of ${Fmt.smart(limit)} units used. At this pace you may reach ${Fmt.smart(projected)} — time to cut down.`)
      ur.push(`بجلی: ${L(Fmt.smart(used))} یونٹ استعمال ہو چکے (حد ${L(Fmt.smart(limit))})۔ اسی رفتار سے ${L(Fmt.smart(projected))} تک پہنچ سکتے ہیں — بچت شروع کریں۔`)
    } else {
      en.push(`Electricity: ${Fmt.smart(used)} of ${Fmt.smart(limit)} units used. You are on track to stay under the limit.`)
      ur.push(`بجلی: ${L(Fmt.smart(used))} یونٹ استعمال ہوئے (حد ${L(Fmt.smart(limit))})۔ آپ حد کے اندر رہنے کے راستے پر ہیں۔`)
    }
  }
  const billDays = d('next_bill_days')
  const provider = p.next_bill_provider
  if (billDays != null && provider != null) {
    const due = addDays(today, Math.trunc(billDays))
    const amount = d('next_bill_amount')
    const amountEn = amount != null ? ` (${Fmt.rupees(amount)})` : ''
    const amountUr = amount != null ? ` (${Fmt.rupees(amount, 'ur')})` : ''
    en.push(`${provider} bill${amountEn} is due ${Fmt.relativeDay(due, today, 'en')}.`)
    ur.push(`${provider} کا بل${amountUr} ${Fmt.relativeDay(due, today, 'ur')} جمع کروانا ہے۔`)
  }
  const pct = d('budget_pct')
  if (pct != null && p.budget_category_en != null && p.budget_category_ur != null && pct >= 70) {
    en.push(`${p.budget_category_en} budget is ${Math.trunc(pct)}% used.`)
    ur.push(`${p.budget_category_ur} کا بجٹ ${L(`${Math.trunc(pct)}%`)} استعمال ہو چکا ہے۔`)
  }
  const week = d('spend_week')
  const prev = d('spend_prev_week')
  if (week != null && prev != null && prev > 0) {
    const change = Math.trunc(((week - prev) / prev) * 100)
    if (change >= 10) {
      en.push(`You spent ${Fmt.rupees(week)} this week, ${change}% more than last week.`)
      ur.push(`اس ہفتے ${Fmt.rupees(week, 'ur')} خرچ ہوئے، پچھلے ہفتے سے ${L(`${change}%`)} زیادہ۔`)
    } else if (change <= -10) {
      en.push(`Well done: you spent ${-change}% less than last week.`)
      ur.push(`شاباش: پچھلے ہفتے سے ${L(`${-change}%`)} کم خرچ ہوا۔`)
    }
  }
  const docs = d('docs_read')
  if (docs != null && docs >= 1) {
    en.push(`Urdu Helper read ${Math.trunc(docs)} document(s) for you.`)
    ur.push(`اردو مددگار نے آپ کے لیے ${L(String(Math.trunc(docs)))} دستاویز پڑھی۔`)
  }
  if (!en.length) {
    en.push('All calm this week. Snap your meter every few days so Easy Life can warn you early.')
    ur.push('اس ہفتے سب ٹھیک رہا۔ ہر چند دن بعد میٹر کی تصویر لیں تاکہ آسان زندگی آپ کو پہلے خبردار کر سکے۔')
  }
  return { linesEn: en.slice(0, 4), linesUr: ur.slice(0, 4), confidence: 1 }
}
