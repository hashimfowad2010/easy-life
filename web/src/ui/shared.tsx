// Pieces used by more than one screen: module identity, the meter summary card, bill rows and budget lines.
// Same wording rules as the app's LimitsComponents.kt, BillsScreen.BillRow and BudgetScreen.budgetLine.
import type { LimitStatus, Risk } from '../core/limits/limitEngine'
import type { MeterDashboard } from '../core/limits/tariff'
import { ldtDate, todayLd } from '../core/time'
import { billState, lateFee } from '../data/repo'
import type { Bill, Category, ModuleId } from '../data/types'
import { Fmt } from '../i18n/fmt'
import { SBills, SBudget, SLimits, SNav } from '../i18n/appStrings'
import { tr, type Lang, type Txt } from '../i18n/txt'
import { Card, Chip, DemoChip, LinearBar } from './components'
import { useT } from './i18n'
import { Icon, type IconName } from './icons'

export const MODULE_INFO: Record<ModuleId, { title: Txt; desc: Txt; icon: IconName; route: string }> = {
  LIMITS: { title: SNav.limits, desc: SNav.limitsDesc, icon: 'bolt', route: '/limits' },
  BILLS: { title: SNav.bills, desc: SNav.billsDesc, icon: 'receipt', route: '/bills' },
  BUDGET: { title: SNav.budget, desc: SNav.budgetDesc, icon: 'wallet', route: '/budget' },
  URDU: { title: SNav.urdu, desc: SNav.urduDesc, icon: 'translate', route: '/urdu' },
  SHOPPING: { title: SNav.shopping, desc: SNav.shoppingDesc, icon: 'cart', route: '/shopping' },
}

export function ModuleIcon({ module, size = 40 }: { module: ModuleId; size?: number }) {
  return (
    <span className={`icon-bubble mod-${module}`} style={{ width: size, height: size }}>
      <Icon name={MODULE_INFO[module].icon} size={Math.round(size * 0.55)} />
    </span>
  )
}

export const riskLabel = (r: Risk): Txt =>
  r === 'SAFE' ? SLimits.riskSafe : r === 'WATCH' ? SLimits.riskWatch : r === 'DANGER' ? SLimits.riskDanger : SLimits.riskCrossed

export const riskColor = (r: Risk) => `var(--${r === 'SAFE' ? 'safe' : r === 'WATCH' ? 'watch' : r === 'DANGER' ? 'danger' : 'crossed'})`

export function RiskPill({ risk }: { risk: Risk }) {
  const { t } = useT()
  return (
    <span className={`chip risk-${risk}`} style={{ borderColor: 'transparent', background: `color-mix(in srgb, ${riskColor(risk)} 16%, transparent)`, color: riskColor(risk), fontWeight: 650 }}>
      {t(riskLabel(risk))}
    </span>
  )
}

/** The one sentence that matters, e.g. "At this pace you'll reach 212 units by the 18th…". */
export function meterHeadline(d: MeterDashboard, lang: Lang): string {
  const s = d.status
  if (!s) return tr(d.needsBaseline ? SLimits.noBaseline : SLimits.needReading, lang)
  if (s.dailyRate == null) return tr(SLimits.needReading, lang)
  const limit = Fmt.ltr(Fmt.number(d.limit), lang)
  const projected = Fmt.ltr(Fmt.number(d.projectedUnits ?? Math.trunc(s.usedSoFar)), lang)
  const end = d.cycleEnd ? Fmt.shortDate(d.cycleEnd, lang) : ''
  const allowance = Fmt.ltr(Fmt.smart(s.dailyAllowance ?? 0), lang)
  switch (s.risk) {
    case 'CROSSED':
      return tr(SLimits.headlineCrossed, lang, Fmt.ltr(Fmt.number(Math.trunc(s.usedSoFar)), lang), limit)
    case 'DANGER':
      return tr(SLimits.headlineDanger, lang, projected, end, allowance, limit, s.projectedCrossDate ? Fmt.shortDate(s.projectedCrossDate, lang) : end)
    case 'WATCH':
      return tr(SLimits.headlineWatch, lang, projected, end, allowance, limit)
    default:
      return tr(SLimits.headlineSafe, lang, projected, end, limit)
  }
}

/** Data-quality notes: readings that went down, rollover, using last month's rate, overdue, no baseline. */
export function meterNotes(d: MeterDashboard, lang: Lang): string[] {
  const s = d.status
  if (!s) return []
  const notes: string[] = []
  for (const i of s.issues) if (i.kind === 'ReadingWentDown') notes.push(tr(SLimits.readingDown, lang, Fmt.number(i.previous), Fmt.number(i.current)))
  if (s.issues.some((i) => i.kind === 'RolloverAssumed')) notes.push(tr(SLimits.rolloverNote, lang))
  if (s.rateConfidence === 'PRIOR') notes.push(tr(SLimits.usingPrior, lang))
  if (d.readingOverdue) notes.push(tr(SLimits.overdue, lang))
  if (d.needsBaseline && s.dailyRate != null) notes.push(tr(SLimits.noBaseline, lang))
  return notes
}

/** A bar showing used so far, with a faint mark for where this pace ends up. */
export function LimitBar({ fraction, projected, risk }: { fraction: number; projected?: number | null; risk: Risk }) {
  return (
    <div style={{ position: 'relative' }}>
      {projected != null && projected > fraction && (
        <div className={`bar-track risk-${risk}`} style={{ position: 'absolute', inset: 0, background: 'transparent' }}>
          <div className="bar-fill" style={{ width: `${Math.min(1, projected) * 100}%`, opacity: 0.25 }} />
        </div>
      )}
      <LinearBar fraction={fraction} risk={risk} />
    </div>
  )
}

/** Compact Bijli Guard card for Today and the Modules screen. */
export function MeterSummaryCard({ d, isDemo, onClick }: { d: MeterDashboard; isDemo: boolean; onClick: () => void }) {
  const { t, lang } = useT()
  const s = d.status
  const risk: Risk = s?.risk ?? 'SAFE'
  return (
    <Card onClick={onClick} mod="LIMITS">
      <div className="row">
        <ModuleIcon module="LIMITS" />
        <h3 className="grow">{t(SLimits.title)}</h3>
      </div>
      {(isDemo || s) && (
        <div className="chips" style={{ marginTop: 8 }}>
          {isDemo && <DemoChip />}
          {s && <RiskPill risk={risk} />}
        </div>
      )}
      {s && (
        <div style={{ marginTop: 10 }}>
          <div className="row" style={{ alignItems: 'baseline' }}>
            <span className="num" style={{ fontSize: '2rem', fontWeight: 700, color: riskColor(risk) }}>{Fmt.number(Math.trunc(s.usedSoFar))}</span>
            <span>{t(SLimits.ofLimit, Fmt.ltr(Fmt.number(d.limit), lang))} {t(SLimits.unitsThisCycle)}</span>
          </div>
          <div style={{ margin: '6px 0 8px' }}>
            <LimitBar fraction={s.usedSoFar / d.limit} projected={d.projectedUnits != null ? d.projectedUnits / d.limit : null} risk={risk} />
          </div>
        </div>
      )}
      <p style={{ margin: s ? 0 : '10px 0 0' }}>{meterHeadline(d, lang)}</p>
    </Card>
  )
}

export const billTypeLabel = (type: string): Txt => {
  switch (type) {
    case 'electricity': return SBills.typeElectricity
    case 'gas': return SBills.typeGas
    case 'water': return SBills.typeWater
    case 'internet': return SBills.typeInternet
    case 'mobile_postpaid': return SBills.typeMobile
    case 'school_fee': return SBills.typeSchool
    case 'rent': return SBills.typeRent
    default: return SBills.typeOther
  }
}

export function BillRow({ bill, onClick, onMarkPaid }: { bill: Bill; onClick: () => void; onMarkPaid?: () => void }) {
  const { t, lang } = useT()
  const today = todayLd()
  const state = billState(bill, today)
  const color = state === 'OVERDUE' ? 'var(--crossed)' : state === 'DUE_SOON' ? 'var(--watch)' : state === 'PAID' ? 'var(--safe)' : 'var(--on-surface-variant)'
  const fee = lateFee(bill)
  const line =
    state === 'PAID'
      ? t(SBills.paidOn, bill.paidAt != null ? Fmt.shortDate(ldtDate(bill.paidAt), lang) : '')
      : bill.dueDate == null
        ? t(billTypeLabel(bill.billType))
        : state === 'OVERDUE'
          ? t(SBills.overdueBy, Fmt.shortDate(bill.dueDate, lang))
          : t(SBills.dueRelative, Fmt.relativeDay(bill.dueDate, today, lang))
  return (
    <div className="card mod-BILLS module">
      <button type="button" className="row" onClick={onClick} style={{ all: 'unset', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', width: '100%' }}>
        <ModuleIcon module="BILLS" size={42} />
        <div className="grow" style={{ minWidth: 0 }}>
          <h3>{bill.provider ?? t(billTypeLabel(bill.billType))}</h3>
          <div style={{ color, fontSize: '0.92rem' }}>{line}</div>
        </div>
        <div className="col" style={{ alignItems: 'flex-end', gap: 4 }}>
          {bill.amountWithinDue != null && <span className="num" style={{ fontWeight: 700 }}>{Fmt.rupees(bill.amountWithinDue, lang)}</span>}
          {bill.isDemo && <DemoChip />}
        </div>
      </button>
      {state !== 'PAID' && fee != null && bill.dueDate && (
        <div style={{ marginTop: 8 }}>
          <Chip kind="warn">{t(SBills.payToSave, Fmt.shortDate(bill.dueDate, lang), Fmt.rupees(fee, lang))}</Chip>
        </div>
      )}
      {onMarkPaid && state !== 'PAID' && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn text small" onClick={onMarkPaid}>{t(SBills.markPaid)}</button>
        </div>
      )}
    </div>
  )
}

export const catName = (c: Pick<Category, 'nameEn' | 'nameUr'> | null | undefined, lang: Lang) => (c ? (lang === 'ur' ? c.nameUr : c.nameEn) : '')

export function budgetLine(status: LimitStatus, category: string, lang: Lang): string {
  if (status.risk === 'CROSSED') return tr(SBudget.budgetOver, lang, Fmt.rupees(status.usedSoFar - status.limit, lang))
  if (status.projectedCrossDate != null)
    return tr(SBudget.budgetHeadline, lang, category, Fmt.shortDate(status.projectedCrossDate, lang), Fmt.rupees(status.dailyAllowance ?? 0, lang))
  return tr(SBudget.budgetOk, lang, Fmt.rupees(status.limit - status.usedSoFar, lang), Fmt.rupees(status.dailyAllowance ?? 0, lang), Fmt.ltr(String(Math.trunc(status.daysRemaining)), lang))
}

/** Label + value + bar, like the app's HorizontalBar. */
export function HBar({ label, value, fraction, risk, color }: { label: string; value: string; fraction: number; risk?: Risk; color?: string }) {
  return (
    <div>
      <div className="row between">
        <span style={{ fontWeight: 600 }}>{label}</span>
        <span className="num muted small">{value}</span>
      </div>
      <div className={`bar-track${risk ? ` risk-${risk}` : ''}`} style={{ marginTop: 4 }}>
        <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%`, ...(color ? { background: color } : {}) }} />
      </div>
    </div>
  )
}
