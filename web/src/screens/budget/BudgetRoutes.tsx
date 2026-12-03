// Budget: month overview, transactions, review inbox, rules, budgets, banks + pasted bank messages, receipt confirm
// (port of BudgetScreen.kt, TransactionsScreen.kt, BudgetPages.kt, BankSetupScreen.kt, ReceiptConfirmScreen.kt).
// Bank passwords, PINs, OTPs and full account numbers are never asked for or stored: a bank is a name + optional last 4.
import { useEffect, useState, type ReactNode } from 'react'
import { router } from '../../app/ai'
import { pickFiles, readClipboard } from '../../app/files'
import { isUnlocked, lockSupported, markUnlocked, verifyLock } from '../../app/lock'
import { deleteDraft, isSample } from '../../app/scan'
import { useDraftOcr } from '../../app/useDraft'
import { firebaseConfigured } from '../../cloud/firebase'
import { provenanceOf } from '../../core/ai/router'
import type { ReceiptExtractResult } from '../../core/ai/schemas'
import { BANKS, bankById, changeVsPrevious, summarizeMonth, type RuleField } from '../../core/budget/budgetCore'
import { parseSegment } from '../../core/parse/shoppingList'
import { plainText } from '../../core/parse/textTools'
import { atTime, isLocalDate, ldtDate, nowLdt, todayLd, ymAdd, ymOf } from '../../core/time'
import { budgetRows, monthTx, openReviews } from '../../data/derived'
import {
  addAccount, addManualTransaction, createExclusionRule, deleteAccount, deleteCategoryRule, deleteExclusionRule, deleteTransaction,
  importCsv, ingestPasted, purgeRawMessages, recordPrices, resolveReview, saveTransaction, setBudget, setCategory, setExcluded,
  setRulePaused, toTx, type PasteSummary,
} from '../../data/repo'
import { act, useData } from '../../data/store'
import type { AppData, Category, Provenance, ReviewItem, Transaction } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { SBudget, SCommon, SScan, SShop } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import type { Txt } from '../../i18n/txt'
import { Button, Card, ConfirmSheet, DemoChip, Empty, Field, IconButton, Page, Sheet, SourceChip, Toggle, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon, type IconName } from '../../ui/icons'
import { back, go } from '../../ui/router'
import { budgetLine, catName, HBar, ModuleIcon } from '../../ui/shared'
import { NotFound } from '../../App'
import { PagePreview, ReadingBox } from '../scan/ScanRoutes'

export default function BudgetRoutes({ seg }: { seg: string[] }) {
  // A receipt being confirmed shows nothing already saved, so it is not behind the lock.
  if (seg[0] === 'receipt') return seg[1] ? <ReceiptConfirm draftId={seg[1]} /> : <NotFound />
  return <LockGate>{budgetPage(seg)}</LockGate>
}

function budgetPage(seg: string[]) {
  switch (seg[0] ?? '') {
    case '':
      return <BudgetHome />
    case 'tx':
      return seg[1] ? <TxDetail id={Number(seg[1])} /> : <Transactions />
    case 'review':
      return <ReviewInbox />
    case 'rules':
      return <Rules />
    case 'budgets':
      return <Budgets />
    case 'add':
      return <AddTransaction />
    case 'banks':
      return <Banks />
  }
  return <NotFound />
}

// ------------------------------------------------------------------ lock

/** Settings → "Ask for screen lock": fingerprint / face / PIN through WebAuthn. Stays unlocked while in use (5 min idle). */
function LockGate({ children }: { children: ReactNode }) {
  const d = useData()
  const { t } = useT()
  const [, rerender] = useState(0)
  const [busy, setBusy] = useState(false)
  const cred = d.prefs.budgetLock ? d.prefs.budgetLockCredential : null
  const locked = cred != null && !isUnlocked()
  useEffect(() => {
    if (cred != null && !locked) markUnlocked()
  })
  if (!locked) return <>{children}</>
  const unlock = async () => {
    setBusy(true)
    // Nothing to check against in this browser: like the app without a phone lock, don't block the user.
    const ok = !(await lockSupported()) || (await verifyLock(cred))
    setBusy(false)
    if (ok) {
      markUnlocked()
      rerender((n) => n + 1)
    }
  }
  return (
    <>
      <TopBar title={t(SBudget.title)} backTo="/modules" />
      <Page>
        <Empty icon="lock" title={t(SBudget.locked)}>
          <Button icon="lock" disabled={busy} onClick={() => void unlock()}>{t(SBudget.unlock)}</Button>
        </Empty>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ helpers

const CATEGORY_ICONS: Record<string, IconName> = {
  basket: 'cart', food: 'food', fuel: 'car', receipt: 'receipt', phone: 'device', school: 'school', health: 'health', bag: 'store',
  gift: 'star', heart: 'heart', home: 'today', swap: 'swap', cash: 'wallet', savings: 'wallet', other: 'more',
}

function CategoryBubble({ c, size = 40 }: { c: Category | null | undefined; size?: number }) {
  const color = c?.color ?? '#9E9E9E'
  return (
    <span className="icon-bubble" style={{ width: size, height: size, background: `${color}26`, color, flex: 'none' }} aria-hidden="true">
      <Icon name={CATEGORY_ICONS[c?.icon ?? 'other'] ?? 'more'} size={Math.round(size * 0.55)} />
    </span>
  )
}

const catMap = (d: AppData) => new Map(d.categories.map((c) => [c.key, c]))
const channelName = (ch: string): Txt => SBudget.channelNames[ch.toLowerCase() as keyof typeof SBudget.channelNames] ?? SBudget.channelNames.other
const txName = (tx: Transaction, t: (x: Txt) => string) => tx.merchant ?? tx.counterparty ?? t(channelName(tx.channel))
/** "−Rs 1,200" / "+Rs 500" kept left-to-right inside Urdu. */
const signed = (tx: Pick<Transaction, 'direction' | 'amount'>, lang: 'en' | 'ur') => Fmt.ltr((tx.direction === 'DEBIT' ? '−' : '+') + Fmt.rupees(tx.amount), lang)
const beforeParen = (s: string) => s.replace(/\s*[(（].*$/, '')

async function importCsvFile(t: (x: Txt, ...a: unknown[]) => string) {
  const files = await pickFiles('.csv,text/csv,text/comma-separated-values,text/plain')
  if (!files.length) return
  const text = await files[0].text()
  const n = act((x) => importCsv(x, text))
  toast(t(SBudget.imported, n))
}

// ------------------------------------------------------------------ home

function BudgetHome() {
  const d = useData()
  const { t, lang } = useT()
  const ym = ymOf(todayLd())
  const current = monthTx(d, ym)
  const sum = summarizeMonth(current.map(toTx), monthTx(d, ymAdd(ym, -1)).map(toTx))
  const change = changeVsPrevious(sum)
  const rows = budgetRows(d)
  const reviews = openReviews(d).length
  const cats = catMap(d)
  const maxCat = Math.max(1, ...sum.byCategory.map(([, v]) => v))
  return (
    <>
      <TopBar title={t(SBudget.title)} backTo="/modules" />
      <Page>
        {d.accounts.length === 0 && current.length === 0 && (
          <Card mod="BUDGET">
            <div className="row" style={{ gap: 12 }}>
              <ModuleIcon module="BUDGET" />
              <h2 style={{ margin: 0 }}>{t(SBudget.setupTitle)}</h2>
            </div>
            <p>{t(SBudget.setupBodyPaste)}</p>
            <div className="btnrow">
              <Button icon="add" onClick={() => go('/budget/banks')}>{t(SBudget.addBank)}</Button>
              <Button variant="outline" icon="upload" onClick={() => void importCsvFile(t)}>{t(SBudget.importCsv)}</Button>
            </div>
          </Card>
        )}
        <div>
          <h3 style={{ marginTop: 0 }}>{t(SBudget.thisMonth)} · {Fmt.monthLong(ym, lang)}</h3>
          <div className="stat-grid">
            <div className="stat"><div className="small muted">{t(SBudget.spent)}</div><div className="v num">{Fmt.rupees(sum.spent, lang)}</div></div>
            <div className="stat"><div className="small muted">{t(SBudget.received)}</div><div className="v num" style={{ color: 'var(--safe)' }}>{Fmt.rupees(sum.received, lang)}</div></div>
          </div>
          {change != null && (
            <p className="small" style={{ margin: '6px 0 0', color: change > 0.1 ? 'var(--watch)' : 'var(--on-surface-variant)' }}>
              {t(SBudget.vsLastMonth, Fmt.ltr((change >= 0 ? '+' : '') + Fmt.percent(change, 'en'), lang))}
            </p>
          )}
        </div>
        {reviews > 0 && (
          <Card onClick={() => go('/budget/review')} style={{ background: 'color-mix(in srgb, var(--watch) 14%, var(--surface-low))' }}>
            <div className="row" style={{ gap: 10 }}>
              <Icon name="inbox" />
              <strong>{t(SBudget.review)} <span className="num">({reviews})</span></strong>
            </div>
          </Card>
        )}
        <div className="row between">
          <h3 style={{ margin: 0 }}>{t(SBudget.budgets)}</h3>
          <Button variant="text" small onClick={() => go('/budget/budgets')}>{t(SBudget.setBudget)}</Button>
        </div>
        {rows.length === 0 && <p className="muted" style={{ margin: 0 }}>{t(SBudget.noBudgets)}</p>}
        {rows.map(({ category, status }) => (
          <Card key={category.key}>
            <HBar
              label={catName(category, lang)}
              value={t(SBudget.budgetLine, Fmt.rupees(status.usedSoFar, lang), Fmt.rupees(status.limit, lang))}
              fraction={status.limit > 0 ? status.usedSoFar / status.limit : 0}
              risk={status.risk}
            />
            <p className="small" style={{ margin: '6px 0 0' }}>{budgetLine(status, catName(category, lang), lang)}</p>
          </Card>
        ))}
        {sum.byCategory.length > 0 && (
          <>
            <h3 style={{ margin: 0 }}>{t(SBudget.byCategory)}</h3>
            <Card>
              <div style={{ display: 'grid', gap: 10 }}>
                {sum.byCategory.map(([key, amount]) => {
                  const c = cats.get(key)
                  return <HBar key={key} label={c ? catName(c, lang) : key} value={Fmt.rupees(amount, lang)} fraction={amount / maxCat} color={c?.color} />
                })}
              </div>
            </Card>
            <h3 style={{ margin: 0 }}>{t(SBudget.topMerchants)}</h3>
            <Card>
              <div className="kv">
                {sum.topMerchants.map(([name, amount]) => (
                  <Pair key={name} a={name} b={Fmt.rupees(amount, lang)} />
                ))}
              </div>
            </Card>
          </>
        )}
        <Button block variant="outline" icon="history" onClick={() => go('/budget/tx')}>{t(SBudget.transactions)}</Button>
        <Button block variant="outline" icon="wallet" onClick={() => go('/budget/banks')}>{t(SBudget.banksTitle)}</Button>
        <Button block variant="outline" icon="rule" onClick={() => go('/budget/rules')}>{t(SBudget.rules)}</Button>
        <Button block variant="outline" icon="upload" onClick={() => void importCsvFile(t)}>{t(SBudget.importCsv)}</Button>
        <Button block variant="outline" icon="camera" onClick={() => go('/scan')}>{t(SBudget.scanReceipt)}</Button>
        <button type="button" className="btn fab" onClick={() => go('/budget/add')}><Icon name="add" /> {t(SBudget.addManually)}</button>
      </Page>
    </>
  )
}

function Pair({ a, b }: { a: ReactNode; b: ReactNode }) {
  return (
    <>
      <span>{a}</span>
      <span className="num">{b}</span>
    </>
  )
}

// ------------------------------------------------------------------ transactions

function TxRow({ tx, cat, selecting, selected, onOpen, onSelect, onToggleExclude }: {
  tx: Transaction; cat: Category | undefined; selecting: boolean; selected: boolean; onOpen: () => void; onSelect: () => void; onToggleExclude: () => void
}) {
  const { t, lang } = useT()
  const name = txName(tx, t)
  return (
    <div className={`item${tx.excluded ? ' excluded' : ''}`} style={selected ? { background: 'var(--secondary-container)' } : undefined}>
      {selecting ? <input type="checkbox" className="checkbox" checked={selected} onChange={onSelect} aria-label={name} /> : <CategoryBubble c={cat} />}
      <button type="button" className="main" onClick={selecting ? onSelect : onOpen} style={{ background: 'none', border: 0, padding: 0, textAlign: 'start', color: 'inherit', cursor: 'pointer', font: 'inherit' }}>
        <span className="title" style={{ display: 'block' }}>{name}</span>
        <span className="sub" style={{ display: 'block' }}>{[catName(cat, lang), Fmt.dateTime(tx.timestamp, lang)].filter(Boolean).join(' · ')}</span>
        {tx.excluded && <span className="sub" style={{ display: 'block' }}>{t(SBudget.excludedNote)}</span>}
      </button>
      <div style={{ textAlign: 'end', display: 'grid', justifyItems: 'end', gap: 2 }}>
        <span className="amount num" style={{ fontWeight: 700, color: tx.direction === 'DEBIT' ? undefined : 'var(--safe)' }}>{signed(tx, lang)}</span>
        {(tx.isDemo || tx.source === 'DEMO') && <DemoChip />}
        {!selecting && <button type="button" className="btn text small" onClick={onToggleExclude}>{t(tx.excluded ? SBudget.include : SBudget.exclude)}</button>}
      </div>
    </div>
  )
}

function Transactions() {
  const d = useData()
  const { t } = useT()
  const [excludedOnly, setExcludedOnly] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [limit, setLimit] = useState(100)
  const cats = catMap(d)
  const all = [...d.transactions].sort((a, b) => b.timestamp - a.timestamp)
  const shown = excludedOnly ? all.filter((x) => x.excluded) : all
  const toggle = (tx: Transaction) => {
    const nowExcluded = !tx.excluded
    act((x) => setExcluded(x, [tx.id], nowExcluded))
    toast(t(nowExcluded ? SBudget.excludedSnack : SBudget.includedSnack), { label: t(SCommon.undo), run: () => act((x) => setExcluded(x, [tx.id], !nowExcluded)) })
  }
  const pick = (id: number) => setSelected((s) => {
    const n = new Set(s)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  })
  const stopSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const bulk = (excluded: boolean) => {
    act((x) => setExcluded(x, [...selected], excluded))
    stopSelecting()
  }
  return (
    <>
      <TopBar
        title={selecting ? t(SBudget.selected, selected.size) : t(SBudget.transactions)}
        backTo="/budget"
        actions={selecting ? <IconButton icon="close" label={t(SCommon.cancel)} onClick={stopSelecting} /> : all.length > 0 ? <Button variant="text" small onClick={() => setSelecting(true)}>{t(SWeb.selectMany)}</Button> : null}
      />
      <Page>
        <div className="chips">
          <button type="button" className="chip select" aria-pressed={!excludedOnly} onClick={() => setExcludedOnly(false)}>{t(SBudget.all)}</button>
          <button type="button" className="chip select" aria-pressed={excludedOnly} onClick={() => setExcludedOnly(true)}>
            {t(SBudget.excludedFilter)} <span className="num">({all.filter((x) => x.excluded).length})</span>
          </button>
        </div>
        {selecting && (
          <div className="btnrow" style={{ position: 'sticky', top: 'calc(var(--topbar-h, 56px) + 4px)', zIndex: 5 }}>
            <Button disabled={!selected.size} onClick={() => bulk(true)}>{t(SBudget.excludeSelected)}</Button>
            <Button variant="tonal" disabled={!selected.size} onClick={() => bulk(false)}>{t(SBudget.includeSelected)}</Button>
          </div>
        )}
        {shown.length === 0 ? (
          <p className="muted">{t(SCommon.nothingHereYet)}</p>
        ) : (
          <Card>
            <div className="list">
              {shown.slice(0, limit).map((tx) => (
                <TxRow
                  key={tx.id}
                  tx={tx}
                  cat={cats.get(tx.category)}
                  selecting={selecting}
                  selected={selected.has(tx.id)}
                  onOpen={() => go(`/budget/tx/${tx.id}`)}
                  onSelect={() => pick(tx.id)}
                  onToggleExclude={() => toggle(tx)}
                />
              ))}
            </div>
          </Card>
        )}
        {shown.length > limit && <Button variant="outline" onClick={() => setLimit((n) => n + 100)}>{t(SWeb.showMore)}</Button>}
      </Page>
    </>
  )
}

function TxDetail({ id }: { id: number }) {
  const d = useData()
  const { t, lang } = useT()
  const tx = d.transactions.find((x) => x.id === id)
  const [notes, setNotes] = useState(tx?.notes ?? '')
  const [askAlways, setAskAlways] = useState<string | null>(null)
  const [similar, setSimilar] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (!tx) return <NotFound />
  const cats = [...d.categories].sort((a, b) => a.sortOrder - b.sortOrder)
  const pickCategory = (key: string) => {
    if (key === tx.category) return
    if (tx.merchant || tx.counterparty) setAskAlways(key)
    else act((x) => setCategory(x, tx.id, key, false))
  }
  const askCat = askAlways ? cats.find((c) => c.key === askAlways) : undefined
  return (
    <>
      <TopBar title={txName(tx, t)} backTo="/budget/tx" actions={<IconButton icon="delete" label={t(SCommon.delete)} onClick={() => setConfirmDelete(true)} />} />
      <Page>
        <Card>
          <div className="kv">
            <Pair a={beforeParen(t(SBudget.money))} b={signed(tx, lang)} />
            <Pair a={t(SCommon.date)} b={Fmt.dateTime(tx.timestamp, lang)} />
            {tx.merchant && <Pair a={t(SBudget.payee)} b={tx.merchant} />}
            {tx.counterparty && <Pair a={t(SBudget.payee)} b={tx.counterparty} />}
            <Pair a={t(SBudget.byChannel, '').trim().replace(/[:：]$/, '')} b={t(channelName(tx.channel))} />
            {tx.accountLabel && <Pair a={t(SBudget.banksTitle)} b={tx.accountLabel} />}
            {tx.balanceAfter != null && <Pair a={t(SBudget.balance)} b={Fmt.rupees(tx.balanceAfter, lang)} />}
          </div>
          <div style={{ marginTop: 10 }}><SourceChip source={tx.source} isDemo={tx.isDemo} /></div>
        </Card>
        {tx.excluded ? (
          <Button block onClick={() => act((x) => setExcluded(x, [tx.id], false))}>{t(SBudget.include)}</Button>
        ) : (
          <Button block variant="outline" onClick={() => { act((x) => setExcluded(x, [tx.id], true)); toast(t(SBudget.excludedSnack)) }}>{t(SBudget.exclude)}</Button>
        )}
        <Button variant="text" onClick={() => setSimilar(true)}>{t(SBudget.excludeSimilar)}</Button>
        <h3 style={{ margin: 0 }}>{t(SBudget.category)}</h3>
        <div className="chips">
          {cats.map((c) => (
            <button key={c.key} type="button" className="chip select" aria-pressed={tx.category === c.key} onClick={() => pickCategory(c.key)}>{catName(c, lang)}</button>
          ))}
        </div>
        <Field label={t(SBudget.notes)} value={notes} onChange={(v) => setNotes(v.slice(0, 200))} multiline rows={3} />
        <Button variant="tonal" onClick={() => { act((x) => { const y = x.transactions.find((z) => z.id === tx.id); if (y) y.notes = notes.trim() || null }); toast(t(SCommon.saved)) }}>{t(SCommon.save)}</Button>
      </Page>
      <Sheet open={askAlways != null} onClose={() => setAskAlways(null)} title={t(SBudget.alwaysCategory, tx.merchant ?? tx.counterparty ?? '', askCat ? catName(askCat, lang) : askAlways ?? '')}>
        <div className="btnrow">
          <Button onClick={() => { act((x) => setCategory(x, tx.id, askAlways!, true)); setAskAlways(null) }}>{t(SBudget.always)}</Button>
          <Button variant="outline" onClick={() => { act((x) => setCategory(x, tx.id, askAlways!, false)); setAskAlways(null) }}>{t(SBudget.justThisOne)}</Button>
        </div>
      </Sheet>
      {similar && <ExcludeSimilarSheet tx={tx} onClose={() => setSimilar(false)} />}
      <ConfirmSheet open={confirmDelete} title={t(SCommon.delete) + '?'} confirmLabel={t(SCommon.delete)} danger onClose={() => setConfirmDelete(false)} onConfirm={() => { act((x) => deleteTransaction(x, tx.id)); go('/budget/tx', true) }} />
    </>
  )
}

function ExcludeSimilarSheet({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const { t } = useT()
  const options: [RuleField, string, string][] = []
  if (tx.counterparty) options.push(['COUNTERPARTY', tx.counterparty, t(SBudget.byCounterparty, tx.counterparty)])
  if (tx.merchant) options.push(['MERCHANT', tx.merchant, t(SBudget.byMerchant, tx.merchant)])
  options.push(['CHANNEL', tx.channel.toLowerCase(), t(SBudget.byChannel, t(channelName(tx.channel)))])
  if (tx.accountId != null) options.push(['ACCOUNT', String(tx.accountId), t(SBudget.byAccount, tx.accountLabel ?? String(tx.accountId))])
  const [choice, setChoice] = useState(0)
  const [step, setStep] = useState(0)
  const confirm = (past: boolean) => {
    const [field, value] = options[choice]
    act((x) => createExclusionRule(x, field, value, past))
    toast(t(SBudget.excludedSnack))
    onClose()
  }
  return (
    <Sheet open onClose={onClose} title={t(step === 0 ? SBudget.similarTitle : SBudget.applyPast)}>
      {step === 0 ? (
        <>
          <div style={{ display: 'grid', gap: 6 }}>
            {options.map(([field, , label], i) => (
              <button key={field} type="button" className="chip select" aria-pressed={choice === i} onClick={() => setChoice(i)} style={{ justifyContent: 'flex-start' }}>{label}</button>
            ))}
          </div>
          <div className="btnrow" style={{ marginTop: 12 }}>
            <Button variant="outline" onClick={onClose}>{t(SCommon.cancel)}</Button>
            <Button onClick={() => setStep(1)}>{t(SCommon.next)}</Button>
          </div>
        </>
      ) : (
        <div className="btnrow">
          <Button onClick={() => confirm(true)}>{t(SBudget.applyPastYes)}</Button>
          <Button variant="outline" onClick={() => confirm(false)}>{t(SBudget.applyFutureOnly)}</Button>
        </div>
      )}
    </Sheet>
  )
}

// ------------------------------------------------------------------ review inbox, rules, budgets, add

function ReviewInbox() {
  const d = useData()
  const { t } = useT()
  const items = openReviews(d)
  return (
    <>
      <TopBar title={t(SBudget.reviewInbox)} backTo="/budget" />
      <Page>
        {items.length === 0 && <Empty icon="inbox" title={t(SBudget.reviewEmpty)} />}
        {items.map((item) => <ReviewCard key={item.id} item={item} />)}
      </Page>
    </>
  )
}

function ReviewCard({ item }: { item: ReviewItem }) {
  const d = useData()
  const { t, lang } = useT()
  const tx = item.refId != null ? d.transactions.find((x) => x.id === item.refId) : undefined
  const bill = item.kind === 'BILL_PAYMENT_MATCH' && item.refId2 != null ? d.bills.find((b) => b.id === item.refId2) : undefined
  const amount = tx ? Fmt.rupees(tx.amount, lang) : ''
  const resolve = (accept: boolean) => act((x) => resolveReview(x, item.id, accept))
  let title: string
  let body: string
  let actions: ReactNode
  switch (item.kind) {
    case 'SELF_TRANSFER':
    case 'REFUND':
      title = t(item.kind === 'REFUND' ? SBudget.reviewRefund : SBudget.reviewSelfTransfer)
      body = t(item.kind === 'REFUND' ? SBudget.reviewRefundBody : SBudget.reviewSelfTransferBody, amount)
      actions = (
        <>
          <Button small onClick={() => resolve(true)}>{t(SBudget.yesExcludeBoth)}</Button>
          <Button small variant="text" onClick={() => resolve(false)}>{t(SBudget.dismiss)}</Button>
        </>
      )
      break
    case 'BILL_PAYMENT_MATCH':
      title = t(SBudget.reviewBillPaid)
      body = t(SBudget.reviewBillPaidBody, amount, tx ? Fmt.shortDate(ldtDate(tx.timestamp), lang) : '', bill?.provider ?? '')
      actions = (
        <>
          <Button small onClick={() => resolve(true)}>{t(SBudget.yesMarkPaid)}</Button>
          <Button small variant="text" onClick={() => resolve(false)}>{t(SBudget.dismiss)}</Button>
        </>
      )
      break
    case 'SMS':
      title = t(SWeb.reviewUnknownSmsWeb)
      body = item.title + (item.payload ? '\n' + item.payload : '')
      actions = (
        <>
          <Button small onClick={() => { resolve(false); go('/budget/add') }}>{t(SBudget.addAsTransaction)}</Button>
          <Button small variant="text" onClick={() => resolve(false)}>{t(SCommon.done)}</Button>
        </>
      )
      break
    default:
      title = t(SBudget.reviewLowConfidence)
      body = [tx ? txName(tx, t) : null, amount].filter(Boolean).join(' · ')
      actions = (
        <>
          {tx && <Button small variant="tonal" onClick={() => go(`/budget/tx/${tx.id}`)}>{t(SCommon.edit)}</Button>}
          <Button small variant="text" onClick={() => resolve(false)}>{t(SCommon.done)}</Button>
        </>
      )
  }
  return (
    <Card>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {item.isDemo && <DemoChip />}
      </div>
      <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{body}</p>
      <div className="btnrow">{actions}</div>
    </Card>
  )
}

function Rules() {
  const d = useData()
  const { t, lang } = useT()
  const cats = catMap(d)
  const label = (field: string, value: string) =>
    field === 'COUNTERPARTY' ? t(SBudget.byCounterparty, value)
      : field === 'MERCHANT' ? t(SBudget.byMerchant, value)
        : field === 'CHANNEL' ? t(SBudget.byChannel, t(channelName(value)))
          : t(SBudget.byAccount, d.accounts.find((a) => String(a.id) === value)?.nickname ?? value)
  return (
    <>
      <TopBar title={t(SBudget.rules)} backTo="/budget" />
      <Page>
        <p style={{ margin: 0 }}>{t(SBudget.rulesIntro)}</p>
        <h3 style={{ margin: 0 }}>{t(SBudget.exclude)}</h3>
        {d.exclusionRules.length === 0 && d.categoryRules.length === 0 && <p className="muted" style={{ margin: 0 }}>{t(SBudget.noRules)}</p>}
        {d.exclusionRules.length > 0 && (
          <Card>
            <div className="list">
              {d.exclusionRules.map((r) => (
                <div key={r.id} className="item">
                  <div className="main">
                    <span className="title" style={{ display: 'block' }}>{label(r.field, r.value)}</span>
                    {r.paused && <span className="sub">{t(SBudget.pause)}</span>}
                  </div>
                  <Button small variant="text" onClick={() => act((x) => setRulePaused(x, r.id, !r.paused))}>{t(r.paused ? SBudget.resume : SBudget.pause)}</Button>
                  <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => act((x) => deleteExclusionRule(x, r.id))} />
                </div>
              ))}
            </div>
          </Card>
        )}
        <h3 style={{ margin: 0 }}>{t(SBudget.category)}</h3>
        {d.categoryRules.length > 0 && (
          <Card>
            <div className="list">
              {d.categoryRules.map((r) => (
                <div key={r.id} className="item">
                  <CategoryBubble c={cats.get(r.category)} size={36} />
                  <div className="main">
                    <span className="title" style={{ display: 'block' }}>{r.pattern}</span>
                    <span className="sub">{catName(cats.get(r.category), lang) || r.category}</span>
                  </div>
                  <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => act((x) => deleteCategoryRule(x, r.id))} />
                </div>
              ))}
            </div>
          </Card>
        )}
      </Page>
    </>
  )
}

function Budgets() {
  const d = useData()
  const { t, lang } = useT()
  const [editing, setEditing] = useState<Category | null>(null)
  const [amount, setAmount] = useState('')
  const open = (c: Category) => {
    setEditing(c)
    setAmount(c.monthlyBudget != null ? String(Math.trunc(c.monthlyBudget)) : '')
  }
  const cats = [...d.categories].filter((c) => c.key !== 'income' && c.key !== 'transfers').sort((a, b) => a.sortOrder - b.sortOrder)
  return (
    <>
      <TopBar title={t(SBudget.budgets)} backTo="/budget" />
      <Page>
        <p style={{ margin: 0 }}>{t(SBudget.noBudgets)}</p>
        <Card>
          <div className="list">
            {cats.map((c) => (
              <div key={c.key} className="item">
                <CategoryBubble c={c} size={36} />
                <span className="main title">{catName(c, lang)}</span>
                <Button small variant="text" onClick={() => open(c)}>{c.monthlyBudget != null ? Fmt.rupees(c.monthlyBudget, lang) : t(SBudget.setBudget)}</Button>
              </div>
            ))}
          </div>
        </Card>
      </Page>
      <Sheet open={editing != null} onClose={() => setEditing(null)} title={editing ? t(SBudget.budgetFor, catName(editing, lang)) : ''}>
        <Field label={t(SBudget.money)} value={amount} onChange={(v) => setAmount(v.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" dir="ltr" autoFocus />
        <div className="btnrow" style={{ marginTop: 12 }}>
          <Button onClick={() => { act((x) => setBudget(x, editing!.key, amount ? Number(amount) : null)); setEditing(null) }}>{t(SCommon.save)}</Button>
          {editing?.monthlyBudget != null && <Button variant="outline" onClick={() => { act((x) => setBudget(x, editing!.key, null)); setEditing(null) }}>{t(SCommon.delete)}</Button>}
        </div>
      </Sheet>
    </>
  )
}

function AddTransaction() {
  const d = useData()
  const { t, lang } = useT()
  const [debit, setDebit] = useState(true)
  const [amount, setAmount] = useState('')
  const [payee, setPayee] = useState('')
  const [category, setCategoryKey] = useState('other')
  const [date, setDate] = useState(todayLd())
  const [notes, setNotes] = useState('')
  const value = Number(amount)
  const save = () => {
    const day = isLocalDate(date) ? date : todayLd()
    act((x) => addManualTransaction(x, { amount: value, debit, at: day === todayLd() ? nowLdt() : atTime(day, 12), name: payee, category, accountId: null, notes: notes.trim() || null }))
    toast(t(SBudget.saved))
    back('/budget')
  }
  return (
    <>
      <TopBar title={t(SBudget.addManually)} backTo="/budget" />
      <Page>
        <div className="chips">
          <button type="button" className="chip select" aria-pressed={debit} onClick={() => setDebit(true)}>{t(SBudget.moneyOut)}</button>
          <button type="button" className="chip select" aria-pressed={!debit} onClick={() => { setDebit(false); if (category === 'other') setCategoryKey('income') }}>{t(SBudget.moneyIn)}</button>
        </div>
        <Field label={t(SBudget.money)} value={amount} onChange={(v) => setAmount(v.replace(/[^\d.]/g, '').slice(0, 10))} inputMode="decimal" dir="ltr" autoFocus />
        <Field label={t(SBudget.payee)} value={payee} onChange={(v) => setPayee(v.slice(0, 40))} />
        <div className="field"><label>{t(SBudget.category)}</label></div>
        <div className="chips">
          {[...d.categories].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => (
            <button key={c.key} type="button" className="chip select" aria-pressed={category === c.key} onClick={() => setCategoryKey(c.key)}>{catName(c, lang)}</button>
          ))}
        </div>
        <Field label={t(SCommon.date)} type="date" value={date} onChange={setDate} />
        <Field label={t(SBudget.notes)} value={notes} onChange={(v) => setNotes(v.slice(0, 200))} multiline rows={3} />
        <Button block disabled={!(value > 0)} onClick={save}>{t(SCommon.save)}</Button>
      </Page>
    </>
  )
}

// ------------------------------------------------------------------ banks + pasted messages

function Banks() {
  const d = useData()
  const { t, lang } = useT()
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [result, setResult] = useState<PasteSummary | null>(null)
  const add = () => {
    if (!text.trim()) return
    setResult(act((x) => ingestPasted(x, text)))
    setText('')
  }
  return (
    <>
      <TopBar title={t(SBudget.banksTitle)} backTo="/budget" />
      <Page>
        {d.accounts.length > 0 && (
          <Card>
            <div className="list">
              {d.accounts.map((a) => {
                const bank = bankById(a.bankId)
                return (
                  <div key={a.id} className="item">
                    <Icon name="wallet" />
                    <div className="main">
                      <span className="title" style={{ display: 'block' }}>{a.nickname}</span>
                      <span className="sub">{(lang === 'ur' ? bank.nameUr : bank.nameEn) + (a.last4 ? ` ··${a.last4}` : '')}</span>
                    </div>
                    {a.isDemo && <DemoChip />}
                    <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => act((x) => deleteAccount(x, a.id))} />
                  </div>
                )
              })}
            </div>
          </Card>
        )}
        <Button variant="outline" icon="add" onClick={() => setAdding(true)}>{t(SBudget.addBank)}</Button>

        <h3 style={{ margin: 0 }}>{t(SBudget.pasteTitle)}</h3>
        <Card>
          <p style={{ marginTop: 0 }}>{t(SWeb.pasteBodyWeb)}</p>
          <Field label={t(SBudget.pasteHint)} value={text} onChange={(v) => setText(v.slice(0, 20_000))} multiline rows={5} />
          <div className="btnrow" style={{ marginTop: 8 }}>
            <Button variant="tonal" icon="paste" onClick={() => void readClipboard().then((c) => c && setText((s) => (s.trim() ? s + '\n\n' : '') + c.slice(0, 20_000)))}>{t(SWeb.pasteFromClipboard)}</Button>
            <Button disabled={!text.trim()} onClick={add}>{t(SBudget.pasteAdd)}</Button>
          </div>
        </Card>
        {result && <PasteResult r={result} />}
        <p className="small muted" style={{ margin: 0 }}>{t(SWeb.androidAppNote)}</p>

        <Card>
          <Toggle label={t(SWeb.keepRawWeb)} sub={t(SBudget.keepRawNote)} checked={d.prefs.keepRawSms} onChange={(v) => act((x) => { x.prefs.keepRawSms = v })} />
        </Card>
        <Button variant="outline" icon="delete" onClick={() => { act(purgeRawMessages); toast(t(SBudget.purged)) }}>{t(SBudget.purgeRaw)}</Button>
        <p className="small muted" style={{ margin: 0 }}>{t(SBudget.purgeRawNote)}</p>
      </Page>
      {adding && <AddBankSheet onClose={() => setAdding(false)} />}
    </>
  )
}

export function PasteResult({ r }: { r: PasteSummary }) {
  const { t } = useT()
  return (
    <>
      {r.added + r.toReview > 0 ? (
        <div className="banner info"><Icon name="check" /><span>{t(SBudget.pasteResult, r.added, r.toReview)}</span></div>
      ) : r.securityDiscarded === 0 ? (
        <div className="banner warn"><Icon name="warning" /><span>{t(SBudget.pasteNothing)}</span></div>
      ) : null}
      {r.securityDiscarded > 0 && <div className="banner info"><Icon name="shield" /><span>{t(SBudget.otpDiscarded, r.securityDiscarded)}</span></div>}
    </>
  )
}

function AddBankSheet({ onClose }: { onClose: () => void }) {
  const { t, lang } = useT()
  const [bank, setBank] = useState('HBL')
  const [nickname, setNickname] = useState('')
  const [last4, setLast4] = useState('')
  return (
    <Sheet open onClose={onClose} title={t(SBudget.pickBank)}>
      <div className="chips">
        {BANKS.map((b) => (
          <button key={b.id} type="button" className="chip select" aria-pressed={bank === b.id} onClick={() => setBank(b.id)}>{lang === 'ur' ? b.nameUr : b.nameEn}</button>
        ))}
      </div>
      <Field label={t(SBudget.nickname)} value={nickname} onChange={(v) => setNickname(v.slice(0, 30))} />
      <Field label={t(SBudget.last4)} value={last4} onChange={(v) => setLast4(v.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" dir="ltr" help={t(SBudget.last4Note)} />
      <div className="btnrow" style={{ marginTop: 12 }}>
        <Button variant="outline" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button onClick={() => { act((x) => addAccount(x, bank, nickname, last4 || null)); onClose() }}>{t(SCommon.add)}</Button>
      </div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ receipt / price tag confirm

function ReceiptConfirm({ draftId }: { draftId: string }) {
  const { t } = useT()
  const { draft, status, progress } = useDraftOcr(draftId)
  const [res, setRes] = useState<{ r: ReceiptExtractResult | null; prov: Provenance } | null>(null)
  useEffect(() => {
    if (status === 'missing' || status === 'failed') {
      setRes({ r: null, prov: 'ON_DEVICE' })
      return
    }
    if (status !== 'ready' || !draft) return
    let alive = true
    const sample = isSample(draft)
    void router.run('receipt_extract', { text: draft.ocr ? plainText(draft.ocr) : draft.text, ocr: draft.ocr, images: draft.images }, sample ? 'ON_DEVICE' : undefined).then((r) => {
      if (!alive) return
      const value = r.value ? { ...r.value, uncertainFields: [...new Set([...r.value.uncertainFields, ...r.uncertainFields])] } : null
      setRes({ r: value, prov: sample ? 'DEMO' : provenanceOf(r.source) })
    })
    return () => { alive = false }
  }, [status, draft])
  return (
    <>
      <TopBar title={t(SBudget.receiptTitle)} backTo="/scan" />
      <Page>
        {draft?.images[0] && <PagePreview image={draft.images[0]} />}
        {!res ? (
          <ReadingBox progress={status === 'reading' ? progress : null} />
        ) : (
          <ReceiptForm r={res.r} prov={res.prov} isPriceTag={draft?.kind === 'price_tag'} draftId={draftId} />
        )}
      </Page>
    </>
  )
}

function ReceiptForm({ r, prov, isPriceTag, draftId }: { r: ReceiptExtractResult | null; prov: Provenance; isPriceTag: boolean; draftId: string }) {
  const d = useData()
  const { t, lang } = useT()
  const unsure = new Set(r?.uncertainFields ?? [])
  const consent = d.prefs.communityPricesConsent
  const [store, setStore] = useState(r?.storeName ?? '')
  const [area, setArea] = useState(r?.storeArea ?? '')
  const [total, setTotal] = useState(r?.total != null ? String(Math.trunc(r.total)) : '')
  const [addToBudget, setAddToBudget] = useState(!isPriceTag)
  const [share, setShare] = useState(consent === true && firebaseConfigured)
  const [askConsent, setAskConsent] = useState(false)
  const totalValue = total.trim() ? Number(total) : null
  const isDemo = prov === 'DEMO'

  const setConsent = (v: boolean) => {
    act((x) => { x.prefs.communityPricesConsent = v })
    setShare(v)
    setAskConsent(false)
  }
  const save = () => {
    if (!r) return
    const date = r.date && isLocalDate(r.date) ? r.date : todayLd()
    const n = act((x) => {
      if (addToBudget && totalValue != null && totalValue > 0) {
        saveTransaction(
          x,
          { id: 0, at: date === todayLd() ? nowLdt() : atTime(date, 12), amount: totalValue, debit: true, counterparty: null, merchant: store.trim() || null, channel: 'cash', accountId: null, category: 'groceries', excluded: false },
          { origin: 'RECEIPT', source: prov, category: 'groceries', isDemo },
        )
      }
      // Each recognised item becomes a price observation (pack size from the receipt line, else one packet).
      const observed = r.items.flatMap((item) => {
        const parsed = parseSegment(item.name)
        if (!parsed?.recognized || item.lineTotal == null) return []
        const perPack = item.lineTotal / (item.qty > 0 ? item.qty : 1)
        return [{ itemKey: parsed.itemKey, itemName: item.name.trim() || parsed.nameEn, pricePkr: perPack, packSize: item.packSize ?? 1, unit: item.unit ?? 'packet' }]
      })
      return observed.length && store.trim() ? recordPrices(x, store, area.trim() || null, observed, share && !isDemo, isDemo) : 0
    })
    deleteDraft(draftId)
    toast(t(SShop.pricesSaved, n))
    go('/budget', true)
  }

  return (
    <>
      <div><SourceChip source={prov} /></div>
      {(!r || r.items.length === 0) && <div className="banner warn"><Icon name="warning" /><span>{t(SScan.nothingRead)}</span></div>}
      {unsure.size > 0 && <div className="banner warn"><Icon name="warning" /><span>{t(SWeb.checkHighlighted)}</span></div>}
      <Field label={t(SBudget.storeName)} value={store} onChange={(v) => setStore(v.slice(0, 60))} uncertain={unsure.has('storeName')} />
      <Field label={t(SBudget.storeArea)} value={area} onChange={(v) => setArea(v.slice(0, 60))} />
      {r && r.items.length > 0 && (
        <Card>
          <div className="kv">
            {r.items.map((it, i) => (
              <Pair key={i} a={`${it.name} ×${Fmt.smart(it.qty)}`} b={it.lineTotal != null ? Fmt.rupees(it.lineTotal, lang) : '—'} />
            ))}
          </div>
        </Card>
      )}
      <Field label={`${t(SCommon.total)} (Rs)`} value={total} onChange={(v) => setTotal(v.replace(/[^\d.]/g, '').slice(0, 9))} inputMode="decimal" dir="ltr" uncertain={unsure.has('total')} />
      <label className="row" style={{ gap: 10, cursor: 'pointer' }}>
        <input type="checkbox" className="checkbox" checked={addToBudget} onChange={(e) => setAddToBudget(e.target.checked)} />
        <span>{t(SBudget.receiptAsTx, totalValue != null ? Fmt.rupees(totalValue, lang) : '')}</span>
      </label>
      {firebaseConfigured ? (
        <label className="row" style={{ gap: 10, cursor: 'pointer', alignItems: 'flex-start' }}>
          <input
            type="checkbox"
            className="checkbox"
            checked={share}
            disabled={isDemo}
            onChange={(e) => {
              const v = e.target.checked
              if (v && consent == null) setAskConsent(true)
              else if (consent != null) setConsent(v)
              else setShare(v)
            }}
          />
          <span>
            <span style={{ display: 'block' }}>{t(SBudget.shareReceiptPrices)}</span>
            <span className="small muted">{t(SBudget.shareReceiptPricesNote)}</span>
          </span>
        </label>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>{t(SWeb.communityOff)}</p>
      )}
      <Button block disabled={!r} onClick={save}>{t(SCommon.save)}</Button>
      <Sheet open={askConsent} onClose={() => setAskConsent(false)} title={t(SShop.consentTitle)}>
        <p style={{ marginTop: 0 }}>{t(SShop.consentBody)}</p>
        <div className="btnrow">
          <Button onClick={() => setConsent(true)}>{t(SShop.consentYes)}</Button>
          <Button variant="outline" onClick={() => setConsent(false)}>{t(SWeb.consentNoWeb)}</Button>
        </div>
      </Sheet>
    </>
  )
}
