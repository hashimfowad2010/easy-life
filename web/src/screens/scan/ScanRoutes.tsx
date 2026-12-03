// Universal Scan: one button for bills, meters, receipts, price tags and papers (ScanSheet.kt + ScanConfirmScreen.kt).
// Photos are read on this device; they are never uploaded unless Smart AI is on (then with personal parts blacked out).
import { useEffect, useMemo, useState } from 'react'
import { router } from '../../app/ai'
import { pickFiles } from '../../app/files'
import { createFromImages, createSample, isSample, KIND_CHOICES, SAMPLES, saveDraft, scanKind, type SampleName, type ScanDraft, type ScanKind } from '../../app/scan'
import { ocrDownloadedBefore, useDraftOcr } from '../../app/useDraft'
import { provenanceOf } from '../../core/ai/router'
import type { ReceiptExtractResult } from '../../core/ai/schemas'
import { plainText } from '../../core/parse/textTools'
import { ImpactEvents, logImpact } from '../../data/repo'
import { act } from '../../data/store'
import type { Provenance } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { SCommon, SScan } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import { Button, Card, Page, Progress, SourceChip, Spinner, TopBar } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon, type IconName } from '../../ui/icons'
import { go } from '../../ui/router'
import { MODULE_INFO, ModuleIcon } from '../../ui/shared'

export default function ScanRoutes({ seg }: { seg: string[] }) {
  return seg[0] ? <ScanConfirm id={seg[0]} /> : <ScanHome />
}

/** Opens the camera (phones) or file picker, then starts a scan draft. */
export async function scanPhotos(camera: boolean): Promise<string | null> {
  const files = await pickFiles('image/*', { multiple: !camera, capture: camera })
  if (!files.length) return null
  return createFromImages(files).id
}

function ScanHome() {
  const { t } = useT()
  const option = (icon: IconName, mod: string, title: string, hint: string, onClick: () => void) => (
    <button type="button" className="item" onClick={onClick} style={{ gap: 16, padding: '12px 2px' }}>
      <span className={`icon-bubble mod-${mod}`} style={{ width: 52, height: 52, borderRadius: 16 }}><Icon name={icon} size={28} /></span>
      <span className="main">
        <span className="title" style={{ display: 'block', fontSize: '1.05rem' }}>{title}</span>
        <span className="sub" style={{ display: 'block' }}>{hint}</span>
      </span>
    </button>
  )
  const startPhotos = async (camera: boolean) => {
    const id = await scanPhotos(camera)
    if (id) go(`/scan/${id}`)
  }
  return (
    <Page>
      <h1>{t(SScan.whatToScan)}</h1>
      <Card>
        <div className="list">
          {option('camera', 'BILLS', t(SScan.document), t(SScan.documentHint), () => void startPhotos(true))}
          {option('bolt', 'LIMITS', t(SScan.meter), t(SScan.meterHint), () => go('/limits/reading/0?photo=1'))}
          {option('image', 'URDU', t(SScan.gallery), t(SScan.galleryHint), () => void startPhotos(false))}
          {option('edit', 'SHOPPING', t(SScan.typeInstead), t(SWeb.enterBillByHand), () => go('/bills/new'))}
        </div>
      </Card>
      <div className="banner info">
        <Icon name="lock" />
        <span>{t(ocrDownloadedBefore() ? SWeb.ocrReading : SWeb.ocrFirstTime)}</span>
      </div>
      <h3 className="row" style={{ gap: 8 }}><Icon name="flask" /> {t(SScan.samples)}</h3>
      <div className="chips">
        {(Object.keys(SAMPLES) as SampleName[]).map((name) => (
          <button key={name} type="button" className="chip select" onClick={() => go(`/scan/${createSample(name).id}`)}>{t(SAMPLES[name].label)}</button>
        ))}
      </div>
    </Page>
  )
}

/** "Reading the page on this device…" with progress; explains the one-time download on first use. */
export function ReadingBox({ progress, label }: { progress: number | null; label?: string }) {
  const { t } = useT()
  return (
    <Card>
      <div className="row" style={{ gap: 12 }}>
        <Spinner />
        <strong>{label ?? t(SWeb.ocrReading)}</strong>
      </div>
      <div style={{ marginTop: 10 }}><Progress value={progress} /></div>
      {!ocrDownloadedBefore() && <p className="small muted" style={{ marginBottom: 0 }}>{t(SWeb.ocrFirstTime)}</p>}
    </Card>
  )
}

export function PagePreview({ image }: { image: Blob }) {
  const url = useMemo(() => URL.createObjectURL(image), [image])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <img className="preview-img" src={url} alt="" />
}

function ScanConfirm({ id }: { id: string }) {
  const { t, lang } = useT()
  const { draft, status, progress } = useDraftOcr(id)
  const [kind, setKind] = useState<ScanKind | null>(null)
  const [alternatives, setAlternatives] = useState<ScanKind[]>([])
  const [provenance, setProvenance] = useState<Provenance | null>(null)
  const [receipt, setReceipt] = useState<ReceiptExtractResult | null>(null)
  const [classifying, setClassifying] = useState(false)

  const readReceipt = async (d: ScanDraft) => {
    const r = await router.run('receipt_extract', { text: d.ocr ? plainText(d.ocr) : d.text, ocr: d.ocr, images: d.images }, isSample(d) ? 'ON_DEVICE' : undefined)
    setReceipt(r.value)
  }

  useEffect(() => {
    if (status !== 'ready' || !draft || kind) return
    const empty = !draft.ocr || !draft.ocr.lines.length
    if (empty && !draft.images.length) return
    setClassifying(true)
    void router.run('classify_image', { text: draft.ocr ? plainText(draft.ocr) : null, ocr: draft.ocr, images: draft.images }).then((r) => {
      const k = scanKind(r.value?.kind)
      const next = { ...draft, kind: k.key, kindSource: r.source }
      saveDraft(next)
      act((x) => logImpact(x, ImpactEvents.SCAN_DONE, 'scan', null, k.key))
      setKind(k)
      setAlternatives((r.value?.alternatives ?? []).map(scanKind).filter((a) => a.key !== k.key && a.key !== 'unknown'))
      setProvenance(isSample(draft) ? 'DEMO' : provenanceOf(r.source))
      setClassifying(false)
      if (k.key === 'receipt' || k.key === 'price_tag') void readReceipt(next)
    })
  }, [status, draft]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (k: ScanKind) => {
    setKind(k)
    setReceipt(null)
    if (draft) {
      const next = { ...draft, kind: k.key, kindSource: 'user' }
      saveDraft(next)
      if (k.key === 'receipt' || k.key === 'price_tag') void readReceipt(next)
    }
  }

  const proceed = () => {
    if (!draft) return
    const k = kind ?? scanKind('unknown')
    if (k.module === 'BILLS') go(`/bills/new?draft=${draft.id}&kind=${k.key}`)
    else if (k.key === 'meter') go(`/limits/reading/0?draft=${draft.id}`)
    else if (k.key === 'receipt' || k.key === 'price_tag') go(`/budget/receipt/${draft.id}`)
    else go(`/urdu?tab=1&draft=${draft.id}`)
  }

  const nothingRead = status === 'failed' || (status === 'ready' && (!draft?.ocr || !draft.ocr.lines.length))
  const k = kind ?? scanKind('unknown')

  return (
    <>
      <TopBar title={t(SScan.title)} backTo="/scan" />
      <Page>
        {status === 'missing' || !draft ? (
          <>
            <div className="banner warn"><Icon name="warning" /><span>{t(SScan.nothingRead)}</span></div>
            <Button onClick={() => go('/scan', true)}>{t(SCommon.retry)}</Button>
          </>
        ) : status === 'reading' ? (
          <>
            {draft.images[0] && <PagePreview image={draft.images[0]} />}
            <ReadingBox progress={progress} />
          </>
        ) : (
          <>
            {draft.images[0] && <PagePreview image={draft.images[0]} />}
            {isSample(draft) && <div className="banner info"><Icon name="flask" /><span>{t(SScan.sampleNote)}</span></div>}
            {!draft.images.length && draft.text && (
              <Card>
                <pre className="pre" style={{ maxHeight: 220, overflow: 'auto', margin: 0 }}>{draft.text.slice(0, 500)}</pre>
              </Card>
            )}
            {nothingRead && <div className="banner warn"><Icon name="warning" /><span>{t(SScan.nothingRead)}</span></div>}
            {classifying ? (
              <ReadingBox progress={null} label={t(SCommon.loading)} />
            ) : (
              <>
                <Card>
                  <div className="small muted">{t(SScan.looksLike)}</div>
                  <div className="row" style={{ gap: 12, marginTop: 6 }}>
                    <ModuleIcon module={k.module} size={48} />
                    <div className="grow">
                      <h2 style={{ margin: 0 }}>{t(k.label)}</h2>
                      <div className="small muted">{t(SScan.goesTo, t(MODULE_INFO[k.module].title))}</div>
                    </div>
                  </div>
                  {provenance && <div style={{ marginTop: 10 }}><SourceChip source={provenance} /></div>}
                </Card>
                <p style={{ margin: 0 }}>{t(SScan.isThisRight)}</p>
                <div className="chips">
                  {[...alternatives, ...KIND_CHOICES].filter((x, i, a) => a.findIndex((y) => y.key === x.key) === i).map((c) => (
                    <button key={c.key} type="button" className="chip select" aria-pressed={c.key === k.key} onClick={() => choose(c)}>{t(c.label)}</button>
                  ))}
                </div>
                {receipt && (
                  <Card>
                    <h3>{t(SScan.receiptComingTitle)}</h3>
                    <div className="kv" style={{ marginTop: 6 }}>
                      {receipt.storeName && <><span>{t(SCommon.name)}</span><span>{receipt.storeName}</span></>}
                      {receipt.items.slice(0, 12).map((it, i) => (
                        <FragmentPair key={i} a={it.name} b={it.lineTotal != null ? Fmt.rupees(it.lineTotal, lang) : '—'} />
                      ))}
                      {receipt.total != null && <><span>{t(SCommon.total)}</span><span>{Fmt.rupees(receipt.total, lang)}</span></>}
                    </div>
                  </Card>
                )}
                <Button block icon="chevron" onClick={proceed}>{t(SCommon.continueText)}</Button>
                <Button block variant="outline" icon="edit" onClick={() => go(`/bills/new?kind=${k.module === 'BILLS' ? k.key : 'other_bill'}`)}>{t(SScan.typeInstead)}</Button>
              </>
            )}
          </>
        )}
      </Page>
    </>
  )
}

function FragmentPair({ a, b }: { a: string; b: string }) {
  return (
    <>
      <span>{a}</span>
      <span className="num">{b}</span>
    </>
  )
}
