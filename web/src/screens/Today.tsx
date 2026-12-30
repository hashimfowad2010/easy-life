// Today: the most urgent things first (port of TodayScreen.kt / TodayViewModel.kt).
import { useEffect, useMemo, useState } from 'react'
import { router } from '../app/ai'
import { budgetHidden } from '../app/lock'
import { provenanceOf } from '../core/ai/router'
import { nowLdt, todayLd } from '../core/time'
import { clearDemo, loadDemo } from '../data/demo'
import { todayCards, weeklyParams, type TodayCard } from '../data/derived'
import { setReminderDone } from '../data/repo'
import { act, useData } from '../data/store'
import type { Provenance } from '../data/types'
import { Fmt } from '../i18n/fmt'
import { SBudget, SImpact, SLimits, SNotify, SSettings, SToday } from '../i18n/appStrings'
import { SWeb } from '../i18n/webStrings'
import { Button, Card, Page, SourceChip } from '../ui/components'
import { useT } from '../ui/i18n'
import { Icon, type IconName } from '../ui/icons'
import { go } from '../ui/router'
import { BillRow, budgetLine, catName, HBar, MeterSummaryCard, ModuleIcon } from '../ui/shared'

export function Today() {
  const d = useData()
  const { t, lang } = useT()
  const now = nowLdt()
  const cards = useMemo(() => todayCards(d, now), [d]) // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useWeeklySummary()
  const hour = new Date().getHours()
  const greeting = hour >= 4 && hour <= 11 ? SToday.greetingMorning : hour >= 12 && hour <= 16 ? SToday.greetingDay : SToday.greetingEvening
  const onlySetup = cards.every((c) => c.kind === 'setupMeter' || c.kind === 'feedback')
  const hasAnyData = d.meters.length > 0 || d.bills.some((b) => b.status === 'UNPAID')
  const urgent = cards.some((c) => c.kind === 'bill' || (c.kind === 'meter' && c.priority >= 70))

  return (
    <Page>
      <h1 className="sr-only">{t(SToday.title)}</h1>
      <div
        style={{
          borderRadius: 28,
          padding: '22px 20px',
          background: 'linear-gradient(135deg, var(--primary-container), var(--tertiary-container))',
          color: 'var(--on-primary-container)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div className="grow">
          <div style={{ fontSize: '1.8rem', fontWeight: 650, lineHeight: 1.3 }}>{t(greeting)}</div>
          <div style={{ opacity: 0.8 }}>{Fmt.dayWithWeekday(todayLd(), lang)}</div>
        </div>
        <Icon name={hour >= 6 && hour <= 17 ? 'today' : 'bulb'} size={44} />
      </div>

      {d.prefs.demoMode && (
        <div className="banner demo">
          <Icon name="flask" />
          <span className="grow">{t(SToday.demoBanner)}</span>
          <button className="btn text small" onClick={() => act(clearDemo)}>{t(SToday.turnOffDemo)}</button>
        </div>
      )}

      {onlySetup && d.prefs.enabledModules.includes('LIMITS') && <GetStarted />}
      {onlySetup && !d.prefs.enabledModules.includes('LIMITS') && !d.prefs.demoMode && (
        <Card>
          <h3>{t(SToday.getStarted)}</h3>
          <Button variant="tonal" icon="flask" onClick={() => act((x) => loadDemo(x))}>{t(SToday.tryDemo)}</Button>
        </Card>
      )}

      {cards.filter((c) => c.kind !== 'setupMeter').map((c) => <TodayCardView key={key(c)} card={c} />)}

      {summary && (
        <Card>
          <h3>{t(SToday.weeklySummary)}</h3>
          <ul style={{ margin: '6px 0 0', paddingInlineStart: 20 }}>
            {(lang === 'ur' ? summary.ur : summary.en).map((l, i) => <li key={i} style={{ margin: '2px 0' }}>{l}</li>)}
          </ul>
          <div style={{ marginTop: 8 }}>
            <SourceChip source={d.prefs.demoMode ? 'DEMO' : summary.source} />
          </div>
        </Card>
      )}

      {hasAnyData && !urgent && (
        <div className="row" style={{ padding: 8, gap: 12 }}>
          <span className="icon-bubble" style={{ background: 'color-mix(in srgb, var(--safe) 15%, transparent)', color: 'var(--safe)' }}>
            <Icon name="check" />
          </span>
          <div>
            <strong>{t(SToday.allClear)}</strong>
            <div className="small muted">{t(SToday.allClearBody)}</div>
          </div>
        </div>
      )}
    </Page>
  )
}

function key(c: TodayCard): string {
  switch (c.kind) {
    case 'meter': return `meter-${c.bundle.meter.id}`
    case 'meterPhoto': return `photo-${c.bundle.meter.id}`
    case 'bill': return `bill-${c.bill.id}`
    case 'reminder': return `rem-${c.reminder.id}`
    case 'budget': return `budget-${c.row.category.key}`
    default: return c.kind
  }
}

function SimpleCard({ icon, mod, title, body, action, onAction, extra }: { icon: IconName; mod?: string; title: string; body: string; action?: string; onAction?: () => void; extra?: React.ReactNode }) {
  return (
    <Card>
      <div className="row" style={{ gap: 12 }}>
        <span className={`icon-bubble${mod ? ` mod-${mod}` : ''}`}><Icon name={icon} /></span>
        <div className="grow">
          <h3>{title}</h3>
          <div className="muted">{body}</div>
        </div>
      </div>
      {(action || extra) && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {extra}
          {action && <button className="btn text small" onClick={onAction}>{action}</button>}
        </div>
      )}
    </Card>
  )
}

function TodayCardView({ card }: { card: TodayCard }) {
  const { prefs } = useData()
  const { t, lang } = useT()
  switch (card.kind) {
    case 'meter':
      return <MeterSummaryCard d={card.bundle.dashboard} isDemo={card.bundle.meter.isDemo} onClick={() => go('/limits')} />
    case 'meterPhoto':
      return (
        <SimpleCard
          icon="camera"
          mod="LIMITS"
          title={t(SNotify.meterPhotoTitle)}
          body={t(SNotify.meterPhotoBody, String(card.days))}
          action={t(SLimits.addReading)}
          onAction={() => go(`/limits/reading/${card.bundle.meter.id}`)}
        />
      )
    case 'bill':
      return <BillRow bill={card.bill} onClick={() => go(`/bills/${card.bill.id}`)} />
    case 'reminder':
      return (
        <SimpleCard
          icon="event"
          mod="URDU"
          title={card.reminder.title}
          body={`${t(SToday.reminderDue)} · ${Fmt.relativeDay(card.reminder.date, todayLd(), lang)}`}
          action={t(SToday.markDone)}
          onAction={() => act((x) => setReminderDone(x, card.reminder.id, true))}
        />
      )
    case 'review':
      return (
        <SimpleCard
          icon="inbox"
          title={t(SToday.reviewItems, card.count)}
          body={t(SWeb.reviewBody)}
          action={t(SWeb.open)}
          onAction={() => go('/budget/review')}
        />
      )
    case 'budget': {
      const name = catName(card.row.category, lang)
      const s = card.row.status
      if (budgetHidden(prefs)) return <Card onClick={() => go('/budget')} mod="BUDGET"><b>{name}</b><p className="small" style={{ margin: '6px 0 0' }}>{t(SBudget.locked)}</p></Card>
      return (
        <Card onClick={() => go('/budget')} mod="BUDGET">
          <HBar label={name} value={Fmt.percent(s.limit <= 0 ? 0 : s.usedSoFar / s.limit, lang)} fraction={s.limit <= 0 ? 0 : s.usedSoFar / s.limit} risk={s.risk} />
          <p className="small" style={{ margin: '6px 0 0' }}>{budgetLine(s, name, lang)}</p>
        </Card>
      )
    }
    case 'feedback':
      return (
        <SimpleCard
          icon="feedback"
          title={t(SImpact.todayTitle)}
          body={t(SImpact.todayBody)}
          extra={<button className="btn text small" onClick={() => act((x) => { x.prefs.feedbackSnoozedAt = nowLdt() })}>{t(SImpact.later)}</button>}
          action={t(SSettings.feedback)}
          onAction={() => go('/settings/feedback')}
        />
      )
    default:
      return null
  }
}

function GetStarted() {
  const { t } = useT()
  return (
    <Card mod="LIMITS" style={{ background: 'var(--limits-container)', color: 'var(--on-limits-container)' }}>
      <div className="row" style={{ gap: 12 }}>
        <ModuleIcon module="LIMITS" />
        <h2 style={{ margin: 0 }}>{t(SToday.setupMeter)}</h2>
      </div>
      <p>{t(SToday.setupMeterBody)}</p>
      <div className="col" style={{ gap: 8 }}>
        <Button block icon="camera" onClick={() => go('/scan')}>{t(SToday.scanFirstBill)}</Button>
        <Button block variant="outline" icon="edit" onClick={() => go('/limits/setup')}>{t(SLimits.enterByHand)}</Button>
        <Button variant="text" icon="flask" onClick={() => act((x) => loadDemo(x))}>{t(SToday.tryDemo)}</Button>
      </div>
    </Card>
  )
}

interface Summary {
  en: string[]
  ur: string[]
  source: Provenance
}

/** Weekly summary from aggregated, rounded numbers only (never raw data). */
function useWeeklySummary(): Summary | null {
  const d = useData()
  const params = useMemo(() => weeklyParams(d), [d])
  const sig = JSON.stringify(params)
  const [s, setS] = useState<Summary | null>(null)
  useEffect(() => {
    let alive = true
    if (!Object.keys(params).length) {
      setS(null)
      return
    }
    void router.run('weekly_summary', { params }).then((r) => {
      if (alive && r.value) setS({ en: r.value.linesEn, ur: r.value.linesUr, source: provenanceOf(r.source) })
    })
    return () => { alive = false }
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}
