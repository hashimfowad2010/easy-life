// Bills: list by state, detail, and the confirm screen every scanned or typed bill goes through
// (port of BillsScreen.kt, BillDetailScreen.kt and BillConfirmScreen.kt).
import { useEffect, useMemo, useState } from 'react'
import { logCorrections, router } from '../../app/ai'
import { createFromText, deleteDraft, isSample, scanKind } from '../../app/scan'
import { useDraftOcr } from '../../app/useDraft'
import { provenanceOf } from '../../core/ai/router'
import type { BillExtractResult } from '../../core/ai/schemas'
import { plainText } from '../../core/parse/textTools'
import { isLocalDate, isYearMonth, todayLd, ymAdd, ymOf } from '../../core/time'
import { billState, deleteBill, lateFee, markPaid, markUnpaid, saveConfirmedBill } from '../../data/repo'
import { act, useData } from '../../data/store'
import type { Provenance } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { SBills, SCommon, SLimits } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import { BarChart, Button, Card, ConfirmSheet, Empty, Field, IconButton, Page, SourceChip, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon } from '../../ui/icons'
import { go, useQuery } from '../../ui/router'
import { BillRow, billTypeLabel } from '../../ui/shared'
import { NotFound } from '../../App'
import { PagePreview, ReadingBox } from '../scan/ScanRoutes'

export default function BillsRoutes({ seg }: { seg: string[] }) {
  if (!seg[0]) return <BillsHome />
  if (seg[0] === 'new') return <BillConfirm />
  const id = Number(seg[0])
  return Number.isFinite(id) ? <BillDetail id={id} /> : <NotFound />
}

type Tab = 'UPCOMING' | 'OVERDUE' | 'PAID'

function BillsHome() {
  const d = useData()
  const { t, lang } = useT()
  const [tab, setTab] = useState<Tab>('UPCOMING')
  const today = todayLd()
  const all = d.bills
  const overdue = all.filter((b) => billState(b, today) === 'OVERDUE').length
  const shown = all
    .filter((b) => {
      const s = billState(b, today)
      return tab === 'UPCOMING' ? s === 'UPCOMING' || s === 'DUE_SOON' : s === tab
    })
    .sort((a, b) => (a.dueDate ?? '9999') < (b.dueDate ?? '9999') ? -1 : 1)
  const months = [5, 4, 3, 2, 1, 0].map((i) => ymAdd(ymOf(today), -i))
  const totals = months.map((m) => [m, all.filter((b) => b.billingMonth === m).reduce((s, b) => s + (b.amountWithinDue ?? 0), 0)] as const)
  return (
    <>
      <TopBar title={t(SBills.title)} backTo="/modules" />
      <Page>
        <div className="chips">
          <button type="button" className="chip select" aria-pressed={tab === 'UPCOMING'} onClick={() => setTab('UPCOMING')}>{t(SBills.upcoming)}</button>
          <button type="button" className="chip select" aria-pressed={tab === 'OVERDUE'} onClick={() => setTab('OVERDUE')}>{t(SBills.overdue)} <span className="num">({overdue})</span></button>
          <button type="button" className="chip select" aria-pressed={tab === 'PAID'} onClick={() => setTab('PAID')}>{t(SBills.paid)}</button>
        </div>
        {all.length === 0 && <Empty icon="receipt" title={t(SBills.empty)} body={t(SBills.emptyBody)} />}
        {shown.map((b) => (
          <BillRow key={b.id} bill={b} onClick={() => go(`/bills/${b.id}`)} onMarkPaid={() => act((x) => markPaid(x, b.id))} />
        ))}
        <Button variant="outline" icon="edit" onClick={() => go('/bills/new')}>{t(SBills.addManually)}</Button>
        {all.length >= 2 && totals.some(([, v]) => v > 0) && (
          <Card>
            <h3>{t(SBills.monthlyTotals)}</h3>
            <BarChart label={t(SBills.monthlyTotals)} bars={totals.map(([m, v]) => ({ label: Fmt.monthShort(m, lang), value: v, title: Fmt.rupees(v, lang) }))} />
          </Card>
        )}
        <button type="button" className="btn fab" onClick={() => go('/scan')}><Icon name="camera" /> {t(SBills.scanBill)}</button>
      </Page>
    </>
  )
}

function Labeled({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <>
      <span>{label}</span>
      <span style={color ? { color } : undefined}>{value}</span>
    </>
  )
}

/** "Payable within due date (Rs)" -> "Payable within due date" for read-only rows. */
const beforeParen = (s: string) => s.replace(/\s*[(（].*$/, '')

function BillDetail({ id }: { id: number }) {
  const d = useData()
  const { t, lang } = useT()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const bill = d.bills.find((b) => b.id === id)
  if (!bill) return <NotFound />
  const usage = bill.meterId != null ? d.usage.filter((u) => u.meterId === bill.meterId).sort((a, b) => (a.month < b.month ? -1 : 1)) : []
  const fee = lateFee(bill)
  const paid = billState(bill) === 'PAID'
  return (
    <>
      <TopBar title={bill.provider ?? t(SBills.title)} backTo="/bills" actions={<IconButton icon="delete" label={t(SBills.deleteBill)} onClick={() => setConfirmDelete(true)} />} />
      <Page>
        <BillRow bill={bill} onClick={() => undefined} />
        <div><SourceChip source={bill.source} isDemo={bill.isDemo} /></div>
        {bill.uncertainFields.length > 0 && bill.source !== 'MANUAL' && <div className="banner info"><Icon name="info" /><span>{t(SWeb.checkHighlighted)}</span></div>}
        <Card>
          <div className="kv">
            <Labeled label={t(SBills.billType)} value={t(billTypeLabel(bill.billType))} />
            {bill.billingMonth && <Labeled label={beforeParen(t(SBills.billingMonth))} value={Fmt.monthLong(bill.billingMonth, lang)} />}
            {bill.issueDate && <Labeled label={t(SBills.issueDate)} value={Fmt.date(bill.issueDate, lang)} />}
            {bill.dueDate && <Labeled label={t(SBills.dueDate)} value={Fmt.date(bill.dueDate, lang)} />}
            {bill.readingDate && <Labeled label={t(SBills.readingDate)} value={Fmt.date(bill.readingDate, lang)} />}
            {bill.amountWithinDue != null && <Labeled label={beforeParen(t(SBills.amountWithin))} value={Fmt.rupees(bill.amountWithinDue, lang)} />}
            {bill.amountAfterDue != null && <Labeled label={beforeParen(t(SBills.amountAfter))} value={Fmt.rupees(bill.amountAfterDue, lang)} />}
            {fee != null && <Labeled label={t(SBills.lateFee, '').trim()} value={Fmt.rupees(fee, lang)} color="var(--watch)" />}
            {bill.unitsConsumed != null && <Labeled label={t(SBills.units)} value={Fmt.units(bill.unitsConsumed, lang)} />}
            {bill.previousReading != null && <Labeled label={t(SBills.previousReading)} value={Fmt.number(bill.previousReading)} />}
            {bill.presentReading != null && <Labeled label={t(SBills.presentReading)} value={Fmt.number(bill.presentReading)} />}
            {bill.referenceNo && <Labeled label={beforeParen(t(SWeb.referenceNo))} value={Fmt.ltr(bill.referenceNo, lang)} />}
          </div>
        </Card>
        {usage.length > 0 && (
          <Card>
            <h3>{t(SBills.historyTitle)}</h3>
            <BarChart label={t(SBills.historyTitle)} limit={200} bars={usage.slice(-12).map((u, i) => ({ label: i % 2 === 0 ? Fmt.monthShort(u.month, lang) : '', value: u.units, over: u.units > 200, title: `${Fmt.month(u.month, lang)}: ${u.units}` }))} />
          </Card>
        )}
        <p className="small muted" style={{ margin: 0 }}>{t(SBills.reminders)}</p>
        <Button block icon="check" onClick={() => act((x) => (paid ? markUnpaid(x, bill.id) : markPaid(x, bill.id)))}>{t(paid ? SBills.markUnpaid : SBills.markPaid)}</Button>
        {bill.billType === 'electricity' && <Button block variant="outline" icon="bolt" onClick={() => go('/limits')}>{t(SBills.openLimits)}</Button>}
        {bill.ocrText?.trim() && (
          <Button block variant="outline" icon="translate" onClick={() => go(`/urdu?tab=1&draft=${createFromText(bill.ocrText!, null).id}`)}>{t(SCommon.showInUrdu)}</Button>
        )}
        <ConfirmSheet open={confirmDelete} title={t(SBills.deleteConfirm)} confirmLabel={t(SCommon.delete)} danger onClose={() => setConfirmDelete(false)} onConfirm={() => { act((x) => deleteBill(x, bill.id)); go('/bills', true) }} />
      </Page>
    </>
  )
}

const emptyExtract = (billType: string): BillExtractResult => ({
  billType, provider: null, referenceNo: null, billingMonth: null, issueDate: null, dueDate: null, readingDate: null,
  amountWithinDue: null, amountAfterDue: null, unitsConsumed: null, previousReading: null, presentReading: null,
  consumerStatusPrinted: 'unknown', history: [], confidence: 1, uncertainFields: [],
})

const digitsOnly = (s: string, max: number) => s.replace(/\D/g, '').slice(0, max)
const str = (n: number | null | undefined) => (n == null ? '' : String(Math.trunc(n)))

function BillConfirm() {
  const { t } = useT()
  const q = useQuery()
  const draftId = q.get('draft')
  const kindType = scanKind(q.get('kind')).billType ?? 'other'
  const { draft, status, progress } = useDraftOcr(draftId)
  const [extract, setExtract] = useState<BillExtractResult | null>(draftId ? null : emptyExtract(kindType))
  const [provenance, setProvenance] = useState<Provenance>('MANUAL')

  useEffect(() => {
    if (!draftId) {
      setExtract(emptyExtract(kindType))
      return
    }
    if (status === 'missing' || status === 'failed') {
      setExtract(emptyExtract(kindType))
      return
    }
    if (status !== 'ready' || !draft) return
    let alive = true
    void router.run('bill_extract', { text: draft.ocr ? plainText(draft.ocr) : draft.text, ocr: draft.ocr, images: draft.images }).then((r) => {
      if (!alive) return
      let x = r.value ?? emptyExtract(kindType)
      // The user's one-tap choice on the scan screen wins over a vague parse.
      if (x.billType === 'other' && kindType !== 'other') x = { ...x, billType: kindType }
      setExtract({ ...x, uncertainFields: [...new Set([...x.uncertainFields, ...r.uncertainFields])] })
      setProvenance(isSample(draft) ? 'DEMO' : provenanceOf(r.source))
    })
    return () => { alive = false }
  }, [draftId, status, draft]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <TopBar title={t(SBills.confirmTitle)} backTo="/bills" />
      <Page>
        {draft?.images[0] && <PagePreview image={draft.images[0]} />}
        {!extract ? (
          <ReadingBox progress={status === 'reading' ? progress : null} label={t(SWeb.readingBill)} />
        ) : (
          <BillForm key={JSON.stringify(extract).length + provenance} e0={extract} provenance={provenance} draftId={draft ? draft.id : null} ocrText={draft ? (draft.ocr ? plainText(draft.ocr) : draft.text) : null} />
        )}
      </Page>
    </>
  )
}

function BillForm({ e0, provenance, draftId, ocrText }: { e0: BillExtractResult; provenance: Provenance; draftId: string | null; ocrText: string | null }) {
  const { t } = useT()
  const unsure = useMemo(() => new Set(e0.uncertainFields), [e0])
  const [type, setType] = useState(e0.billType)
  const [provider, setProvider] = useState(e0.provider ?? '')
  const [reference, setReference] = useState(e0.referenceNo ?? '')
  const [month, setMonth] = useState(e0.billingMonth ?? '')
  const [issue, setIssue] = useState(e0.issueDate ?? '')
  const [due, setDue] = useState(e0.dueDate ?? '')
  const [readingDate, setReadingDate] = useState(e0.readingDate ?? '')
  const [within, setWithin] = useState(str(e0.amountWithinDue))
  const [after, setAfter] = useState(str(e0.amountAfterDue))
  const [units, setUnits] = useState(str(e0.unitsConsumed))
  const [prev, setPrev] = useState(str(e0.previousReading))
  const [present, setPresent] = useState(str(e0.presentReading))
  const [status, setStatus] = useState(e0.consumerStatusPrinted)
  const monthValid = month.trim() === '' || isYearMonth(month.trim())
  const electric = type === 'electricity'
  const num = (s: string) => (s.trim() ? Number(s) : null)
  const date = (s: string) => (isLocalDate(s) ? s : null)

  const save = () => {
    const edited: BillExtractResult = {
      ...e0,
      billType: type,
      provider: provider.trim() || null,
      referenceNo: reference.trim() || null,
      billingMonth: month.trim() || null,
      issueDate: date(issue),
      dueDate: date(due),
      readingDate: electric ? date(readingDate) : null,
      amountWithinDue: num(within),
      amountAfterDue: num(after),
      unitsConsumed: electric ? num(units) : null,
      previousReading: electric ? num(prev) : null,
      presentReading: electric ? num(present) : null,
      consumerStatusPrinted: status,
    }
    const pairs: [unknown, unknown][] = [
      [e0.provider, edited.provider], [e0.billingMonth, edited.billingMonth], [e0.issueDate, edited.issueDate], [e0.dueDate, edited.dueDate],
      [e0.readingDate, edited.readingDate], [e0.amountWithinDue, edited.amountWithinDue], [e0.amountAfterDue, edited.amountAfterDue],
      [e0.unitsConsumed, edited.unitsConsumed], [e0.presentReading, edited.presentReading], [e0.previousReading, edited.previousReading],
    ]
    const source: Provenance = draftId == null ? 'MANUAL' : provenance
    if (draftId != null) logCorrections('bill_extract', source, pairs.filter(([a, b]) => a !== b).length)
    const id = act((x) => saveConfirmedBill(x, edited, source, ocrText, source === 'DEMO'))
    deleteDraft(draftId)
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      // Just-in-time: reminders only become useful once there is a bill.
      toast(t(electric ? SBills.savedAndLinked : SBills.saved), { label: t(SBills.allow), run: () => void Notification.requestPermission() }, 8000)
    } else {
      toast(t(electric ? SBills.savedAndLinked : SBills.saved))
    }
    go(electric ? '/limits' : `/bills/${id}`, true)
  }

  return (
    <>
      {draftId && <div><SourceChip source={provenance} /></div>}
      <p style={{ margin: 0 }}>{t(SBills.confirmIntro)}</p>
      {unsure.size > 0 && <div className="banner warn"><Icon name="warning" /><span>{t(SWeb.checkHighlighted)}</span></div>}
      <div className="field"><label>{t(SBills.billType)}</label></div>
      <div className="chips">
        {SBills.types.map((k) => (
          <button key={k} type="button" className="chip select" aria-pressed={type === k} onClick={() => setType(k)}>{t(billTypeLabel(k))}</button>
        ))}
      </div>
      <Field label={t(SBills.provider)} value={provider} onChange={(v) => setProvider(v.slice(0, 60))} uncertain={unsure.has('provider')} />
      <Field
        label={t(SBills.billingMonth)}
        value={month}
        onChange={(v) => setMonth(v.slice(0, 7))}
        placeholder="2026-10"
        dir="ltr"
        uncertain={unsure.has('billingMonth') || !monthValid}
        error={!monthValid ? t(SBills.invalidDate) : undefined}
      />
      <Field label={t(SBills.issueDate)} type="date" value={issue} onChange={setIssue} uncertain={unsure.has('issueDate')} />
      <Field label={t(SBills.dueDate)} type="date" value={due} onChange={setDue} uncertain={unsure.has('dueDate') || !due} error={!due ? t(SBills.needDue) : undefined} />
      <Field label={t(SBills.amountWithin)} value={within} onChange={(v) => setWithin(digitsOnly(v, 8))} inputMode="numeric" dir="ltr" uncertain={unsure.has('amountWithinDue')} />
      <Field label={t(SBills.amountAfter)} value={after} onChange={(v) => setAfter(digitsOnly(v, 8))} inputMode="numeric" dir="ltr" uncertain={unsure.has('amountAfterDue')} />
      {electric && (
        <>
          <Field label={t(SBills.readingDate)} type="date" value={readingDate} onChange={setReadingDate} uncertain={unsure.has('readingDate')} />
          <Field label={t(SBills.units)} value={units} onChange={(v) => setUnits(digitsOnly(v, 6))} inputMode="numeric" dir="ltr" uncertain={unsure.has('unitsConsumed')} />
          <Field label={t(SBills.previousReading)} value={prev} onChange={(v) => setPrev(digitsOnly(v, 8))} inputMode="numeric" dir="ltr" uncertain={unsure.has('previousReading')} />
          <Field label={t(SBills.presentReading)} value={present} onChange={(v) => setPresent(digitsOnly(v, 8))} inputMode="numeric" dir="ltr" uncertain={unsure.has('presentReading')} />
          <div className="field"><label>{t(SBills.statusPrinted)}</label></div>
          <div className="chips">
            {(['protected', 'non_protected', 'unknown'] as const).map((k) => (
              <button key={k} type="button" className="chip select" aria-pressed={status === k} onClick={() => setStatus(k)}>
                {t(k === 'protected' ? SLimits.statusProtected : k === 'non_protected' ? SLimits.statusNonProtected : SCommon.unknown)}
              </button>
            ))}
          </div>
          {e0.history.length > 0 && <p style={{ margin: 0 }}>{t(SBills.historyFound, e0.history.length)}</p>}
        </>
      )}
      <Field label={t(SWeb.referenceNo)} value={reference} onChange={(v) => setReference(v.slice(0, 30))} dir="ltr" uncertain={unsure.has('referenceNo')} />
      <Button block disabled={!monthValid} onClick={save}>{t(SBills.save)}</Button>
    </>
  )
}

