// The "Impact report" built from the events kept in this browser (port of ImpactReport.kt). Pure; the screen,
// CSV and printable page all use the same numbers.
import { ImpactEvents } from '../data/repo'
import type { LDT } from './time'

export interface ImpactRow { module: string; event: string; count: number; total: number | null }
export interface SourceStats { source: string; results: number; failed: number; confirmations: number; corrected: number; correctedPercent: number }
export interface ImpactHighlights {
  warnings: number
  actionsAfterWarning: number
  cyclesUnderAfterWarning: number
  billsPaidOnTime: number
  lateFeesAvoidedRs: number
  documents: number
  comparisons: number
  shoppingSavingsRs: number
  transactionsExcluded: number
  feedbackCount: number
  averageRating: number | null
}
export interface ImpactSummary {
  from: LDT | null
  to: LDT
  pilotCode: string | null
  rows: ImpactRow[]
  sources: SourceStats[]
  highlights: ImpactHighlights
  /** Events per module, without app opens and AI bookkeeping (for the bar chart). */
  moduleActivity: [string, number][]
  isEmpty: boolean
}

export interface ImpactInput { event: string; module: string; value: number | null; detail: string | null; at: LDT }

const BOOKKEEPING = new Set<string>([ImpactEvents.APP_OPEN, ImpactEvents.AI_RESULT, ImpactEvents.AI_CORRECTED])

/** "ON_DEVICE", "on_device", "mock" and "DEMO" all name the same few sources. */
export const canonicalSource = (raw: string) => {
  const s = raw.toLowerCase()
  return s === 'mock' ? 'demo' : s
}

export function buildImpact(events: ImpactInput[], pilotCode: string | null, now: LDT): ImpactSummary {
  const groups = new Map<string, ImpactInput[]>()
  for (const e of events) {
    const k = `${e.module}\u0000${e.event}`
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  const rows: ImpactRow[] = [...groups.entries()]
    .map(([k, list]) => {
      const [module, event] = k.split('\u0000')
      const values = list.map((x) => x.value).filter((v): v is number => v != null)
      return { module, event, count: list.length, total: values.length ? values.reduce((a, b) => a + b, 0) : null }
    })
    .sort((a, b) => (a.module === b.module ? (a.event < b.event ? -1 : 1) : a.module < b.module ? -1 : 1))

  const count = (ev: string) => events.filter((e) => e.event === ev).length
  const sum = (ev: string) => events.filter((e) => e.event === ev).reduce((a, e) => a + (e.value ?? 0), 0)

  const results = events
    .filter((e) => e.event === ImpactEvents.AI_RESULT)
    .map((e) => e.detail?.split(':') ?? [])
    .filter((p) => p.length >= 3)
    .map((p) => ({ source: canonicalSource(p[1]), ok: p[2] === 'ok' }))
  const corrections = events
    .filter((e) => e.event === ImpactEvents.AI_CORRECTED)
    .map((e) => {
      const i = e.detail?.indexOf(':') ?? -1
      const source = i >= 0 ? e.detail!.slice(i + 1) : ''
      return source.trim() ? { source: canonicalSource(source), corrected: (e.value ?? 0) > 0 } : null
    })
    .filter((x): x is { source: string; corrected: boolean } => x != null)
  const sourceNames = [...new Set([...results.map((r) => r.source), ...corrections.map((c) => c.source)])]
  const sources = sourceNames
    .map((s) => {
      const confirmations = corrections.filter((c) => c.source === s).length
      const corrected = corrections.filter((c) => c.source === s && c.corrected).length
      return {
        source: s,
        results: results.filter((r) => r.source === s && r.ok).length,
        failed: results.filter((r) => r.source === s && !r.ok).length,
        confirmations,
        corrected,
        correctedPercent: confirmations === 0 ? 0 : Math.round((corrected * 100) / confirmations),
      }
    })
    .sort((a, b) => b.results - a.results)

  const ratings = events.filter((e) => e.event === ImpactEvents.FEEDBACK).map((e) => e.value).filter((v): v is number => v != null)
  const highlights: ImpactHighlights = {
    warnings: count(ImpactEvents.LIMIT_WARNING_SHOWN),
    actionsAfterWarning: count(ImpactEvents.ACTION_AFTER_WARNING),
    cyclesUnderAfterWarning: count(ImpactEvents.CYCLE_UNDER_AFTER_WARNING),
    billsPaidOnTime: count(ImpactEvents.BILL_PAID_BEFORE_DUE),
    lateFeesAvoidedRs: sum(ImpactEvents.LATE_FEE_AVOIDED),
    documents: count(ImpactEvents.DOC_READ) + count(ImpactEvents.DOC_TRANSLATED),
    comparisons: count(ImpactEvents.SHOPPING_COMPARED),
    shoppingSavingsRs: sum(ImpactEvents.SHOPPING_SAVINGS),
    transactionsExcluded: count(ImpactEvents.TX_EXCLUDED),
    feedbackCount: ratings.length,
    averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
  }
  const activity = new Map<string, number>()
  for (const e of events) if (!BOOKKEEPING.has(e.event)) activity.set(e.module, (activity.get(e.module) ?? 0) + 1)
  return {
    from: events.length ? Math.min(...events.map((e) => e.at)) : null,
    to: now,
    pilotCode,
    rows,
    sources,
    highlights,
    moduleActivity: [...activity.entries()].sort((a, b) => b[1] - a[1]),
    isEmpty: !rows.some((r) => r.event !== ImpactEvents.APP_OPEN),
  }
}

const plain = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
const iso = (t: LDT) => new Date(t).toISOString().slice(0, 19)

function cell(c: unknown): string {
  const s = c == null ? '' : String(c)
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

/** CSV with a header block, per-module totals and AI source stats. Comma-safe (no free text). */
export function impactCsv(s: ImpactSummary): string {
  const out: string[] = []
  const line = (...cells: unknown[]) => out.push(cells.map(cell).join(','))
  line('report', 'Easy Life impact report')
  line('pilot_code', s.pilotCode ?? '')
  line('from', s.from != null ? iso(s.from) : '')
  line('to', iso(s.to))
  out.push('')
  line('module', 'event', 'count', 'total_value')
  for (const r of s.rows) line(r.module, r.event, r.count, r.total != null ? plain(r.total) : '')
  out.push('')
  line('ai_source', 'results_ok', 'results_failed', 'confirmed_by_user', 'corrected_by_user', 'corrected_percent')
  for (const x of s.sources) line(x.source, x.results, x.failed, x.confirmations, x.corrected, x.correctedPercent)
  out.push('')
  const h = s.highlights
  line('highlight', 'value')
  line('limit_warnings_shown', h.warnings)
  line('actions_after_warning', h.actionsAfterWarning)
  line('cycles_under_limit_after_warning', h.cyclesUnderAfterWarning)
  line('bills_paid_before_due', h.billsPaidOnTime)
  line('late_fees_avoided_rs', plain(h.lateFeesAvoidedRs))
  line('documents_read_or_translated', h.documents)
  line('shopping_comparisons', h.comparisons)
  line('shopping_savings_rs', plain(h.shoppingSavingsRs))
  line('transactions_excluded', h.transactionsExcluded)
  line('feedback_count', h.feedbackCount)
  line('average_usefulness_1_to_5', h.averageRating != null ? plain(h.averageRating) : '')
  return out.join('\n') + '\n'
}
