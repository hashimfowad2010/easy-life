// Developer tools (hidden: tap the version 7 times). Parser Lab, SMS Lab, error report and the AI router view.
import { useEffect, useState } from 'react'
import { router } from '../../app/ai'
import { copyText, pickFiles } from '../../app/files'
import { createFromImages, createSample, SAMPLES, type SampleName } from '../../app/scan'
import { useDraftOcr } from '../../app/useDraft'
import { Masker } from '../../core/ai/masker'
import type { RouteStep } from '../../core/ai/router'
import { TASKS, type ProviderId, type TaskKey } from '../../core/ai/tasks'
import { bankForSender, PastedSms } from '../../core/budget/budgetCore'
import { parseSms } from '../../core/parse/smsParser'
import { plainText, rowText } from '../../core/parse/textTools'
import { nowLdt } from '../../core/time'
import { act, useData } from '../../data/store'
import { SCommon, SDev } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import { Button, Card, Field, Page, Select, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { go } from '../../ui/router'
import { ReadingBox } from '../scan/ScanRoutes'

export function DevTools({ seg }: { seg: string[] }) {
  const { t } = useT()
  switch (seg[0]) {
    case 'parser':
      return <ParserLab />
    case 'sms':
      return <SmsLab />
    case 'errors':
      return <ErrorReport />
    case 'router':
      return <RouterView />
  }
  const row = (path: string, title: string, note: string) => (
    <button type="button" className="item" onClick={() => go('/settings/dev/' + path)}>
      <span className="main">
        <span className="title" style={{ display: 'block' }}>{title}</span>
        <span className="sub">{note}</span>
      </span>
    </button>
  )
  return (
    <>
      <TopBar title={t(SDev.title)} backTo="/settings" />
      <Page>
        <Card>
          <div className="list">
            {row('parser', t(SDev.parserLab), t(SDev.parserLabNote))}
            {row('sms', t(SDev.smsLab), t(SDev.smsLabNote))}
            {row('errors', t(SDev.errorReport), t(SDev.errorReportNote))}
            {row('router', t(SDev.routerView), t(SDev.routerViewNote))}
          </div>
        </Card>
      </Page>
    </>
  )
}

const PARSE_TASKS: TaskKey[] = ['classify_image', 'bill_extract', 'meter_read', 'receipt_extract', 'doc_explain']

function ParserLab() {
  const { t } = useT()
  const [draftId, setDraftId] = useState<string | null>(null)
  const [task, setTask] = useState<TaskKey>('classify_image')
  const [provider, setProvider] = useState<'AUTO' | ProviderId>('ON_DEVICE')
  const [out, setOut] = useState<string>('')
  const { draft, status, progress } = useDraftOcr(draftId)
  const masked = draft?.ocr ? Masker.forSharing(rowText(draft.ocr)).text : ''

  const run = async () => {
    if (!draft) return
    const started = performance.now()
    const r = await router.run(task, { text: draft.ocr ? plainText(draft.ocr) : draft.text, ocr: draft.ocr, images: draft.images }, provider === 'AUTO' ? undefined : provider)
    setOut(JSON.stringify({ provider: r.source, ms: Math.round(performance.now() - started), confidence: r.confidence, uncertain: r.uncertainFields, error: r.error, attempts: r.attempts, value: r.value }, null, 2))
  }
  return (
    <>
      <TopBar title={t(SDev.parserLab)} backTo="/settings/dev" />
      <Page>
        <div className="btnrow">
          <Button icon="image" onClick={() => void pickFiles('image/*').then((f) => f.length && setDraftId(createFromImages(f).id))}>{t(SWeb.choosePhoto)}</Button>
          {(Object.keys(SAMPLES) as SampleName[]).map((n) => (
            <Button key={n} variant="tonal" small onClick={() => setDraftId(createSample(n).id)}>{t(SAMPLES[n].label)}</Button>
          ))}
        </div>
        {status === 'reading' && <ReadingBox progress={progress} />}
        {draft && status === 'ready' && (
          <>
            <Card>
              <div className="row between">
                <h3>{t(SDev.rawOcr)}</h3>
                <Button small variant="text" icon="copy" onClick={() => void copyText(masked).then(() => toast(t(SCommon.copied)))}>{t(SDev.copyMaskedOcr)}</Button>
              </div>
              <pre className="pre" style={{ maxHeight: 260, overflow: 'auto' }}>{masked}</pre>
            </Card>
            <Select label={t(SDev.parseAs)} value={task} onChange={setTask} options={PARSE_TASKS.map((k) => [k, k])} />
            <Select label={t(SDev.provider)} value={provider} onChange={setProvider} options={[['ON_DEVICE', 'ON_DEVICE'], ['AUTO', 'AUTO (router)'], ['MOCK', 'MOCK']]} />
            <Button onClick={() => void run()}>{t(SDev.run)}</Button>
          </>
        )}
        {out && (
          <Card>
            <div className="row between">
              <h3>{t(SDev.parseResult)}</h3>
              <Button small variant="text" icon="copy" onClick={() => void copyText(out).then(() => toast(t(SCommon.copied)))}>{t(SDev.copyParse)}</Button>
            </div>
            <pre className="pre" style={{ maxHeight: 400, overflow: 'auto' }}>{out}</pre>
          </Card>
        )}
      </Page>
    </>
  )
}

function SmsLab() {
  const { t } = useT()
  const [sender, setSender] = useState('HBL')
  const [body, setBody] = useState('')
  const [out, setOut] = useState('')
  const run = () => {
    const bank = bankForSender(sender)
    const r = parseSms(sender, body, nowLdt())
    // The lab never stores anything; the result is shown masked.
    setOut(JSON.stringify({ senderMatch: bank?.id ?? null, looksLikeBankAlert: PastedSms.isBankAlert(body), kind: r.kind, templateId: r.templateId ?? null, result: r.result }, null, 2))
  }
  return (
    <>
      <TopBar title={t(SDev.smsLab)} backTo="/settings/dev" />
      <Page>
        <Field label={t(SDev.sender)} value={sender} onChange={setSender} dir="ltr" />
        <Field label={t(SDev.pasteSms)} value={body} onChange={setBody} multiline rows={5} />
        <Button onClick={run} disabled={!body.trim()}>{t(SDev.run)}</Button>
        {out && <pre className="pre">{Masker.forSharing(out).text}</pre>}
      </Page>
    </>
  )
}

function ErrorReport() {
  const d = useData()
  const { t } = useT()
  const report = [
    `Easy Life website ${__APP_VERSION__} (${__BUILD_TIME__})`,
    `Browser: ${navigator.userAgent}`,
    `Language: ${d.prefs.language ?? '-'} · modules: ${d.prefs.enabledModules.join(',')} · demo: ${d.prefs.demoMode}`,
    `Online: ${navigator.onLine} · standalone: ${matchMedia('(display-mode: standalone)').matches}`,
    '',
    ...d.errors.slice(-30).reverse().map((e) => `${new Date(e.at).toISOString().slice(0, 19)} [${e.where}] ${e.message}`),
  ].join('\n')
  return (
    <>
      <TopBar title={t(SDev.errorReport)} backTo="/settings/dev" />
      <Page>
        <div className="btnrow">
          <Button icon="copy" onClick={() => void copyText(report).then(() => toast(t(SCommon.copied)))}>{t(SDev.copyReport)}</Button>
          <Button variant="outline" icon="delete" onClick={() => act((x) => { x.errors = [] })}>{t(SDev.clearErrors)}</Button>
        </div>
        <pre className="pre">{report}</pre>
      </Page>
    </>
  )
}

function RouterView() {
  const { t } = useT()
  const [plans, setPlans] = useState<[TaskKey, RouteStep[]][]>([])
  useEffect(() => {
    void Promise.all((Object.keys(TASKS) as TaskKey[]).map(async (k) => [k, await router.plan(k)] as [TaskKey, RouteStep[]])).then(setPlans)
  }, [])
  return (
    <>
      <TopBar title={t(SDev.routerView)} backTo="/settings/dev" />
      <Page>
        {plans.map(([task, steps]) => (
          <Card key={task}>
            <h3 className="en">{task}{TASKS[task].sensitive ? ' 🔒' : ''}</h3>
            <ul className="en small" style={{ margin: '6px 0 0', paddingInlineStart: 18 }}>
              {steps.map((s) => (
                <li key={s.provider} style={{ color: s.willTry ? 'var(--safe)' : 'var(--on-surface-variant)' }}>
                  {s.provider}: {s.reason}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </Page>
    </>
  )
}
