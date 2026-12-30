// Bijli Guard: the 200-unit warning, readings, history, appliance advisor, calibration and other limits
// (port of LimitsScreen.kt, LimitsForms.kt, AddReadingScreen.kt and LimitsMore.kt).
import { useEffect, useMemo, useState } from 'react'
import { logCorrections, router } from '../../app/ai'
import { pickFiles } from '../../app/files'
import { createFromImages, deleteDraft, isSample } from '../../app/scan'
import { useDraftOcr } from '../../app/useDraft'
import { provenanceOf } from '../../core/ai/router'
import type { MeterReadResult } from '../../core/ai/schemas'
import type { LimitStatus } from '../../core/limits/limitEngine'
import { adviseAppliances, APPLIANCE_TYPES, dailyUsage, type ApplianceType, type BillingMode, type ConsumerCategory, type MeterDashboard } from '../../core/limits/tariff'
import { atTime, daysBetween, isLocalDate, nowLdt, todayLd, ymAdd, type LocalDate } from '../../core/time'
import { loadDemo } from '../../data/demo'
import { bundleFor, customStatus, entriesFor, selectedBundle, tariff } from '../../data/derived'
import { addCustomEntry, addReading, deleteCustomLimit, deleteMeter, deleteReading, ImpactEvents, logImpact, newId, newMeter, saveMeter } from '../../data/repo'
import { act, getState, useData } from '../../data/store'
import type { ApplianceRow, CustomLimit, Meter, Provenance } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { SAppliance, SCommon, SLimits, SToday } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import type { Txt } from '../../i18n/txt'
import tariffJson from '@app-assets/config/tariffs.json'
import { BarChart, Button, Card, ConfirmSheet, DemoChip, Empty, Field, IconButton, Page, ProgressRing, Sheet, SourceChip, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon } from '../../ui/icons'
import { go, useQuery } from '../../ui/router'
import { LimitBar, meterHeadline, meterNotes, RiskPill, riskColor } from '../../ui/shared'
import { NotFound } from '../../App'
import { PagePreview, ReadingBox } from '../scan/ScanRoutes'

export default function LimitsRoutes({ seg }: { seg: string[] }) {
  const id = Number(seg[1] ?? 0) || 0
  switch (seg[0]) {
    case undefined:
      return <LimitsHome />
    case 'setup':
      return <MeterSetup meterId={id} />
    case 'reading':
      return <AddReading meterId={id} />
    case 'history':
      return <MeterHistory meterId={id} />
    case 'appliances':
      return <Appliances />
    case 'calibrate':
      return <Calibrate meterId={id} />
    case 'custom':
      return seg[1] ? <CustomLimitDetail id={id} /> : <CustomLimits />
    default:
      return <NotFound />
  }
}

const COMPANIES = ['LESCO', 'IESCO', 'FESCO', 'GEPCO', 'MEPCO', 'PESCO', 'HESCO', 'SEPCO', 'QESCO', 'K-Electric']
const digitsOnly = (s: string, max: number) => s.replace(/\D/g, '').slice(0, max)
const decimalOnly = (s: string, max: number) => s.replace(/[^\d.]/g, '').slice(0, max)

/** Counts "action after a warning" (opened tips, added a reading) for the impact evidence. */
function actionAfterWarning(what: string) {
  const b = selectedBundle(getState())
  const risk = b?.dashboard.status?.risk
  if (risk && risk !== 'SAFE' && !b.meter.isDemo) act((d) => logImpact(d, ImpactEvents.ACTION_AFTER_WARNING, 'limits', null, what))
}

// ------------------------------------------------------------------ dashboard

function LimitsHome() {
  const d = useData()
  const { t, lang } = useT()
  const bundle = selectedBundle(d)
  if (!bundle) {
    return (
      <>
        <TopBar title={t(SLimits.title)} backTo="/modules" />
        <Page>
          <Empty icon="bolt" title={t(SLimits.noMeterTitle)} body={t(SLimits.noMeterBody)} />
          <Button block icon="camera" onClick={() => go('/scan')}>{t(SLimits.scanMyBill)}</Button>
          <Button block variant="outline" icon="edit" onClick={() => go('/limits/setup')}>{t(SLimits.enterByHand)}</Button>
          <Button variant="text" icon="flask" onClick={() => act((x) => loadDemo(x))}>{t(SToday.tryDemo)}</Button>
        </Page>
      </>
    )
  }
  const dash = bundle.dashboard
  return (
    <>
      <TopBar
        title={t(SLimits.title)}
        backTo="/modules"
        actions={<IconButton icon="settings" label={t(SLimits.meterSettings)} onClick={() => go(`/limits/setup/${bundle.meter.id}`)} />}
      />
      <Page>
        {d.meters.length > 1 && (
          <div className="chips">
            {d.meters.map((m) => (
              <button key={m.id} type="button" className="chip select" aria-pressed={m.id === bundle.meter.id} onClick={() => act((x) => { x.prefs.selectedMeterId = m.id })}>{m.name}</button>
            ))}
          </div>
        )}
        <RingCard d={dash} isDemo={bundle.meter.isDemo} />
        <StatsGrid d={dash} />
        {meterNotes(dash, lang).map((n, i) => (
          <div className="banner warn" key={i}><Icon name="warning" /><span>{n}</span></div>
        ))}
        <Button block icon="camera" onClick={() => { actionAfterWarning('add_reading'); go(`/limits/reading/${bundle.meter.id}`) }}>{t(SLimits.addReading)}</Button>
        <div className="row" style={{ gap: 8 }}>
          <Button variant="outline" className="grow" icon="chart" onClick={() => go(`/limits/history/${bundle.meter.id}`)}>{t(SLimits.history)}</Button>
          <Button variant="outline" className="grow" icon="bulb" onClick={() => { actionAfterWarning('tips'); go('/limits/appliances') }}>{t(SLimits.tips)}</Button>
        </div>
        <SlipCard d={dash} meter={bundle.meter} />
        <BillEstimateCard d={dash} meterId={bundle.meter.id} />
        <ProtectedCard d={dash} />
        <Button block variant="outline" icon="tune" onClick={() => go('/limits/custom')}>{t(SLimits.customLimits)}</Button>
        {dash.lastReading != null && (
          <p className="small muted" style={{ margin: 0 }}>
            {t(SLimits.lastReading, Fmt.ltr(Fmt.number(dash.lastReading), lang), dash.lastReadingAt != null ? Fmt.dateTime(dash.lastReadingAt, lang) : '')}
          </p>
        )}
      </Page>
    </>
  )
}

function RingCard({ d, isDemo }: { d: MeterDashboard; isDemo: boolean }) {
  const { t, lang } = useT()
  const s = d.status
  const risk = s?.risk ?? 'SAFE'
  const used = s?.usedSoFar ?? 0
  return (
    <Card>
      <div className="row between">
        {s ? <RiskPill risk={risk} /> : <span />}
        {isDemo && <DemoChip />}
      </div>
      <div style={{ display: 'grid', placeItems: 'center', margin: '8px 0' }}>
        <ProgressRing fraction={used / d.limit} size={190} stroke={16} color={riskColor(risk)} label={`${Fmt.number(Math.trunc(used))} ${t(SLimits.ofLimit, Fmt.number(d.limit))} ${t(SLimits.unitsThisCycle)}`}>
          <div style={{ textAlign: 'center' }}>
            <div className="num" style={{ fontSize: '2.6rem', fontWeight: 700, color: riskColor(risk), lineHeight: 1.1 }}>{Fmt.number(Math.trunc(used))}</div>
            <div>{t(SLimits.ofLimit, Fmt.ltr(Fmt.number(d.limit), lang))}</div>
            <div className="small muted">{t(SLimits.unitsThisCycle)}</div>
          </div>
        </ProgressRing>
        {d.projectedUnits != null && (
          <div style={{ width: '100%', marginTop: 8 }}>
            <LimitBar fraction={used / d.limit} projected={d.projectedUnits / d.limit} risk={risk} />
          </div>
        )}
      </div>
      <p style={{ textAlign: 'center', fontWeight: 600, fontSize: '1.05rem', margin: '4px 0 0' }}>{meterHeadline(d, lang)}</p>
    </Card>
  )
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="stat">
      <div className="small muted">{label}</div>
      <div className="v" style={color ? { color } : undefined}>{value}</div>
    </div>
  )
}

function StatsGrid({ d }: { d: MeterDashboard }) {
  const { t, lang } = useT()
  const s = d.status
  if (!s) return null
  return (
    <div className="stat-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <Stat label={t(SLimits.dailyAllowance)} value={s.dailyAllowance != null ? t(SLimits.allowanceValue, Fmt.ltr(Fmt.smart(s.dailyAllowance), lang)) : '—'} color="var(--safe)" />
      <Stat label={t(SLimits.usingNow)} value={s.dailyRate != null ? t(SLimits.perDayValue, Fmt.ltr(Fmt.smart(s.dailyRate), lang)) : '—'} color={riskColor(s.risk)} />
      <Stat label={t(SLimits.projected)} value={d.projectedUnits != null ? Fmt.units(d.projectedUnits, lang) : '—'} />
      <Stat
        label={t(s.projectedCrossDate ? SLimits.crossDate : SLimits.daysLeft)}
        value={s.projectedCrossDate ? Fmt.shortDate(s.projectedCrossDate, lang) : d.cycleEnd ? Fmt.days(Math.max(0, daysBetween(todayLd(), d.cycleEnd)), lang) : '—'}
        color={s.projectedCrossDate ? 'var(--danger)' : 'var(--primary)'}
      />
    </div>
  )
}

function SlipCard({ d, meter }: { d: MeterDashboard; meter: Meter }) {
  const { t, lang } = useT()
  const [editing, setEditing] = useState(false)
  const firstOver = d.slip.find(([, units]) => units > d.limit)
  return (
    <Card>
      <h3>{t(SLimits.slipTitle)}</h3>
      <div className="row" style={{ marginTop: 4 }}>
        <span className="grow">{t(SLimits.readingDate, d.cycleEnd ? Fmt.date(d.cycleEnd, lang) : '—')}</span>
        <Button variant="text" small onClick={() => setEditing(!editing)}>{t(SLimits.changeDate)}</Button>
      </div>
      {editing && (
        <Field
          label={t(SLimits.nextReadingDate)}
          type="date"
          value={d.cycleEnd ?? ''}
          onChange={(v) => {
            act((x) => { const m = x.meters.find((k) => k.id === meter.id); if (m) m.expectedReadingDate = isLocalDate(v) ? v : null })
            setEditing(false)
          }}
        />
      )}
      {firstOver && (d.projectedUnits ?? 0) <= d.limit && (
        <div className="banner warn" style={{ margin: '6px 0' }}><Icon name="warning" /><span>{t(SLimits.slipWarn, firstOver[0], Fmt.ltr(Fmt.number(Math.trunc(firstOver[1])), lang))}</span></div>
      )}
      <div className="kv" style={{ marginTop: 6 }}>
        {d.slip.map(([days, units]) => (
          <SlipRow key={days} label={t(SLimits.slipDays, Fmt.ltr(String(days), lang))} value={Fmt.units(units, lang)} over={units > d.limit} />
        ))}
      </div>
    </Card>
  )
}

function SlipRow({ label, value, over }: { label: string; value: string; over: boolean }) {
  return (
    <>
      <span>{label}</span>
      <span style={over ? { color: 'var(--danger)' } : undefined}>{value}</span>
    </>
  )
}

function BillEstimateCard({ d, meterId }: { d: MeterDashboard; meterId: number }) {
  const { t, lang } = useT()
  const under = d.estimateUnder
  const over = d.estimateOver
  if (!under || !over) return null
  const diff = over.total - under.total
  return (
    <Card>
      <h3>{t(SLimits.billTitle)}</h3>
      <div className="kv" style={{ marginTop: 8 }}>
        <span>{t(SLimits.stayUnder, Fmt.ltr(Fmt.number(under.units), lang))}</span>
        <span style={{ color: 'var(--safe)' }}>{Fmt.rupees(under.total, lang)}</span>
        <span>{t(SLimits.crossTo, Fmt.ltr(Fmt.number(over.units), lang))}</span>
        <span style={{ color: 'var(--danger)' }}>{Fmt.rupees(over.total, lang)}</span>
      </div>
      {diff > 0 && <p style={{ color: 'var(--danger)', fontWeight: 650, margin: '6px 0 0' }}>{t(SLimits.difference, Fmt.rupees(diff, lang))}</p>}
      {d.sixMonthExtra != null && d.sixMonthExtra > 0 && (
        <div className="banner warn" style={{ marginTop: 8 }}><Icon name="warning" /><span>{t(SLimits.sixMonth, Fmt.rupees(d.sixMonthExtra, lang))}</span></div>
      )}
      {under.multiplier !== 1 && <div style={{ marginTop: 8 }}><span className="chip">{t(SLimits.calibrated, Fmt.number(under.multiplier, 2))}</span></div>}
      <p className="small muted" style={{ margin: '8px 0 0' }}>{t(SCommon.estimated)} · {t(SLimits.estimateNote, tariffJson.updated_on)}</p>
      <Button variant="text" small onClick={() => go(`/limits/calibrate/${meterId}`)}>{t(SLimits.calibrate)}</Button>
    </Card>
  )
}

function ProtectedCard({ d }: { d: MeterDashboard }) {
  const { t, lang } = useT()
  const p = d.protected
  const non = d.category === 'NON_PROTECTED'
  const lastCrossed = p.crossedMonths[p.crossedMonths.length - 1]
  return (
    <Card>
      <div className="row">
        <span style={{ color: non ? 'var(--danger)' : 'var(--safe)' }}><Icon name="shield" /></span>
        <h3>{t(d.categoryIsAssumed ? SLimits.protectedUnknown : non ? SLimits.protectedNo : SLimits.protectedYes)}</h3>
      </div>
      <div style={{ marginTop: 6 }}>
        {d.categoryIsAssumed ? (
          <p style={{ margin: 0 }}>{t(SLimits.unknownExplain)}</p>
        ) : non ? (
          <>
            {lastCrossed && <p style={{ margin: 0 }}>{t(SLimits.nonProtectedExplain, Fmt.month(lastCrossed.month, lang))}</p>}
            {p.canReturnFrom && <p style={{ margin: '4px 0 0', fontWeight: 600 }}>{t(SLimits.canReturn, Fmt.monthLong(p.canReturnFrom, lang))}</p>}
            {d.nextBoundary != null && <p className="small" style={{ margin: '4px 0 0' }}>{t(SLimits.nextBoundary, Fmt.ltr(Fmt.number(d.nextBoundary), lang))}</p>}
          </>
        ) : (
          <p style={{ margin: 0 }}>{t(SLimits.protectedExplain)}</p>
        )}
      </div>
      <hr className="hr" style={{ margin: '10px 0' }} />
      <p className="small muted" style={{ margin: 0 }}>{t(SLimits.rulesChanging)}</p>
    </Card>
  )
}

// ------------------------------------------------------------------ meter setup

function MeterSetup({ meterId }: { meterId: number }) {
  const d = useData()
  const { t } = useT()
  const existing = meterId > 0 ? d.meters.find((m) => m.id === meterId) : undefined
  const [m, setM] = useState<Meter>(() => existing ?? newMeter())
  const [limitText, setLimitText] = useState(String(m.limitUnits))
  const [bufferText, setBufferText] = useState(String(m.safetyBuffer))
  const [readingText, setReadingText] = useState(m.cycleStartReading != null ? String(Math.trunc(m.cycleStartReading)) : '')
  const [digitsText, setDigitsText] = useState(String(m.meterDigits))
  const [photoText, setPhotoText] = useState(String(m.photoReminderDays))
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (meterId > 0 && !existing) return <NotFound />

  const statusOptions: [string, Txt][] = [['AUTO', SLimits.statusAuto], ['PROTECTED', SLimits.statusProtected], ['NON_PROTECTED', SLimits.statusNonProtected], ['LIFELINE', SLimits.statusLifeline]]
  const modeOptions: [string | null, Txt][] = [[null, SLimits.billingAuto], ['INCREMENTAL', SLimits.billingIncremental], ['SINGLE_SLAB', SLimits.billingSingle]]
  const clampInt = (s: string, lo: number, hi: number, dflt: number) => {
    const n = parseInt(s, 10)
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt
  }
  const save = () => {
    act((x) =>
      saveMeter(x, {
        ...m,
        name: m.name.trim() || 'Home',
        limitUnits: clampInt(limitText, 1, 100_000, 200),
        safetyBuffer: clampInt(bufferText, 0, 1000, 5),
        cycleStartReading: readingText ? Number(readingText) : null,
        meterDigits: clampInt(digitsText, 4, 8, 5),
        photoReminderDays: clampInt(photoText, 1, 30, 3),
      }),
    )
    toast(t(SCommon.saved))
    go('/limits', true)
  }
  const setStartDate = (v: string) => {
    const date = isLocalDate(v) ? v : null
    setM({ ...m, cycleStartDate: date, expectedReadingDate: m.expectedReadingDate ?? (date ? addMonth(date) : null) })
  }
  return (
    <>
      <TopBar title={t(SLimits.setupTitle)} backTo="/limits" />
      <Page>
        <Field label={t(SLimits.meterName)} value={m.name} onChange={(v) => setM({ ...m, name: v.slice(0, 30) })} />
        <div className="field"><label>{t(SLimits.provider)}</label></div>
        <div className="chips">
          {COMPANIES.map((c) => (
            <button key={c} type="button" className="chip select en" aria-pressed={m.provider === c} onClick={() => setM({ ...m, provider: c })}>{c}</button>
          ))}
        </div>
        <h3>{t(SLimits.lastBillPresentReading)}</h3>
        <Field label={t(SLimits.lastBillReadingDate)} type="date" value={m.cycleStartDate ?? ''} onChange={setStartDate} />
        <Field label={t(SLimits.lastBillPresentReading)} value={readingText} onChange={(v) => setReadingText(digitsOnly(v, 7))} inputMode="numeric" dir="ltr" />
        <Field label={t(SLimits.nextReadingDate)} type="date" value={m.expectedReadingDate ?? ''} onChange={(v) => setM({ ...m, expectedReadingDate: isLocalDate(v) ? v : null })} />
        <h3>{t(SLimits.limitUnits)}</h3>
        <Field label={t(SLimits.limitUnits)} value={limitText} onChange={(v) => setLimitText(digitsOnly(v, 5))} inputMode="numeric" dir="ltr" />
        <Field label={t(SLimits.safetyBuffer)} value={bufferText} onChange={(v) => setBufferText(digitsOnly(v, 3))} inputMode="numeric" dir="ltr" help={t(SLimits.safetyBufferHelp)} />
        <div className="field"><label>{t(SLimits.consumerStatus)}</label></div>
        <div className="chips">
          {statusOptions.map(([k, label]) => (
            <button key={k} type="button" className="chip select" aria-pressed={m.categoryOverride === k} onClick={() => setM({ ...m, categoryOverride: k })}>{t(label)}</button>
          ))}
        </div>
        <div className="field"><label>{t(SLimits.billingMode)}</label></div>
        <div className="chips">
          {modeOptions.map(([k, label]) => (
            <button key={k ?? 'auto'} type="button" className="chip select" aria-pressed={m.billingModeOverride === k} onClick={() => setM({ ...m, billingModeOverride: k })}>{t(label)}</button>
          ))}
        </div>
        <Field label={t(SLimits.meterDigits)} value={digitsText} onChange={(v) => setDigitsText(digitsOnly(v, 1))} inputMode="numeric" dir="ltr" />
        <Field label={t(SLimits.photoEvery)} value={photoText} onChange={(v) => setPhotoText(digitsOnly(v, 2))} inputMode="numeric" dir="ltr" />
        <Button block onClick={save}>{t(SCommon.save)}</Button>
        {existing && <Button variant="text" style={{ color: 'var(--error)' }} onClick={() => setConfirmDelete(true)}>{t(SLimits.deleteMeter)}</Button>}
        <ConfirmSheet
          open={confirmDelete}
          title={t(SLimits.deleteMeter)}
          confirmLabel={t(SCommon.delete)}
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => { act((x) => deleteMeter(x, meterId)); go('/limits', true) }}
        />
      </Page>
    </>
  )
}

/** LocalDate.plusMonths(1), clamped to the month's length. */
function addMonth(ld: LocalDate): LocalDate {
  const ym = ymAdd(ld.slice(0, 7), 1)
  const [y, mo] = ym.split('-').map(Number)
  const len = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return `${ym}-${String(Math.min(Number(ld.slice(8, 10)), len)).padStart(2, '0')}`
}

// ------------------------------------------------------------------ add reading

function AddReading({ meterId }: { meterId: number }) {
  const d = useData()
  const { t, lang } = useT()
  const q = useQuery()
  const draftParam = q.get('draft')
  const [draftId, setDraftId] = useState<string | null>(draftParam)
  useEffect(() => setDraftId(draftParam), [draftParam])
  const meter = meterId > 0 ? d.meters.find((m) => m.id === meterId) : d.meters.find((m) => m.id === d.prefs.selectedMeterId) ?? d.meters[0]
  const readings = meter ? d.readings.filter((r) => r.meterId === meter.id).sort((a, b) => b.takenAt - a.takenAt) : []
  const last = readings[0]
  const previous = last?.reading ?? meter?.cycleStartReading ?? null
  const since = last ? (nowLdt() - last.takenAt) / 86_400_000 : meter?.cycleStartDate ? daysBetween(meter.cycleStartDate, todayLd()) : null

  const { draft, status, progress } = useDraftOcr(draftId)
  const [result, setResult] = useState<MeterReadResult | null>(null)
  const [provenance, setProvenance] = useState<Provenance | null>(null)
  const [text, setText] = useState('')
  const [date, setDate] = useState<LocalDate>(todayLd())
  const [reading, setReading] = useState(false)

  useEffect(() => {
    if (!draft || status !== 'ready') return
    let alive = true
    setReading(true)
    const params: Record<string, string> = {}
    if (previous != null) params.previousReading = String(Math.trunc(previous))
    if (since != null) params.daysSincePrevious = String(since)
    if (meter) params.meterDigits = String(meter.meterDigits)
    void router.run('meter_read', { ocr: draft.ocr, images: draft.images, text: draft.text, params }).then((r) => {
      if (!alive) return
      setResult(r.value)
      setProvenance(isSample(draft) ? 'DEMO' : provenanceOf(r.source))
      setText(r.value?.reading != null ? String(Math.trunc(r.value.reading)) : '')
      setReading(false)
    })
    return () => { alive = false }
  }, [draft, status]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!meter) {
    return (
      <>
        <TopBar title={t(SLimits.readingTitle)} backTo="/limits" />
        <Page>
          <div className="banner warn"><Icon name="warning" /><span>{t(SLimits.noMeterYet)}</span></div>
          <Button onClick={() => go('/limits/setup', true)}>{t(SLimits.setupTitle)}</Button>
        </Page>
      </>
    )
  }

  const value = text ? Number(text) : null
  const lower = value != null && previous != null && value < previous
  const unsure = result != null && (result.confidence < 0.8 || result.reading == null)

  const takePhoto = async () => {
    const files = await pickFiles('image/*', { capture: true })
    if (files.length) setDraftId(createFromImages(files.slice(0, 1)).id)
  }

  const save = () => {
    if (value == null || value <= 0) return
    const at = date === todayLd() ? nowLdt() : atTime(date, 20, 0)
    act((x) => addReading(x, meter.id, value, at, provenance ?? 'MANUAL', result?.confidence ?? null))
    if (result?.reading != null) logCorrections('meter_read', provenance ?? '', result.reading === value ? 0 : 1)
    deleteDraft(draftId)
    toast(t(SLimits.readingSaved))
    go('/limits', true)
  }

  return (
    <>
      <TopBar title={t(SLimits.readingTitle)} backTo="/limits" />
      <Page>
        {draft?.images[0] && <PagePreview image={draft.images[0]} />}
        {(status === 'reading' || reading) && <ReadingBox progress={status === 'reading' ? progress : null} />}
        {status === 'failed' && <div className="banner warn"><Icon name="warning" /><span>{t(SWeb.ocrFailed)}</span></div>}
        {provenance && <div><SourceChip source={provenance} /></div>}
        {unsure && <div className="banner warn"><Icon name="warning" /><span>{t(SWeb.notSure)}</span></div>}
        <Field
          label={t(SLimits.readingValue)}
          value={text}
          onChange={(v) => setText(digitsOnly(v, 8))}
          inputMode="numeric"
          dir="ltr"
          uncertain={unsure || lower}
          help={result?.digitsSeen?.trim() ? t(SWeb.digitsSeen, Fmt.ltr(result.digitsSeen, lang)) : undefined}
        />
        {lower && previous != null && <div className="banner warn"><Icon name="warning" /><span>{t(SLimits.lowerThanLast, Fmt.ltr(Fmt.number(previous), lang))}</span></div>}
        {value != null && previous != null && value >= previous && <p style={{ margin: 0 }}>{t(SLimits.since, Fmt.ltr(Fmt.smart(value - previous), lang))}</p>}
        {result && result.candidates.length > 0 && (
          <>
            <div className="small" style={{ fontWeight: 600 }}>{t(SLimits.otherCandidates)}</div>
            <div className="chips">
              {result.candidates.map((c) => (
                <button key={c} type="button" className="chip select num" onClick={() => setText(String(Math.trunc(c)))}>{Fmt.number(Math.trunc(c))}</button>
              ))}
            </div>
          </>
        )}
        <Field label={t(SLimits.takenOn)} type="date" value={date} onChange={(v) => setDate(isLocalDate(v) ? v : todayLd())} />
        {!draft?.images.length && <Button block variant="outline" icon="camera" onClick={() => void takePhoto()}>{t(SLimits.takePhoto)}</Button>}
        <Button block disabled={value == null || value <= 0} onClick={save}>{t(SCommon.save)}</Button>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ history

function MeterHistory({ meterId }: { meterId: number }) {
  const d = useData()
  const { t, lang } = useT()
  const [confirm, setConfirm] = useState<number | null>(null)
  const bundle = bundleFor(d, meterId)
  if (!bundle) return <NotFound />
  const limit = bundle.meter.limitUnits
  const baseline: [number, number] | null = bundle.meter.cycleStartDate && bundle.meter.cycleStartReading != null ? [atTime(bundle.meter.cycleStartDate, 12, 0), bundle.meter.cycleStartReading] : null
  const daily = dailyUsage(bundle.readings.map((r) => ({ at: r.takenAt, value: r.reading, id: r.id })), baseline).slice(-14)
  const allowance = bundle.dashboard.status?.dailyAllowance ?? null
  const months = bundle.usage.slice(-12)
  const over = bundle.usage.filter((u) => u.units > limit)
  return (
    <>
      <TopBar title={t(SLimits.history)} backTo="/limits" />
      <Page>
        <Card>
          <h3>{t(SLimits.dailyUse)}</h3>
          {daily.length === 0 ? (
            <p>{t(SLimits.needReading)}</p>
          ) : (
            <BarChart label={t(SLimits.dailyUse)} limit={allowance} bars={daily.map(([day, v], i) => ({ label: i % 2 === 0 ? Fmt.shortDate(day, lang) : '', value: v, over: allowance != null && v > allowance, title: `${Fmt.shortDate(day, lang)}: ${Fmt.smart(v)}` }))} />
          )}
        </Card>
        <Card>
          <h3>{t(SLimits.monthlyUse)}</h3>
          {months.length === 0 ? (
            <p>{t(SLimits.noHistory)}</p>
          ) : (
            <>
              <BarChart label={t(SLimits.monthlyUse)} limit={limit} bars={months.map((u) => ({ label: Fmt.monthShort(u.month, lang), value: u.units, over: u.units > limit, title: `${Fmt.month(u.month, lang)}: ${u.units}` }))} />
              <h4 style={{ margin: '10px 0 4px' }}>{t(SLimits.monthsOver)}</h4>
              {over.length === 0 ? (
                <p style={{ color: 'var(--safe)', margin: 0 }}>{t(SLimits.noMonthsOver)}</p>
              ) : (
                <div className="kv">
                  {over.map((u) => <SlipRow key={u.month} label={Fmt.month(u.month, lang)} value={Fmt.units(u.units, lang)} over />)}
                </div>
              )}
            </>
          )}
        </Card>
        <h3>{t(SLimits.readings)}</h3>
        <Card>
          <div className="list">
            {[...bundle.readings].sort((a, b) => b.takenAt - a.takenAt).map((r) => (
              <div className="item" key={r.id}>
                <SourceChip source={r.source} isDemo={r.isDemo} />
                <div className="main">
                  <div className="title num">{Fmt.number(r.reading)}</div>
                  <div className="sub">{Fmt.dateTime(r.takenAt, lang)}</div>
                </div>
                <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => setConfirm(r.id)} />
              </div>
            ))}
          </div>
        </Card>
        <ConfirmSheet open={confirm != null} title={t(SLimits.deleteReading)} confirmLabel={t(SCommon.delete)} danger onClose={() => setConfirm(null)} onConfirm={() => confirm != null && act((x) => deleteReading(x, confirm))} />
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ appliances

const applianceName = (type: string): string => type
const applianceTxt = (type: string): Txt => (SAppliance.names as Record<string, Txt>)[type] ?? (SAppliance.names as Record<string, Txt>).OTHER

function Appliances() {
  const d = useData()
  const { t, lang } = useT()
  const [editing, setEditing] = useState<ApplianceRow | null>(null)
  const bundle = selectedBundle(d)
  const list = d.appliances
  const appliances = list.map((a) => ({ id: a.id, type: (a.type in APPLIANCE_TYPES ? a.type : 'OTHER') as ApplianceType, label: a.label, watts: a.watts, quantity: a.quantity, hoursPerDay: a.hoursPerDay }))
  const advice = adviseAppliances(appliances, bundle?.dashboard.status?.dailyRate ?? null, bundle?.dashboard.status?.dailyAllowance ?? null)
  const name = (a: { label: string; type: string }) => a.label.trim() || t(applianceTxt(applianceName(a.type)))
  const max = Math.max(1e-9, ...advice.breakdown.map(([, v]) => v))
  const fresh = (): ApplianceRow => ({ id: 0, type: 'CEILING_FAN', label: '', watts: APPLIANCE_TYPES.CEILING_FAN.defaultWatts, quantity: 1, hoursPerDay: APPLIANCE_TYPES.CEILING_FAN.defaultHours, isDemo: false })
  return (
    <>
      <TopBar title={t(SLimits.appliances)} backTo="/limits" />
      <Page>
        <p style={{ margin: 0 }}>{t(SLimits.appliancesIntro)}</p>
        {appliances.length > 0 && (
          <>
            <Card>
              <h3>{t(SLimits.estimatedPerDay, Fmt.ltr(Fmt.smart(advice.estimatedUnitsPerDay), lang))}</h3>
              <div className="col" style={{ gap: 8, marginTop: 8 }}>
                {advice.breakdown.map(([a, perDay]) => (
                  <div key={a.id} className="mod-LIMITS">
                    <div className="row between"><span style={{ fontWeight: 600 }}>{name(a)}</span><span className="small muted">{t(SLimits.unitsDay, Fmt.smart(perDay))}</span></div>
                    <div className="bar-track" style={{ marginTop: 4 }}><div className="bar-fill" style={{ width: `${(perDay / max) * 100}%`, background: 'var(--limits)' }} /></div>
                  </div>
                ))}
              </div>
            </Card>
            <Card style={{ background: 'color-mix(in srgb, var(--safe) 10%, var(--surface))' }}>
              <h3>{advice.neededSavingPerDay > 0 ? t(SLimits.needSaving, Fmt.ltr(Fmt.smart(advice.neededSavingPerDay), lang)) : t(SLimits.easyCuts)}</h3>
              <ul style={{ margin: '6px 0 0', paddingInlineStart: 20 }}>
                {advice.suggestions.map((c) => (
                  <li key={c.applianceId} style={{ marginTop: 6 }}>{t(SLimits.cutLine, name(c), Fmt.hours(c.reduceHours, lang), Fmt.ltr(Fmt.smart(c.unitsSavedPerDay), lang))}</li>
                ))}
                {appliances.some((a) => a.type.startsWith('AC')) && <li style={{ marginTop: 6 }}>{t(SLimits.inverterTip)}</li>}
              </ul>
            </Card>
          </>
        )}
        <Card>
          <div className="list">
            {list.map((a) => (
              <div className="item" key={a.id}>
                <div className="main">
                  <div className="title">{name(a)} {a.isDemo && <DemoChip />}</div>
                  <div className="sub"><span className="num">{`${a.quantity} × ${a.watts} W`}</span> · {Fmt.hours(a.hoursPerDay, lang)} · {t(SCommon.approximate)}</div>
                </div>
                <IconButton icon="edit" label={t(SCommon.edit)} onClick={() => setEditing(a)} />
                <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => act((x) => { x.appliances = x.appliances.filter((k) => k.id !== a.id) })} />
              </div>
            ))}
          </div>
        </Card>
        <button type="button" className="btn fab" onClick={() => setEditing(fresh())}><Icon name="add" /> {t(SLimits.addAppliance)}</button>
        {editing && <ApplianceSheet initial={editing} onClose={() => setEditing(null)} />}
      </Page>
    </>
  )
}

function ApplianceSheet({ initial, onClose }: { initial: ApplianceRow; onClose: () => void }) {
  const { t } = useT()
  const [type, setType] = useState(initial.type)
  const [watts, setWatts] = useState(String(initial.watts))
  const [qty, setQty] = useState(String(initial.quantity))
  const [hours, setHours] = useState(Fmt.smart(initial.hoursPerDay))
  const save = () => {
    const row: ApplianceRow = {
      ...initial,
      type,
      label: '',
      watts: Math.min(10_000, Math.max(1, parseInt(watts, 10) || 100)),
      quantity: Math.min(50, Math.max(1, parseInt(qty, 10) || 1)),
      hoursPerDay: Math.min(24, Math.max(0, parseFloat(hours) || 1)),
    }
    act((x) => {
      if (row.id === 0) x.appliances.push({ ...row, id: newId(x) })
      else x.appliances = x.appliances.map((a) => (a.id === row.id ? row : a))
    })
    onClose()
  }
  return (
    <Sheet open onClose={onClose} title={t(SLimits.addAppliance)}>
      <div className="chips" style={{ maxHeight: 200, overflow: 'auto' }}>
        {(Object.keys(APPLIANCE_TYPES) as ApplianceType[]).map((k) => (
          <button
            key={k}
            type="button"
            className="chip select"
            aria-pressed={type === k}
            onClick={() => { setType(k); setWatts(String(APPLIANCE_TYPES[k].defaultWatts)); setHours(Fmt.smart(APPLIANCE_TYPES[k].defaultHours)) }}
          >
            {t(applianceTxt(k))}
          </button>
        ))}
      </div>
      <div className="col" style={{ marginTop: 10 }}>
        <Field label={t(SLimits.watts)} value={watts} onChange={(v) => setWatts(digitsOnly(v, 5))} inputMode="numeric" dir="ltr" />
        <Field label={t(SLimits.quantity)} value={qty} onChange={(v) => setQty(digitsOnly(v, 2))} inputMode="numeric" dir="ltr" />
        <Field label={t(SLimits.hoursPerDay)} value={hours} onChange={(v) => setHours(decimalOnly(v, 4))} inputMode="decimal" dir="ltr" />
      </div>
      <div className="btnrow">
        <Button variant="text" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button onClick={save}>{t(SCommon.save)}</Button>
      </div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ calibrate

function Calibrate({ meterId }: { meterId: number }) {
  const d = useData()
  const { t } = useT()
  const meter = d.meters.find((m) => m.id === meterId)
  const [units, setUnits] = useState('')
  const [payable, setPayable] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  if (!meter) return <NotFound />
  const save = () => {
    const category = (['LIFELINE', 'PROTECTED', 'NON_PROTECTED'] as ConsumerCategory[]).find((c) => c === meter.categoryOverride) ?? 'PROTECTED'
    const mode = (['INCREMENTAL', 'SINGLE_SLAB'] as BillingMode[]).find((x) => x === meter.billingModeOverride) ?? null
    const m = tariff.calibrate(parseInt(units, 10) || 0, category, parseFloat(payable) || 0, mode)
    setBad(m == null)
    if (m != null) {
      act((x) => { const k = x.meters.find((y) => y.id === meterId); if (k) k.calibrationMultiplier = m })
      const msg = t(SLimits.calibrationDone, Fmt.number(m, 2))
      setResult(msg)
      toast(msg)
    } else setResult(null)
  }
  return (
    <>
      <TopBar title={t(SLimits.calibrateTitle)} backTo="/limits" />
      <Page>
        <p style={{ margin: 0 }}>{t(SLimits.calibrateIntro)}</p>
        <Field label={t(SLimits.billUnits)} value={units} onChange={(v) => setUnits(digitsOnly(v, 5))} inputMode="numeric" dir="ltr" />
        <Field label={t(SLimits.billPayable)} value={payable} onChange={(v) => setPayable(decimalOnly(v, 9))} inputMode="decimal" dir="ltr" />
        {bad && <div className="banner warn"><Icon name="warning" /><span>{t(SLimits.calibrationBad)}</span></div>}
        {result && <div className="banner info"><Icon name="check" /><span>{result}</span></div>}
        <Button block onClick={save}>{t(SCommon.save)}</Button>
        {meter.calibrationMultiplier != null && (
          <Button variant="text" onClick={() => { act((x) => { const k = x.meters.find((y) => y.id === meterId); if (k) k.calibrationMultiplier = null }); setResult(null) }}>{t(SLimits.clearCalibration)}</Button>
        )}
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ custom limits

function LimitStatusView({ status, unit }: { status: LimitStatus; unit: string }) {
  const { t, lang } = useT()
  return (
    <div>
      <div className="row">
        <span className="grow num" style={{ fontWeight: 650, color: riskColor(status.risk) }}>{`${Fmt.smart(status.usedSoFar)} / ${Fmt.smart(status.limit)} ${unit}`}</span>
        <RiskPill risk={status.risk} />
      </div>
      <div style={{ marginTop: 6 }}>
        <LimitBar fraction={status.limit > 0 ? status.usedSoFar / status.limit : 0} projected={status.projectedAtPeriodEnd != null && status.limit > 0 ? status.projectedAtPeriodEnd / status.limit : null} risk={status.risk} />
      </div>
      {status.dailyAllowance != null && <div className="small" style={{ marginTop: 4 }}>{t(SLimits.dailyAllowance)}: {Fmt.ltr(Fmt.smart(status.dailyAllowance), lang)} {unit}</div>}
    </div>
  )
}

function CustomLimits() {
  const d = useData()
  const { t } = useT()
  const [creating, setCreating] = useState(false)
  const list = useMemo(() => d.customLimits.map((l) => ({ limit: l, status: customStatus(l, entriesFor(d, l.id)) })), [d])
  return (
    <>
      <TopBar title={t(SLimits.customTitle)} backTo="/limits" />
      <Page>
        <p style={{ margin: 0 }}>{t(SLimits.customIntro)}</p>
        {list.length === 0 && <Empty icon="tune" title={t(SLimits.customTitle)} body={t(SLimits.customIntro)} />}
        {list.map(({ limit, status }) => (
          <Card key={limit.id} onClick={() => go(`/limits/custom/${limit.id}`)}>
            <div className="row">
              <h3 className="grow">{limit.name}</h3>
              {limit.isDemo && <DemoChip />}
            </div>
            <div style={{ marginTop: 6 }}><LimitStatusView status={status} unit={limit.unit} /></div>
          </Card>
        ))}
        <button type="button" className="btn fab" onClick={() => setCreating(true)}><Icon name="add" /> {t(SLimits.newLimit)}</button>
        {creating && <CreateLimitSheet onClose={() => setCreating(false)} />}
      </Page>
    </>
  )
}

function CreateLimitSheet({ onClose }: { onClose: () => void }) {
  const { t } = useT()
  const [name, setName] = useState('')
  const [unit, setUnit] = useState('')
  const [limit, setLimit] = useState('')
  const [days, setDays] = useState('30')
  const [mode, setMode] = useState<CustomLimit['mode']>('ADDITIVE_AMOUNT')
  const ok = name.trim() !== '' && (parseFloat(limit) || 0) > 0
  const create = () => {
    act((x) =>
      x.customLimits.push({
        id: newId(x),
        name: name.trim(),
        unit: unit.trim(),
        limitValue: parseFloat(limit),
        buffer: 0,
        mode,
        periodStart: todayLd(),
        periodDays: Math.min(366, Math.max(1, parseInt(days, 10) || 30)),
        baseline: null,
        isDemo: false,
        createdAt: nowLdt(),
      }),
    )
    onClose()
  }
  return (
    <Sheet open onClose={onClose} title={t(SLimits.newLimit)}>
      <div className="col">
        <Field label={t(SLimits.limitName)} value={name} onChange={(v) => setName(v.slice(0, 30))} />
        <Field label={t(SLimits.unitName)} value={unit} onChange={(v) => setUnit(v.slice(0, 10))} />
        <Field label={t(SLimits.limitValue)} value={limit} onChange={(v) => setLimit(decimalOnly(v, 8))} inputMode="decimal" dir="ltr" />
        <Field label={t(SLimits.periodDays)} value={days} onChange={(v) => setDays(digitsOnly(v, 3))} inputMode="numeric" dir="ltr" />
        <div className="chips">
          <button type="button" className="chip select" aria-pressed={mode === 'ADDITIVE_AMOUNT'} onClick={() => setMode('ADDITIVE_AMOUNT')}>{t(SLimits.modeAmount)}</button>
          <button type="button" className="chip select" aria-pressed={mode === 'CUMULATIVE_READING'} onClick={() => setMode('CUMULATIVE_READING')}>{t(SLimits.modeReading)}</button>
        </div>
      </div>
      <div className="btnrow">
        <Button variant="text" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button disabled={!ok} onClick={create}>{t(SCommon.save)}</Button>
      </div>
    </Sheet>
  )
}

function CustomLimitDetail({ id }: { id: number }) {
  const d = useData()
  const { t, lang } = useT()
  const [adding, setAdding] = useState(false)
  const [v, setV] = useState('')
  const limit = d.customLimits.find((l) => l.id === id)
  if (!limit) return <NotFound />
  const entries = entriesFor(d, id)
  const status = customStatus(limit, entries)
  return (
    <>
      <TopBar
        title={limit.name}
        backTo="/limits/custom"
        actions={<IconButton icon="delete" label={t(SCommon.delete)} onClick={() => { act((x) => deleteCustomLimit(x, id)); go('/limits/custom', true) }} />}
      />
      <Page>
        <Card><LimitStatusView status={status} unit={limit.unit} /></Card>
        {status.risk !== 'SAFE' && <div className="banner warn"><Icon name="warning" /><span>{t(status.risk === 'WATCH' ? SLimits.riskWatch : status.risk === 'DANGER' ? SLimits.riskDanger : SLimits.riskCrossed)}</span></div>}
        <Card>
          <div className="list">
            {[...entries].sort((a, b) => b.at - a.at).map((e) => (
              <div className="item" key={e.id}>
                <div className="main">
                  <div className="title num">{`${Fmt.smart(e.value)} ${limit.unit}`}</div>
                  <div className="sub">{Fmt.dateTime(e.at, lang)}</div>
                </div>
                <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => act((x) => { x.customEntries = x.customEntries.filter((k) => k.id !== e.id) })} />
              </div>
            ))}
          </div>
        </Card>
        <button type="button" className="btn fab" onClick={() => { setV(''); setAdding(true) }}><Icon name="add" /> {t(SLimits.addEntry)}</button>
        <Sheet open={adding} onClose={() => setAdding(false)} title={t(SLimits.addEntry)}>
          <Field label={t(SLimits.entryValue)} value={v} onChange={(x) => setV(decimalOnly(x, 10))} inputMode="decimal" dir="ltr" autoFocus />
          <div className="btnrow">
            <Button variant="text" onClick={() => setAdding(false)}>{t(SCommon.cancel)}</Button>
            <Button disabled={!(parseFloat(v) >= 0)} onClick={() => { act((x) => addCustomEntry(x, id, parseFloat(v), null)); setAdding(false) }}>{t(SCommon.save)}</Button>
          </div>
        </Sheet>
      </Page>
    </>
  )
}

