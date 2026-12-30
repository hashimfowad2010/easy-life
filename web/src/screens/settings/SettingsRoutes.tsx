// Settings and its pages (port of SettingsScreen.kt, SettingsPages.kt and ImpactScreens.kt).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import tariffJson from '@app-assets/config/tariffs.json'
import { geminiAvailableInBuild } from '../../app/ai'
import { downloadText, fileStamp, pickFiles } from '../../app/files'
import { enrolLock, lockSupported, passBudgetLock } from '../../app/lock'
import { useInstall } from '../../app/pwa'
import { submitFeedback } from '../../app/sync'
import { firebaseConfigured } from '../../cloud/firebase'
import { geminiDailyLimit } from '../../core/ai/router'
import { buildImpact, impactCsv } from '../../core/impact'
import { ldtDate, nowLdt, todayLd } from '../../core/time'
import { translatorState, type TranslatorState } from '../../core/translate'
import { clearDemo, loadDemo } from '../../data/demo'
import { act, deleteEverything, exportJson, importJson, useData } from '../../data/store'
import { MODULES, type Palette, type TextSize, type ThemeMode } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { SAccount, SAiConsent, SBills, SCommon, SImpact, SPrivacy, SSettings } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import type { Txt } from '../../i18n/txt'
import { Button, Card, ConfirmSheet, Field, Page, Sheet, Toggle, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon, type IconName } from '../../ui/icons'
import { go } from '../../ui/router'
import { HBar, MODULE_INFO, ModuleIcon } from '../../ui/shared'
import { paletteSwatch } from '../../ui/theme'
import { PAKISTAN_CITIES } from '../Onboarding'
import { NotFound } from '../../App'
import { Account } from './Account'
import { DevTools } from './DevTools'

export default function SettingsRoutes({ seg }: { seg: string[] }) {
  switch (seg[0]) {
    case undefined:
      return <SettingsHome />
    case 'account':
      return <Account />
    case 'ai':
      return <SmartAi />
    case 'privacy':
      return <Privacy />
    case 'notifications':
      return <Notifications />
    case 'impact':
      return <ImpactReport />
    case 'feedback':
      return <Feedback />
    case 'dev':
      return <DevTools seg={seg.slice(1)} />
    default:
      return <NotFound />
  }
}

// ------------------------------------------------------------------ building blocks

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="small" style={{ color: 'var(--primary)', margin: '8px 4px 6px', fontWeight: 650 }}>{title}</h2>
      <div className="card" style={{ padding: '4px 14px' }}>
        <div className="list">{children}</div>
      </div>
    </section>
  )
}

function Row({ icon, title, sub, trailing, onClick }: { icon?: IconName; title: ReactNode; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      {icon && <span className="icon-bubble" style={{ width: 38, height: 38 }}><Icon name={icon} size={20} /></span>}
      <span className="main">
        <span className="title" style={{ display: 'block' }}>{title}</span>
        {sub && <span className="sub" style={{ display: 'block' }}>{sub}</span>}
      </span>
      {trailing}
      {onClick && !trailing && <Icon name="chevron" size={20} />}
    </>
  )
  return onClick ? (
    <button type="button" className="item" onClick={onClick}>{inner}</button>
  ) : (
    <div className="item">{inner}</div>
  )
}

function SwitchRow({ icon, title, sub, checked, onChange, disabled }: { icon?: IconName; title: ReactNode; sub?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="item">
      {icon && <span className="icon-bubble" style={{ width: 38, height: 38 }}><Icon name={icon} size={20} /></span>}
      <span className="main" style={{ display: 'block' }}>
        <Toggle label={title} sub={sub} checked={checked} onChange={onChange} disabled={disabled} />
      </span>
    </div>
  )
}

function Choice<V extends string>({ value, options, onChange, label }: { value: V; options: [V, ReactNode][]; onChange: (v: V) => void; label: string }) {
  return (
    <div className="chips" role="radiogroup" aria-label={label} style={{ padding: '4px 0 8px' }}>
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} aria-pressed={v === value} className="chip select" onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  )
}

const PALETTES: [Palette, Txt][] = [
  ['TEAL', SSettings.paletteTeal],
  ['BLUE', SSettings.paletteBlue],
  ['GREEN', SSettings.paletteGreen],
  ['PURPLE', SSettings.palettePurple],
  ['ORANGE', SSettings.paletteOrange],
  ['ROSE', SSettings.paletteRose],
]

// ------------------------------------------------------------------ home

function SettingsHome() {
  const d = useData()
  const p = d.prefs
  const { t, lang } = useT()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editCity, setEditCity] = useState(false)
  const [taps, setTaps] = useState(0)
  const [lockOk, setLockOk] = useState<boolean | null>(null)
  const install = useInstall()
  useEffect(() => { void lockSupported().then(setLockOk) }, [])

  const set = (fn: (x: typeof p) => void) => act((x) => fn(x.prefs))

  const tapVersion = () => {
    if (p.devToolsUnlocked) return
    const n = taps + 1
    setTaps(n)
    const left = 7 - n
    if (left <= 0) {
      set((x) => { x.devToolsUnlocked = true })
      toast(t(SSettings.devToolsUnlocked))
    } else if (left <= 3) toast(t(SSettings.tapsToDev, left))
  }

  const setBudgetLock = async (on: boolean) => {
    if (!on) {
      if (!(await passBudgetLock(p))) return
      set((x) => { x.budgetLock = false; x.budgetLockCredential = null })
      return
    }
    const id = await enrolLock(lang)
    if (id) set((x) => { x.budgetLock = true; x.budgetLockCredential = id })
  }

  const exportAll = async () => {
    if (!(await passBudgetLock(p))) return
    downloadText(`easy-life-data-${fileStamp()}.json`, exportJson(), 'application/json')
    toast(t(SSettings.exported))
  }

  const restore = async () => {
    const [file] = await pickFiles('application/json,.json')
    if (!file) return
    const ok = importJson(await file.text())
    toast(t(ok ? SWeb.importDone : SWeb.importBad))
  }

  return (
    <Page>
      <h1>{t(SSettings.title)}</h1>

      <Group title={t(SSettings.theme)}>
        <div className="item" style={{ display: 'block' }}>
          <div className="title">{t(SSettings.language)}</div>
          <Choice
            label={t(SSettings.language)}
            value={lang}
            onChange={(v) => set((x) => { x.language = v })}
            options={[['ur', <span key="ur" lang="ur" style={{ fontFamily: 'var(--font-urdu)' }}>اردو</span>], ['en', <span key="en" lang="en">English</span>]]}
          />
          {lang === 'ur' && (
            <>
              <div className="title">{t(SSettings.fontStyle)}</div>
              <Choice label={t(SSettings.fontStyle)} value={p.urduFont} onChange={(v) => set((x) => { x.urduFont = v })} options={[['NASTALIQ', t(SSettings.nastaliq)], ['NASKH', t(SSettings.naskh)]]} />
            </>
          )}
          <div className="title">{t(SSettings.themeMode)}</div>
          <Choice<ThemeMode>
            label={t(SSettings.themeMode)}
            value={p.themeMode}
            onChange={(v) => set((x) => { x.themeMode = v })}
            options={[['SYSTEM', t(SWeb.themeSystem)], ['LIGHT', t(SSettings.themeLight)], ['DARK', t(SSettings.themeDark)]]}
          />
          <div className="title">{t(SSettings.colour)}</div>
          <div className="row wrap" role="radiogroup" aria-label={t(SSettings.colour)} style={{ gap: 12, padding: '6px 0 10px' }}>
            {PALETTES.map(([pal, label]) => (
              <button
                key={pal}
                type="button"
                role="radio"
                aria-checked={p.palette === pal}
                aria-label={t(SSettings.colourOf, t(label))}
                title={t(label)}
                className="swatch"
                onClick={() => set((x) => { x.palette = pal })}
                style={{ background: paletteSwatch(pal), outline: p.palette === pal ? '3px solid var(--on-surface)' : undefined, outlineOffset: 2 }}
              >
                {p.palette === pal && <Icon name="check" size={20} />}
              </button>
            ))}
          </div>
          <div className="title">{t(SSettings.textSize)}</div>
          <Choice<TextSize>
            label={t(SSettings.textSize)}
            value={p.textSize}
            onChange={(v) => set((x) => { x.textSize = v })}
            options={[['NORMAL', t(SSettings.textNormal)], ['LARGE', t(SSettings.textLarge)], ['LARGER', t(SSettings.textLarger)]]}
          />
          <div className="small muted" style={{ paddingBottom: 8 }}>{t(SWeb.textSizeNote)}</div>
        </div>
      </Group>

      <Group title={t(SSettings.modules)}>
        <div className="item"><span className="muted small">{t(SSettings.modulesNote)}</span></div>
        {MODULES.map((m) => (
          <div className="item" key={m}>
            <ModuleIcon module={m} size={38} />
            <span className="main" style={{ display: 'block' }}>
              <Toggle
                label={t(MODULE_INFO[m].title)}
                sub={t(MODULE_INFO[m].desc)}
                checked={p.enabledModules.includes(m)}
                onChange={(on) => set((x) => { x.enabledModules = MODULES.filter((k) => (k === m ? on : x.enabledModules.includes(k))) })}
              />
            </span>
          </div>
        ))}
      </Group>

      <Group title={t(SSettings.aiAndAlerts)}>
        <Row icon="sparkle" title={t(SSettings.smartAi)} sub={p.smartAiEnabled ? t(SAiConsent.statusOn) : t(SWeb.aiStatusOff)} onClick={() => go('/settings/ai')} />
        <TranslatorRow />
        <Row icon="bell" title={t(SSettings.notifications)} onClick={() => go('/settings/notifications')} />
        <SwitchRow
          icon="lock"
          title={t(SWeb.budgetLockWeb)}
          sub={lockOk === false ? t(SWeb.lockUnsupported) : t(SWeb.budgetLockWebNote)}
          checked={p.budgetLock}
          disabled={lockOk === false && !p.budgetLock}
          onChange={(v) => void setBudgetLock(v)}
        />
        <Row icon="store" title={t(SWeb.cityTitle)} trailing={<span className="muted small en">{p.city + (p.pilotCode ? ` · ${p.pilotCode}` : '')}</span>} onClick={() => setEditCity(true)} />
      </Group>

      <Group title={t(SAccount.title)}>
        <Row icon="lock" title={t(SAccount.title)} sub={t(SAccount.rowOff)} onClick={() => go('/settings/account')} />
      </Group>

      <Group title={t(SSettings.dataSection)}>
        <Row icon="upload" title={t(SWeb.exportFile)} sub={t(SWeb.exportDataNote)} onClick={() => void exportAll()} />
        <Row icon="download" title={t(SWeb.importBackup)} sub={t(SWeb.importBackupNote)} onClick={() => void restore()} />
        <Row icon="delete" title={t(SSettings.deleteData)} onClick={() => setConfirmDelete(true)} />
        <Row icon="shield" title={t(SSettings.privacy)} sub={t(SWeb.encryptedNote)} onClick={() => go('/settings/privacy')} />
      </Group>

      <Group title={t(SSettings.impactSection)}>
        <SwitchRow icon="chart" title={t(SSettings.impactOptIn)} checked={p.impactOptIn} onChange={(v) => set((x) => { x.impactOptIn = v; x.impactOptInAt = v ? nowLdt() : null })} />
        <SwitchRow icon="flask" title={t(SSettings.demoMode)} sub={t(SSettings.demoModeNote)} checked={p.demoMode} onChange={(v) => act((x) => (v ? loadDemo(x) : clearDemo(x)))} />
        <Row icon="chart" title={t(SSettings.impactReport)} onClick={() => go('/settings/impact')} />
        <Row icon="feedback" title={t(SSettings.feedback)} onClick={() => go('/settings/feedback')} />
      </Group>

      <Group title={t(SSettings.about)}>
        <Row icon="info" title={t(SSettings.version)} sub={<span className="en">{`${__APP_VERSION__} · ${__BUILD_TIME__.slice(0, 10)}`}</span>} onClick={tapVersion} trailing={<span />} />
        <Row icon="bolt" title={t(SSettings.tariffData)} sub={<span className="en">{`${t(SSettings.tariffUpdated, tariffJson.updated_on)} · ${tariffJson.version}`}</span>} />
        {install.installed ? (
          <Row icon="device" title={t(SWeb.installed)} />
        ) : install.canInstall ? (
          <Row icon="download" title={t(SWeb.installTitle)} sub={t(SWeb.installBody)} onClick={() => void install.install()} />
        ) : install.ios ? (
          <Row icon="download" title={t(SWeb.installTitle)} sub={t(SWeb.iosInstall)} />
        ) : null}
        <Row
          icon="open"
          title={t(SWeb.sourceCode)}
          sub={t(SWeb.androidAppNote)}
          onClick={() => window.open('https://github.com/hashimfowad2010/easy-life/releases/latest', '_blank', 'noopener,noreferrer')}
        />
        {!firebaseConfigured && <div className="item"><span className="small muted">{t(SSettings.firebaseOff)}</span></div>}
        {p.devToolsUnlocked && <Row icon="tune" title={t(SSettings.devTools)} onClick={() => go('/settings/dev')} />}
      </Group>

      <ConfirmSheet
        open={confirmDelete}
        title={t(SSettings.deleteConfirmTitle)}
        body={t(SWeb.deleteConfirmBody)}
        confirmLabel={t(SCommon.delete)}
        danger
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void deleteEverything().then(() => { toast(t(SSettings.deleted)); go('/today', true) })}
      />
      <CitySheet open={editCity} onClose={() => setEditCity(false)} />
    </Page>
  )
}

function CitySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const d = useData()
  const { t } = useT()
  const [city, setCity] = useState(d.prefs.city)
  const [pilot, setPilot] = useState(d.prefs.pilotCode ?? '')
  useEffect(() => {
    if (open) {
      setCity(d.prefs.city)
      setPilot(d.prefs.pilotCode ?? '')
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet open={open} onClose={onClose} title={t(SSettings.city)}>
      <div className="chips">
        {PAKISTAN_CITIES.map((c) => (
          <button key={c} type="button" className="chip select en" aria-pressed={city === c} onClick={() => setCity(c)}>{c}</button>
        ))}
      </div>
      <div style={{ marginTop: 12 }}>
        <Field label={t(SSettings.pilot)} value={pilot} onChange={(v) => setPilot(v.slice(0, 20))} dir="ltr" maxLength={20} />
      </div>
      <div className="btnrow">
        <Button variant="text" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button onClick={() => { act((x) => { x.prefs.city = city; x.prefs.pilotCode = pilot.trim() || null }); onClose() }}>{t(SCommon.save)}</Button>
      </div>
    </Sheet>
  )
}

/** On the web the "offline Urdu model" is the browser's own translator, when it has one. */
function TranslatorRow() {
  const { t } = useT()
  const [state, setState] = useState<TranslatorState | null>(null)
  useEffect(() => { void translatorState('en', 'ur').then(setState).catch(() => setState('unsupported')) }, [])
  if (state == null) return null
  return (
    <Row
      icon="translate"
      title={t(SWeb.translatorTitle)}
      sub={t(state === 'ready' ? SWeb.translatorReady : state === 'needs_download' ? SWeb.translatorNeedsDownload : SWeb.translatorNone)}
    />
  )
}

// ------------------------------------------------------------------ Smart AI

function SmartAi() {
  const d = useData()
  const p = d.prefs
  const { t, lang } = useT()
  const used = p.geminiDay === todayLd() ? p.geminiCount : 0
  const set = (fn: (x: typeof p) => void) => act((x) => fn(x.prefs))
  return (
    <>
      <TopBar title={t(SAiConsent.title)} backTo="/settings" />
      <Page>
        <p style={{ fontSize: '1.05rem', margin: 0 }}>{t(SWeb.aiIntro)}</p>
        <Card className="tonal">
          <h3>{t(SAiConsent.whatIsSent)}</h3>
          <p style={{ margin: '6px 0 0' }}>{t(SWeb.aiWhatIsSent)}</p>
        </Card>
        <p style={{ margin: 0 }}>{t(SWeb.aiAlwaysLabelled)}</p>
        <p style={{ margin: 0 }}>{t(SWeb.aiOfflineAlways)}</p>
        {!geminiAvailableInBuild ? (
          <div className="banner info">
            <Icon name="sparkle" />
            <span>{t(firebaseConfigured ? SWeb.smartAiOffNow : SWeb.smartAiNoFirebase)}</span>
          </div>
        ) : (
          <Card>
            <h3>{t(SAiConsent.geminiTitle)}</h3>
            <p>{t(SWeb.aiGeminiBody, geminiDailyLimit)}</p>
            {p.geminiConsentAt == null ? (
              <Button block onClick={() => set((x) => { x.geminiConsentAt = nowLdt(); x.smartAiEnabled = true })}>{t(SAiConsent.agreeAdult)}</Button>
            ) : (
              <>
                <p className="small muted" style={{ margin: 0 }}>{t(SAiConsent.consentGiven, Fmt.date(ldtDate(p.geminiConsentAt), lang))}</p>
                <p className="small muted" style={{ margin: 0 }}>{t(SWeb.aiUsedToday, used, geminiDailyLimit)}</p>
                <Button variant="text" onClick={() => set((x) => { x.geminiConsentAt = null; x.smartAiEnabled = false })}>{t(SAiConsent.withdraw)}</Button>
              </>
            )}
          </Card>
        )}
        <Card>
          <Toggle
            label={t(SSettings.smartAi)}
            sub={p.smartAiEnabled ? t(SAiConsent.statusOn) : t(SWeb.aiStatusOff)}
            checked={p.smartAiEnabled}
            disabled={!geminiAvailableInBuild || p.geminiConsentAt == null}
            onChange={(v) => set((x) => { x.smartAiEnabled = v })}
          />
        </Card>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ privacy

function Privacy() {
  const { t } = useT()
  // The app's points, with the three that talk about "this phone" reworded for the browser.
  const points = SPrivacy.points.map((pair, i) => (i === 0 ? SWeb.privacyStays : i === 3 ? SWeb.privacyPhotos : i === 4 ? SWeb.privacySmartAi : pair))
  return (
    <>
      <TopBar title={t(SPrivacy.title)} backTo="/settings" />
      <Page>
        {points.map(([title, body], i) => (
          <Card key={i}>
            <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
              <span className="icon-bubble"><Icon name={i === 1 ? 'lock' : i === 3 ? 'image' : i === 4 ? 'sparkle' : i === 7 ? 'tune' : 'shield'} /></span>
              <div>
                <h3>{t(title)}</h3>
                <p style={{ margin: '4px 0 0' }}>{t(body)}</p>
              </div>
            </div>
          </Card>
        ))}
        <p className="small muted">{t(SWeb.encryptedNote)}</p>
        <p className="small muted">{t(SPrivacy.notAdvice)}</p>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ notifications

function Notifications() {
  const d = useData()
  const p = d.prefs
  const { t } = useT()
  const supported = typeof Notification !== 'undefined'
  const [perm, setPerm] = useState(supported ? Notification.permission : 'denied')
  const set = (fn: (x: typeof p) => void) => act((x) => fn(x.prefs))
  const quiet: [number, number][] = [[22, 7], [21, 8], [23, 6], [0, 0]]
  const hh = (h: number) => `${String(h).padStart(2, '0')}:00`
  return (
    <>
      <TopBar title={t(SSettings.notifications)} backTo="/settings" />
      <Page>
        <div className="banner info">
          <Icon name="info" />
          <span>{t(SWeb.alertsWeb)}</span>
        </div>
        {!supported ? (
          <div className="banner warn"><Icon name="warning" /><span>{t(SWeb.notificationsUnsupported)}</span></div>
        ) : perm === 'granted' ? (
          <div className="banner info"><Icon name="check" /><span>{t(SWeb.notificationsOn)}</span></div>
        ) : perm === 'denied' ? (
          <div className="banner warn"><Icon name="warning" /><span>{t(SWeb.notificationsBlocked)}</span></div>
        ) : (
          <div className="banner warn">
            <Icon name="bell" />
            <span className="grow">{t(SBills.notificationsAsk)}</span>
            <button className="btn text small" onClick={() => void Notification.requestPermission().then(setPerm)}>{t(SBills.allow)}</button>
          </div>
        )}
        <Card>
          <div className="list">
            <SwitchRow title={t(SSettings.notifyLimits)} checked={p.notifyLimits} onChange={(v) => set((x) => { x.notifyLimits = v })} />
            <SwitchRow title={t(SSettings.notifyBills)} checked={p.notifyBills} onChange={(v) => set((x) => { x.notifyBills = v })} />
            <SwitchRow title={t(SSettings.notifyBudget)} checked={p.notifyBudget} onChange={(v) => set((x) => { x.notifyBudget = v })} />
            <SwitchRow title={t(SSettings.notifyMeter)} checked={p.notifyMeterPhoto} onChange={(v) => set((x) => { x.notifyMeterPhoto = v })} />
          </div>
        </Card>
        <Card>
          <h3>{t(SSettings.quietHours)}</h3>
          <p className="muted small">{p.quietStartHour === p.quietEndHour ? t(SWeb.quietOff) : t(SSettings.quietHoursValue, hh(p.quietStartHour), hh(p.quietEndHour))}</p>
          <div className="chips">
            {quiet.map(([a, b]) => (
              <button
                key={`${a}-${b}`}
                type="button"
                className="chip select num"
                aria-pressed={p.quietStartHour === a && p.quietEndHour === b}
                onClick={() => set((x) => { x.quietStartHour = a; x.quietEndHour = b })}
              >
                {a === b ? t(SCommon.off) : `${hh(a)}–${hh(b)}`}
              </button>
            ))}
          </div>
        </Card>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ impact report

const moduleLabel = (m: string): Txt =>
  m === 'limits' ? SImpact.moduleLimits : m === 'bills' ? SImpact.moduleBills : m === 'budget' ? SImpact.moduleBudget : m === 'urdu' ? SImpact.moduleUrdu : m === 'shopping' ? SImpact.moduleShopping : m === 'scan' ? SImpact.moduleScan : SImpact.moduleOther

const sourceLabel = (s: string): Txt =>
  s === 'on_device' ? SWeb.sourceOnDevice : s === 'gemini_free' ? SImpact.sourceGemini : s === 'claude' ? SImpact.sourceClaude : s === 'demo' ? SImpact.sourceDemo : { en: s, ur: s }

function ImpactReport() {
  const d = useData()
  const { t, lang } = useT()
  const s = useMemo(() => buildImpact(d.impact.map((e) => ({ event: e.event, module: e.module, value: e.value, detail: e.detail, at: e.createdAt })), d.prefs.pilotCode, nowLdt()), [d.impact, d.prefs.pilotCode])
  const h = s.highlights
  const tiles: [Txt, string][] = [
    [SImpact.warnings, Fmt.number(h.warnings)],
    [SImpact.actionsAfter, Fmt.number(h.actionsAfterWarning)],
    [SImpact.cyclesUnder, Fmt.number(h.cyclesUnderAfterWarning)],
    [SImpact.paidOnTime, Fmt.number(h.billsPaidOnTime)],
    [SImpact.lateFees, Fmt.rupees(h.lateFeesAvoidedRs, lang)],
    [SImpact.docs, Fmt.number(h.documents)],
    [SImpact.comparisons, Fmt.number(h.comparisons)],
    [SImpact.shopSavings, Fmt.rupees(h.shoppingSavingsRs, lang)],
    [SImpact.excluded, Fmt.number(h.transactionsExcluded)],
    [SImpact.feedbackCount, Fmt.number(h.feedbackCount)],
    [SImpact.avgRating, h.averageRating != null ? Fmt.smart(h.averageRating) : '—'],
  ]
  const maxModule = Math.max(1, ...s.moduleActivity.map(([, n]) => n))
  const maxSource = Math.max(1, ...s.sources.map((x) => x.results))
  return (
    <>
      <TopBar title={t(SImpact.reportTitle)} backTo="/settings" />
      <Page className="printable">
        <p style={{ margin: 0 }}>{t(SWeb.impactIntro)}</p>
        <p className="small muted" style={{ margin: 0 }}>
          {[s.from != null ? t(SImpact.since, Fmt.date(ldtDate(s.from), lang)) : null, s.pilotCode ? t(SImpact.pilot, s.pilotCode) : t(SImpact.noPilot)].filter(Boolean).join(' · ')}
        </p>
        {d.prefs.demoMode && <div className="banner warn"><Icon name="flask" /><span>{t(SImpact.demoWarning)}</span></div>}
        {s.isEmpty && <div className="banner info"><Icon name="info" /><span>{t(SImpact.nothingYet)}</span></div>}
        <h2>{t(SImpact.headline)}</h2>
        <div className="stat-grid">
          {tiles.map(([label, value]) => (
            <div className="stat" key={label.en} style={{ background: 'color-mix(in srgb, var(--limits-container) 50%, transparent)' }}>
              <div className="v num" style={{ color: 'var(--primary)' }}>{value}</div>
              <div className="small">{t(label)}</div>
            </div>
          ))}
        </div>
        {s.moduleActivity.length > 0 && (
          <>
            <h2>{t(SImpact.perModule)}</h2>
            <Card>
              <div className="col" style={{ gap: 10 }}>
                {s.moduleActivity.map(([m, n]) => <HBar key={m} label={t(moduleLabel(m))} value={Fmt.number(n)} fraction={n / maxModule} />)}
              </div>
            </Card>
          </>
        )}
        {s.sources.length > 0 && (
          <>
            <h2>{t(SImpact.bySource)}</h2>
            <p className="small muted" style={{ margin: 0 }}>{t(SImpact.bySourceNote)}</p>
            <Card>
              <div className="col" style={{ gap: 10 }}>
                {s.sources.map((x) => (
                  <HBar
                    key={x.source}
                    label={t(sourceLabel(x.source))}
                    value={t(SImpact.results, x.results) + (x.confirmations > 0 ? ' · ' + t(SImpact.corrected, x.correctedPercent) : '')}
                    fraction={x.results / maxSource}
                  />
                ))}
              </div>
            </Card>
          </>
        )}
        <p className="small muted print-only">{t(SWeb.pdfFooter)}</p>
        <div className="col no-print" style={{ gap: 8 }}>
          <Button block icon="download" onClick={() => { downloadText('easy-life-impact.csv', impactCsv(s), 'text/csv'); toast(t(SImpact.saved)) }}>{t(SImpact.saveCsv)}</Button>
          <Button block variant="outline" icon="share" onClick={() => window.print()}>{t(SWeb.printPdf)}</Button>
        </div>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ feedback

const HELPED: [string, Txt][] = [
  ['electricity', SImpact.q2Electricity],
  ['bills', SImpact.q2Bills],
  ['budget', SImpact.q2Budget],
  ['documents', SImpact.q2Urdu],
  ['shopping', SImpact.q2Shopping],
  ['other', SImpact.q2Other],
]

function Feedback() {
  const { t, lang } = useT()
  const [usefulness, setUsefulness] = useState<number | null>(null)
  const [helped, setHelped] = useState<string[]>([])
  const [changed, setChanged] = useState<boolean | null>(null)
  const [comment, setComment] = useState('')
  const [sending, setSending] = useState(false)
  const sentOnce = useRef(false)
  const send = async () => {
    if (usefulness == null || changed == null || sentOnce.current) return
    sentOnce.current = true
    setSending(true)
    const r = await submitFeedback({ usefulness, helped, changedSomething: changed, comment, lang })
    toast(t(r === 'SENT' ? SImpact.thanks : r === 'SAVED_FOR_LATER' ? SWeb.thanksSavedLocally : SWeb.feedbackNotConnected))
    go('/today', true)
  }
  return (
    <>
      <TopBar title={t(SImpact.feedbackTitle)} backTo="/settings" />
      <Page>
        <p style={{ margin: 0 }}>{t(SImpact.feedbackIntro)}</p>
        <h3>1. {t(SImpact.q1)}</h3>
        <div className="row" role="radiogroup" aria-label={t(SImpact.q1)} style={{ gap: 8 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={usefulness === n} className="chip select num" style={{ minWidth: 48, justifyContent: 'center', fontSize: '1.1rem' }} aria-pressed={usefulness === n} onClick={() => setUsefulness(n)}>
              {n}
            </button>
          ))}
        </div>
        <div className="row between small muted"><span>{t(SImpact.q1Low)}</span><span>{t(SImpact.q1High)}</span></div>
        <h3>2. {t(SImpact.q2)}</h3>
        <div className="chips">
          {HELPED.map(([k, label]) => (
            <button key={k} type="button" className="chip select" aria-pressed={helped.includes(k)} onClick={() => setHelped(helped.includes(k) ? helped.filter((x) => x !== k) : [...helped, k])}>
              {t(label)}
            </button>
          ))}
        </div>
        <h3>3. {t(SImpact.q3)}</h3>
        <div className="chips">
          <button type="button" className="chip select" aria-pressed={changed === true} onClick={() => setChanged(true)}>{t(SImpact.yes)}</button>
          <button type="button" className="chip select" aria-pressed={changed === false} onClick={() => setChanged(false)}>{t(SImpact.no)}</button>
        </div>
        <Field label={t(SImpact.comment)} placeholder={t(SImpact.commentHint)} value={comment} onChange={(v) => setComment(v.slice(0, 500))} multiline rows={3} />
        <p className="small muted" style={{ margin: 0 }}>{t(SImpact.anonymousNote)}</p>
        <Button block disabled={usefulness == null || changed == null || sending} onClick={() => void send()}>{t(SImpact.send)}</Button>
        <Button variant="text" onClick={() => { act((x) => { x.prefs.feedbackSnoozedAt = nowLdt() }); go('/today', true) }}>{t(SImpact.later)}</Button>
      </Page>
    </>
  )
}
