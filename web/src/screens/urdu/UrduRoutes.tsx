// Urdu Helper: translate text, scan & read a paper (key details, things to do, reminders), speak, saved papers
// (port of UrduScreen.kt, UrduViewModel.kt and DocumentScreen.kt).
// Translation uses the browser's on-device translator where it has one; otherwise Smart AI (with consent) or nothing.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { geminiAvailableInBuild, router } from '../../app/ai'
import { copyText, pickFiles, shareOrCopy } from '../../app/files'
import { createFromImages, createFromText, deleteDraft, isSample, type ScanDraft } from '../../app/scan'
import { ocrDownloadedBefore, useDraftOcr } from '../../app/useDraft'
import { provenanceOf } from '../../core/ai/router'
import type { DocExplainResult } from '../../core/ai/schemas'
import { explainDoc, isMedicalOrLegal } from '../../core/parse/scanParsers'
import { rowText } from '../../core/parse/textTools'
import { canListen, listen } from '../../core/speech'
import { isLocalDate, ldtDate } from '../../core/time'
import { translateOnDevice, translatorState, type TranslatorState } from '../../core/translate'
import { addReminder, deleteDocument, ImpactEvents, logImpact, saveDocument } from '../../data/repo'
import { act, useData } from '../../data/store'
import type { Provenance } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { SCommon, SProvenance, SUrdu } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import { Button, Card, Chip, ConfirmSheet, DemoChip, Field, IconButton, Page, ReadAloud, Sheet, SourceChip, Spinner, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon } from '../../ui/icons'
import { go, useQuery } from '../../ui/router'
import { NotFound } from '../../App'
import { PagePreview, ReadingBox } from '../scan/ScanRoutes'

export default function UrduRoutes({ seg }: { seg: string[] }) {
  if (seg[0] === 'doc') {
    const id = Number(seg[1])
    return Number.isFinite(id) ? <DocumentPage id={id} /> : <NotFound />
  }
  return seg[0] ? <NotFound /> : <UrduHome />
}

type Mode = 'normal' | 'simple' | 'roman_to_urdu' | 'urdu_to_roman'

interface TextState {
  fromUrdu: boolean
  mode: Mode
  input: string
  output: string | null
  source: Provenance | null
  busy: boolean
  failed: boolean
}

const EMPTY_TEXT: TextState = { fromUrdu: false, mode: 'normal', input: '', output: null, source: null, busy: false, failed: false }

/** More Latin letters than Arabic-script ones → English text. */
const isEnglish = (text: string) => (text.match(/[A-Za-z]/g)?.length ?? 0) > (text.match(/[؀-ۿ]/g)?.length ?? 0)

/** Is a cloud provider (Smart AI) going to be tried right now? Then the extra modes and full translations are offered. */
function useSmartAvailable(): boolean {
  const d = useData()
  const [smart, setSmart] = useState(false)
  useEffect(() => {
    let alive = true
    void router.plan('translate').then((steps) => alive && setSmart(steps.some((s) => s.willTry && s.provider !== 'ON_DEVICE' && s.provider !== 'MOCK')))
    return () => { alive = false }
  }, [d.prefs.smartAiEnabled, d.prefs.geminiConsentAt])
  return smart
}

function useTranslatorState(from: 'en' | 'ur', to: 'en' | 'ur'): TranslatorState | null {
  const [s, setS] = useState<TranslatorState | null>(null)
  useEffect(() => {
    let alive = true
    void translatorState(from, to).then((x) => alive && setS(x))
    return () => { alive = false }
  }, [from, to])
  return s
}

function UrduHome() {
  const { t } = useT()
  const q = useQuery()
  const draftId = q.get('draft')
  const tab = draftId ? 1 : Math.max(0, Math.min(2, Number(q.get('tab') ?? 0) || 0))
  const [text, setText] = useState<TextState>(EMPTY_TEXT)
  const latest = useRef(text)
  useEffect(() => {
    latest.current = text
  }, [text])

  const translate = async (s: TextState) => {
    if (!s.input.trim()) return
    setText({ ...s, busy: true, failed: false, output: null })
    const from = s.fromUrdu ? 'ur' : 'en'
    const to = s.fromUrdu ? 'en' : 'ur'
    const r = await router.run('translate', { text: s.input, params: { from, to, mode: s.mode } })
    const ok = r.value != null && !!r.value.text
    setText({ ...latest.current, busy: false, output: ok ? r.value!.text : null, source: ok ? provenanceOf(r.source) : null, failed: !ok })
    if (ok) act((x) => logImpact(x, ImpactEvents.DOC_TRANSLATED, 'urdu', null, 'text'))
  }

  const setTab = (i: number) => go(`/urdu?tab=${i}`, true)
  const tabs = [SUrdu.tabText, SUrdu.tabScan, SUrdu.tabSpeak]
  return (
    <>
      <TopBar title={t(SUrdu.title)} backTo="/modules" />
      <Page>
        <div className="tabs" role="tablist">
          {tabs.map((label, i) => (
            <button key={i} type="button" role="tab" className="tab" aria-selected={tab === i} onClick={() => setTab(i)}>{t(label)}</button>
          ))}
        </div>
        {tab === 0 && <TextTab s={text} set={setText} translate={translate} />}
        {tab === 1 && <ScanTab draftId={draftId} />}
        {tab === 2 && <SpeakTab s={text} onHeard={(heard, spokenUrdu) => void translate({ ...EMPTY_TEXT, fromUrdu: spokenUrdu, input: heard })} />}
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ Text tab

function TextTab({ s, set, translate }: { s: TextState; set: (s: TextState) => void; translate: (s: TextState) => Promise<void> }) {
  const { t } = useT()
  const smart = useSmartAvailable()
  const from = s.fromUrdu ? 'ur' : 'en'
  const to = s.fromUrdu ? 'en' : 'ur'
  const local = useTranslatorState(from, to)
  const normalPossible = local !== 'unsupported' || smart
  const modes: [Mode, typeof SUrdu.modeSimple][] = [['simple', SUrdu.modeSimple], ['roman_to_urdu', SUrdu.modeRomanToUrdu], ['urdu_to_roman', SUrdu.modeUrduToRoman]]
  const outLang = s.fromUrdu ? 'en' : 'ur'
  return (
    <>
      <div className="row between">
        <h3 style={{ margin: 0 }}>{t(s.fromUrdu ? SUrdu.urToEn : SUrdu.enToUr)}</h3>
        <IconButton icon="swap" label={t(SUrdu.swapDirection)} onClick={() => set({ ...s, fromUrdu: !s.fromUrdu, input: s.output ?? s.input, output: null, failed: false })} />
      </div>
      <div className="chips">
        <button type="button" className="chip select" aria-pressed={s.mode === 'normal'} onClick={() => set({ ...s, mode: 'normal', output: null })}>{t(SUrdu.modeNormal)}</button>
        {modes.map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            className="chip select"
            aria-pressed={s.mode === mode}
            aria-label={smart ? undefined : `${t(label)}. ${t(SProvenance.smartAiBadge)}`}
            onClick={() => (smart ? set({ ...s, mode, output: null }) : toast(t(SProvenance.comingWithSmartAi)))}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {!smart && (
        <div className="row" style={{ gap: 8 }}>
          <Chip kind="ai" icon="sparkle">{t(SProvenance.smartAiBadge)}</Chip>
          <span className="small muted">{t(geminiAvailableInBuild ? SProvenance.comingWithSmartAi : SWeb.smartAiNoFirebase)}</span>
        </div>
      )}
      {s.mode === 'normal' && <TranslatorNote state={local} smart={smart} />}
      <Field label={t(SUrdu.typeHere)} value={s.input} onChange={(v) => set({ ...s, input: v.slice(0, 5000), output: null, failed: false })} multiline rows={6} />
      <Button block icon="translate" disabled={!s.input.trim() || s.busy || (s.mode === 'normal' && !normalPossible)} onClick={() => void translate(s)}>{t(SUrdu.translate)}</Button>
      {s.busy && (
        <div className="row" style={{ gap: 10 }}>
          <Spinner />
          <span className="small muted">{t(local === 'needs_download' ? SWeb.translatorDownloading : SCommon.loading)}</span>
        </div>
      )}
      {s.failed && <div className="banner warn"><Icon name="warning" /><span>{t(SUrdu.translateFailed)}</span></div>}
      {s.output != null && <TranslationCard text={s.output} lang={outLang} source={s.source} />}
    </>
  )
}

function TranslatorNote({ state, smart }: { state: TranslatorState | null; smart: boolean }) {
  const { t } = useT()
  if (state == null || state === 'ready') return null
  if (state === 'needs_download') return <div className="banner info"><Icon name="download" /><span>{t(SWeb.translatorNeedsDownload)}</span></div>
  if (smart) return null
  return <div className="banner info"><Icon name="info" /><span>{t(SWeb.translatorMissing)}</span></div>
}

function TranslationCard({ text, lang, source }: { text: string; lang: 'en' | 'ur'; source: Provenance | null }) {
  const { t } = useT()
  return (
    <Card>
      <div className="small muted">{t(SUrdu.translation)}</div>
      <p dir="auto" className={lang === 'ur' ? 'ur' : 'en'} style={{ whiteSpace: 'pre-wrap', fontSize: '1.1rem', userSelect: 'text' }}>{text}</p>
      {source && <SourceChip source={source} />}
      <p className="small muted" style={{ margin: '6px 0' }}>{t(SUrdu.machineNote)}</p>
      <div className="btnrow">
        <ReadAloud text={text} lang={lang} />
        <Button small variant="text" icon="copy" onClick={() => void copyText(text).then(() => toast(t(SCommon.copied)))}>{t(SCommon.copy)}</Button>
        <Button small variant="text" icon="share" onClick={() => void shareOrCopy(text).then((r) => r === 'copied' && toast(t(SCommon.copied)))}>{t(SCommon.share)}</Button>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ Scan & Read tab

interface Analysis {
  draftId: string
  text: string
  sample: boolean
  insights: DocExplainResult
  source: Provenance
  translation: string | null
  translationSource: Provenance | null
  savedId: number | null
}

const circularSample = (d: ScanDraft) => d.sampleName === 'sample_circular'

async function analyze(draft: ScanDraft): Promise<Analysis | null> {
  const text = (draft.ocr ? rowText(draft.ocr) : draft.text ?? '').trim()
  if (!text) return null
  const sample = isSample(draft)
  // Samples never use Smart AI quota: the demo circular has canned "demo data" results, others are read on this device.
  const force = circularSample(draft) ? 'MOCK' : sample ? 'ON_DEVICE' : undefined
  const r = await router.run('doc_explain', { text, images: draft.images }, force)
  const insights = r.value ?? explainDoc(text)
  if (!sample) act((x) => logImpact(x, ImpactEvents.DOC_READ, 'urdu', null, insights.docType))
  let translation: string | null = null
  let translationSource: Provenance | null = null
  if (isEnglish(text)) {
    if (circularSample(draft)) {
      const tr = await router.run('translate', { text, params: { from: 'en', to: 'ur', mode: 'normal', demo: 'circular' } }, 'MOCK')
      translation = tr.value?.text ?? null
      translationSource = 'DEMO'
    } else if ((await translatorState('en', 'ur')) === 'ready') {
      // Only automatic when the browser can do it on this device; Smart AI translation waits for a tap.
      translation = await translateOnDevice(text, 'en', 'ur').catch(() => null)
      translationSource = translation ? 'ON_DEVICE' : null
    }
    if (translation) act((x) => logImpact(x, ImpactEvents.DOC_TRANSLATED, 'urdu', null, 'document'))
  }
  return { draftId: draft.id, text, sample, insights, source: sample ? 'DEMO' : provenanceOf(r.source), translation, translationSource, savedId: null }
}

function ScanTab({ draftId }: { draftId: string | null }) {
  const { t } = useT()
  const { draft, status, progress } = useDraftOcr(draftId)
  const [a, setA] = useState<Analysis | null>(null)
  const [empty, setEmpty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [pasteText, setPasteText] = useState('')

  useEffect(() => {
    if (!draftId) {
      setA(null)
      setEmpty(false)
      return
    }
    if (status === 'missing' || status === 'failed') {
      setEmpty(true)
      return
    }
    if (status !== 'ready' || !draft || a?.draftId === draft.id) return
    let alive = true
    setBusy(true)
    void analyze(draft).then((res) => {
      if (!alive) return
      setBusy(false)
      setA(res)
      setEmpty(res == null)
    })
    return () => { alive = false }
  }, [draftId, status, draft]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = (id: string) => go(`/urdu?tab=1&draft=${id}`, true)
  const photos = async (camera: boolean) => {
    const files = await pickFiles('image/*', { multiple: !camera, capture: camera })
    if (files.length) open(createFromImages(files).id)
  }

  if (draftId && (status === 'reading' || busy || (status === 'ready' && !a && !empty))) {
    return (
      <>
        {draft?.images[0] && <PagePreview image={draft.images[0]} />}
        <ReadingBox progress={status === 'reading' ? progress : null} label={t(SWeb.readingPaper)} />
      </>
    )
  }

  if (!draftId || !a) {
    return (
      <>
        {empty && <div className="banner warn"><Icon name="warning" /><span>{t(SUrdu.nothingFound)}</span></div>}
        <Button block icon="camera" onClick={() => void photos(true)}>{t(SUrdu.scanPaper)}</Button>
        <Button block variant="outline" icon="image" onClick={() => void photos(false)}>{t(SUrdu.pickPhoto)}</Button>
        <Button block variant="outline" icon="paste" onClick={() => setPasting(true)}>{t(SUrdu.pasteText)}</Button>
        <div className="banner info"><Icon name="lock" /><span>{t(ocrDownloadedBefore() ? SWeb.ocrReading : SWeb.ocrFirstTime)}</span></div>
        <SavedDocumentsList />
        <Sheet open={pasting} onClose={() => setPasting(false)} title={t(SUrdu.pasteText)}>
          <Field label={t(SUrdu.typeHere)} value={pasteText} onChange={(v) => setPasteText(v.slice(0, 20_000))} multiline rows={8} autoFocus />
          <div className="btnrow" style={{ marginTop: 12 }}>
            <Button variant="outline" onClick={() => setPasting(false)}>{t(SCommon.cancel)}</Button>
            <Button disabled={!pasteText.trim()} onClick={() => { setPasting(false); open(createFromText(pasteText, null).id); setPasteText('') }}>{t(SCommon.ok)}</Button>
          </div>
        </Sheet>
      </>
    )
  }

  const save = () => {
    const lines = a.text.split('\n')
    const subject = lines.find((l) => l.trim().toLowerCase().startsWith('subject'))
    const title = (subject?.includes(':') ? subject.slice(subject.indexOf(':') + 1).trim() : null) || lines.find((l) => l.trim())?.trim().slice(0, 60) || SUrdu.title.en
    const id = act((x) => saveDocument(x, {
      title, docType: a.insights.docType, sourceText: a.text, translatedText: a.translation, insightsJson: JSON.stringify(a.insights), source: a.source, isDemo: a.sample,
    }))
    setA({ ...a, savedId: id })
    toast(t(SUrdu.savedDocument))
  }
  const billLike = a.insights.docType === 'bill' || (a.insights.keyDetails.some((k) => k.kind === 'amount') && a.insights.keyDetails.some((k) => k.kind === 'deadline'))
  return (
    <>
      {draft?.images[0] && <PagePreview image={draft.images[0]} />}
      <DocumentInsightsView
        insights={a.insights}
        source={a.source}
        translation={a.translation}
        translationSource={a.translationSource}
        original={a.text}
        isDemo={a.sample}
        onTranslated={(tr, src) => setA({ ...a, translation: tr, translationSource: src })}
        onAddReminder={(title, date) => {
          act((x) => addReminder(x, title.slice(0, 80), date, a.savedId, a.sample))
          toast(t(SUrdu.reminderAdded))
        }}
      />
      {a.savedId == null && <Button block icon="download" onClick={save}>{t(SUrdu.saveDocument)}</Button>}
      {billLike && draft && <Button block variant="outline" icon="receipt" onClick={() => go(`/bills/new?draft=${draft.id}&kind=other_bill`)}>{t(SUrdu.saveAsBill)}</Button>}
      <Button block variant="text" icon="camera" onClick={() => { deleteDraft(a.draftId); go('/urdu?tab=1', true) }}>{t(SWeb.readAnother)}</Button>
    </>
  )
}

/** Shared by the scan tab and saved papers. */
function DocumentInsightsView({ insights, source, translation, translationSource, original, isDemo, onTranslated, onAddReminder }: {
  insights: DocExplainResult
  source: Provenance
  translation: string | null
  translationSource: Provenance | null
  original: string
  isDemo: boolean
  onTranslated: (text: string, source: Provenance) => void
  onAddReminder: (title: string, date: string) => void
}) {
  const { t, lang } = useT()
  const [showOriginal, setShowOriginal] = useState(false)
  const summary = (lang === 'ur' ? insights.summaryUr : insights.summaryEn).filter((s) => !s.includes('not advice') && !s.includes('مشورہ نہیں'))
  const docTypeLabel = SUrdu.docTypes[insights.docType as keyof typeof SUrdu.docTypes] ?? SUrdu.docTypes.other
  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="chip" style={{ background: 'var(--urdu-container)' }}>{t(docTypeLabel)}</span>
        <SourceChip source={source} isDemo={isDemo} />
      </div>
      {isMedicalOrLegal(insights.docType) && <div className="banner error"><Icon name="warning" /><span>{t(SUrdu.medicalLegal)}</span></div>}
      <Card>
        <h3 style={{ marginTop: 0 }}>{t(SUrdu.summary)}</h3>
        {summary.length === 0 ? (
          <>
            <Chip kind="ai" icon="sparkle">{t(SProvenance.smartAiBadge)}</Chip>
            <p style={{ marginBottom: 0 }}>{t(geminiAvailableInBuild ? SWeb.smartSummaryLockedWeb : SWeb.smartAiNoFirebase)}</p>
          </>
        ) : (
          <>
            <ul style={{ margin: '0 0 8px', paddingInlineStart: 20 }}>
              {summary.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
            </ul>
            <ReadAloud text={summary.join('\n')} lang={lang} />
          </>
        )}
      </Card>
      {insights.actions.length > 0 && (
        <>
          <h3 style={{ margin: 0 }}>{t(SUrdu.thingsToDo)}</h3>
          {insights.actions.map((act0, i) => {
            const due = act0.dueDate && isLocalDate(act0.dueDate) ? act0.dueDate : null
            return (
              <Card key={i}>
                <div>{lang === 'ur' || !act0.textEn ? act0.textUr : act0.textEn}</div>
                {lang === 'ur' && act0.textEn && <div className="small muted en" dir="ltr" style={{ marginTop: 4 }}>{act0.textEn}</div>}
                {due && (
                  <Button small variant="text" icon="event" onClick={() => onAddReminder(act0.textEn ?? act0.textUr, due)}>
                    {t(SUrdu.addReminder)} · {Fmt.shortDate(due, lang)}
                  </Button>
                )}
              </Card>
            )
          })}
        </>
      )}
      <h3 style={{ margin: 0 }}>{t(SUrdu.keyDetails)}</h3>
      <Card>
        {insights.keyDetails.length === 0 ? (
          <span>{t(SUrdu.nothingFound)}</span>
        ) : (
          <div className="kv">
            {insights.keyDetails.map((k, i) => {
              const value = (k.kind === 'deadline' || k.kind === 'event' || k.kind === 'date') && isLocalDate(k.value)
                ? Fmt.date(k.value, lang)
                : k.kind === 'amount' && Number.isFinite(Number(k.value)) ? Fmt.rupees(Number(k.value), lang) : Fmt.ltr(k.value, lang)
              return <KeyRow key={i} a={lang === 'ur' || !k.labelEn ? k.labelUr : k.labelEn} b={value} />
            })}
          </div>
        )}
      </Card>
      <h3 style={{ margin: 0 }}>{t(SUrdu.fullTranslation)}</h3>
      {translation ? (
        <Card>
          <p dir="rtl" className="ur" style={{ whiteSpace: 'pre-wrap', userSelect: 'text', marginTop: 0 }}>{translation}</p>
          {translationSource && <SourceChip source={translationSource} isDemo={isDemo} />}
          <p className="small muted" style={{ margin: '6px 0' }}>{t(SUrdu.machineNote)}</p>
          <ReadAloud text={translation} lang="ur" />
        </Card>
      ) : isEnglish(original) ? (
        <TranslateDocument text={original} onDone={onTranslated} />
      ) : null}
      <Button variant="text" onClick={() => setShowOriginal((v) => !v)}>{t(SUrdu.original)}</Button>
      {showOriginal && (
        <Card>
          <p dir="auto" style={{ whiteSpace: 'pre-wrap', userSelect: 'text', marginTop: 0 }}>{original}</p>
          <ReadAloud text={original} lang={isEnglish(original) ? 'en' : 'ur'} />
        </Card>
      )}
    </>
  )
}

function KeyRow({ a, b }: { a: ReactNode; b: ReactNode }) {
  return (
    <>
      <span>{a}</span>
      <span>{b}</span>
    </>
  )
}

/** No translation yet: offer one (on this device if the browser can, else Smart AI when it is on). */
function TranslateDocument({ text, onDone }: { text: string; onDone: (text: string, source: Provenance) => void }) {
  const { t } = useT()
  const smart = useSmartAvailable()
  const local = useTranslatorState('en', 'ur')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (local == null) return null
  if (local === 'unsupported' && !smart) return <div className="banner info"><Icon name="info" /><span>{t(SWeb.translatorMissing)}</span></div>
  const run = async () => {
    setBusy(true)
    setFailed(false)
    const r = await router.run('translate', { text, params: { from: 'en', to: 'ur', mode: 'normal' } })
    setBusy(false)
    if (r.value?.text) {
      act((x) => logImpact(x, ImpactEvents.DOC_TRANSLATED, 'urdu', null, 'document'))
      onDone(r.value.text, provenanceOf(r.source))
    } else {
      setFailed(true)
    }
  }
  return (
    <Card>
      {local === 'needs_download' && <p className="small muted" style={{ marginTop: 0 }}>{t(SWeb.translatorNeedsDownload)}</p>}
      <Button icon="translate" disabled={busy} onClick={() => void run()}>{t(SUrdu.translate)}</Button>
      {busy && <div className="row" style={{ gap: 10, marginTop: 8 }}><Spinner /><span className="small muted">{t(local === 'needs_download' ? SWeb.translatorDownloading : SCommon.loading)}</span></div>}
      {failed && <div className="banner warn" style={{ marginTop: 8 }}><Icon name="warning" /><span>{t(SUrdu.translateFailed)}</span></div>}
    </Card>
  )
}

function SavedDocumentsList() {
  const d = useData()
  const { t, lang } = useT()
  const docs = [...d.documents].sort((a, b) => b.createdAt - a.createdAt)
  return (
    <>
      <h3 style={{ margin: 0 }}>{t(SUrdu.savedDocs)}</h3>
      {docs.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>{t(SUrdu.noSavedDocs)}</p>
      ) : (
        <Card>
          <div className="list">
            {docs.map((doc) => (
              <button key={doc.id} type="button" className="item" onClick={() => go(`/urdu/doc/${doc.id}`)}>
                <Icon name="receipt" />
                <span className="main">
                  <span className="title" style={{ display: 'block' }}>{doc.title}</span>
                  <span className="sub">{t(SUrdu.docTypes[doc.docType as keyof typeof SUrdu.docTypes] ?? SUrdu.docTypes.other)} · {Fmt.shortDate(ldtDate(doc.createdAt), lang)}</span>
                </span>
                {doc.isDemo && <DemoChip />}
                <Icon name="chevron" />
              </button>
            ))}
          </div>
        </Card>
      )}
    </>
  )
}

function DocumentPage({ id }: { id: number }) {
  const d = useData()
  const { t } = useT()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const doc = d.documents.find((x) => x.id === id)
  if (!doc) return <NotFound />
  let insights: DocExplainResult
  try {
    insights = doc.insightsJson ? (JSON.parse(doc.insightsJson) as DocExplainResult) : explainDoc(doc.sourceText)
  } catch {
    insights = explainDoc(doc.sourceText)
  }
  return (
    <>
      <TopBar title={doc.title} backTo="/urdu?tab=1" actions={<IconButton icon="delete" label={t(SCommon.delete)} onClick={() => setConfirmDelete(true)} />} />
      <Page>
        <DocumentInsightsView
          insights={insights}
          source={doc.isDemo ? 'DEMO' : doc.source}
          translation={doc.translatedText}
          translationSource={doc.translatedText ? (doc.isDemo ? 'DEMO' : null) : null}
          original={doc.sourceText}
          isDemo={doc.isDemo}
          onTranslated={(text) => act((x) => { const y = x.documents.find((z) => z.id === id); if (y) y.translatedText = text })}
          onAddReminder={(title, date) => {
            act((x) => addReminder(x, title.slice(0, 80), date, id, doc.isDemo))
            toast(t(SUrdu.reminderAdded))
          }}
        />
      </Page>
      <ConfirmSheet open={confirmDelete} title={t(SCommon.delete) + '?'} confirmLabel={t(SCommon.delete)} danger onClose={() => setConfirmDelete(false)} onConfirm={() => { act((x) => deleteDocument(x, id)); go('/urdu?tab=1', true) }} />
    </>
  )
}

// ------------------------------------------------------------------ Speak tab

function SpeakTab({ s, onHeard }: { s: TextState; onHeard: (text: string, spokenUrdu: boolean) => void }) {
  const { t } = useT()
  const [speakUrdu, setSpeakUrdu] = useState(true)
  const [listening, setListening] = useState(false)
  const [partial, setPartial] = useState('')
  const [heard, setHeard] = useState('')
  const [error, setError] = useState<string | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const toggle = () => {
    if (listening) {
      stop.current?.()
      return
    }
    setError(null)
    setPartial('')
    setListening(true)
    const spokenUrdu = speakUrdu
    stop.current = listen(
      spokenUrdu ? 'ur' : 'en',
      (text, final) => {
        setPartial(text)
        if (final && text.trim()) {
          setHeard(text)
          onHeard(text, spokenUrdu)
        }
      },
      (code) => setError(code),
      () => setListening(false),
    )
  }
  const label = t(listening ? SWeb.tapToStop : SWeb.tapToSpeak)
  return (
    <div style={{ display: 'grid', gap: 14, justifyItems: 'center', textAlign: 'center' }}>
      <h3 style={{ margin: 0 }}>{t(SUrdu.speakIn)}</h3>
      <div className="chips">
        <button type="button" className="chip select" aria-pressed={speakUrdu} onClick={() => setSpeakUrdu(true)}>{t(SUrdu.urdu)}</button>
        <button type="button" className="chip select" aria-pressed={!speakUrdu} onClick={() => setSpeakUrdu(false)}>{t(SUrdu.english)}</button>
      </div>
      {!canListen() ? (
        <div className="banner info" style={{ textAlign: 'start' }}><Icon name="info" /><span>{t(SWeb.speechUnavailableWeb)}</span></div>
      ) : (
        <>
          <button
            type="button"
            className="mic-btn"
            aria-label={label}
            aria-pressed={listening}
            onClick={toggle}
            style={{
              width: 132, height: 132, borderRadius: '50%', border: 0, cursor: 'pointer', display: 'grid', placeItems: 'center',
              background: listening ? 'var(--urdu)' : 'var(--primary)', color: 'var(--on-primary)',
              boxShadow: listening ? '0 0 0 10px color-mix(in srgb, var(--primary) 25%, transparent)' : undefined,
            }}
          >
            <Icon name={listening ? 'stop' : 'mic'} size={56} />
          </button>
          <strong>{listening ? t(SUrdu.listening) : label}</strong>
          {partial && listening && <p dir="auto" style={{ margin: 0 }}>{partial}</p>}
          {error && (
            <div className="banner warn" style={{ textAlign: 'start' }}>
              <Icon name="warning" />
              <span>{t(error === 'not-allowed' || error === 'service-not-allowed' ? SWeb.micBlocked : SUrdu.speechError)}</span>
            </div>
          )}
          <p className="small muted" style={{ margin: 0 }}>{t(SWeb.speechCloudNote)}</p>
        </>
      )}
      {heard && (
        <Card style={{ width: '100%', textAlign: 'start' }}>
          <div className="small muted">{t(SUrdu.youSaid)}</div>
          <p dir="auto" style={{ marginTop: 4 }}>{heard}</p>
          {s.busy && <Spinner />}
          {s.output != null && s.input === heard && (
            <>
              <div className="small muted">{t(SUrdu.translation)}</div>
              <p dir="auto" style={{ marginTop: 4, fontSize: '1.1rem' }}>{s.output}</p>
              {s.source && <SourceChip source={s.source} />}
              <div style={{ marginTop: 8 }}><ReadAloud text={s.output} lang={s.fromUrdu ? 'en' : 'ur'} /></div>
            </>
          )}
          {s.failed && <div className="banner info"><Icon name="info" /><span>{t(SWeb.translatorMissing)}</span></div>}
        </Card>
      )}
    </div>
  )
}
