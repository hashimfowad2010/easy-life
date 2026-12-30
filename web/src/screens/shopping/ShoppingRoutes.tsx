// Smart Shopping: lists (typed or spoken), prices you found, store comparison and the Groceries budget link
// (port of ShoppingScreens.kt + ShoppingViewModel.kt). Retailer sites are only opened in the browser: never scraped.
import { useEffect, useRef, useState } from 'react'
import retailersJson from '@app-assets/config/retailers.json'
import { router } from '../../app/ai'
import { shareOrCopy } from '../../app/files'
import { syncCommunity } from '../../app/sync'
import { firebaseConfigured } from '../../cloud/firebase'
import { parseShoppingList } from '../../core/parse/shoppingList'
import { CommunityPrices, compareBasket, quantityOf, type BasketComparison, type Dimension, type ItemOption, type StorePlan } from '../../core/shopping/priceMath'
import { canListen, listen } from '../../core/speech'
import { ldtDate, nowLdt, todayLd } from '../../core/time'
import { budgetRows } from '../../data/derived'
import { addItems, createList, deleteItem, deleteList, ImpactEvents, logImpact, setManualPrice, shareText } from '../../data/repo'
import { act, useData } from '../../data/store'
import type { AppData, ShoppingItem } from '../../data/types'
import { Fmt } from '../../i18n/fmt'
import { tr } from '../../i18n/txt'
import { SCommon, SShop, SUrdu } from '../../i18n/appStrings'
import { SWeb } from '../../i18n/webStrings'
import { Button, Card, ConfirmSheet, DemoChip, Empty, Field, IconButton, Page, Sheet, Spinner, TopBar, toast } from '../../ui/components'
import { useT } from '../../ui/i18n'
import { Icon } from '../../ui/icons'
import { go } from '../../ui/router'
import { NotFound } from '../../App'

interface Retailer {
  id: string
  name: string
  searchUrl: string
  grocery: boolean
}

const RETAILERS: Retailer[] = (retailersJson as { retailers: Retailer[] }).retailers.filter((r) => r.grocery)
const searchUrl = (r: Retailer, query: string) => r.searchUrl.replace('{q}', encodeURIComponent(query.trim()))

export default function ShoppingRoutes({ seg }: { seg: string[] }) {
  if (!seg[0]) return <ListsHome />
  const id = Number(seg[0])
  if (!Number.isFinite(id)) return <NotFound />
  if (seg[1] === 'compare') return <Compare id={id} />
  return seg[1] ? <NotFound /> : <ListPage id={id} />
}

/** Turns "2 kg cheeni, 1 dozen anday" into items (on this device; Smart AI only if it is on). */
async function normalize(text: string) {
  if (!text.trim()) return []
  const r = await router.run('list_normalize', { text })
  return r.value?.items ?? parseShoppingList(text).items
}

// ------------------------------------------------------------------ derived

interface ListDetail {
  items: ShoppingItem[]
  comparison: BasketComparison
  stores: Map<string, AppData['stores'][number]>
  anyDemoPrice: boolean
  estimate: number
  estimateMustHave: number
  groceriesLeft: number | null
}

function listDetail(d: AppData, listId: number): ListDetail {
  const items = d.items.filter((i) => i.listId === listId).sort((a, b) => a.sortOrder - b.sortOrder)
  const open = items.filter((i) => !i.checked && i.itemKey)
  const keys = new Set(items.map((i) => i.itemKey).filter((k): k is string => !!k))
  const prices = d.prices.filter((p) => keys.has(p.itemKey) && CommunityPrices.isFresh(p.reportedAt, nowLdt()))
  const comparison = compareBasket(
    open.map((i) => ({ itemKey: i.itemKey!, quantity: quantityOf(i.qty, i.unit) })),
    prices.map((p) => ({ storeId: p.storeId, itemKey: p.itemKey, pricePkr: p.pricePkr, packSize: p.packSize, unit: p.unit, reportedAt: p.reportedAt })),
  )
  const costOf = (i: ShoppingItem) => i.manualPrice ?? comparison.cheapestPerItem.get(i.itemKey!)?.cost ?? 0
  const groceries = budgetRows(d).find((r) => r.category.key === 'groceries')
  return {
    items,
    comparison,
    stores: new Map(d.stores.map((s) => [s.id, s])),
    anyDemoPrice: prices.some((p) => p.isDemo),
    estimate: open.reduce((s, i) => s + costOf(i), 0),
    estimateMustHave: open.filter((i) => i.priority === 1).reduce((s, i) => s + costOf(i), 0),
    groceriesLeft: groceries ? groceries.status.limit - groceries.status.usedSoFar : null,
  }
}

const itemName = (i: Pick<ShoppingItem, 'nameEn' | 'nameUr'>, lang: 'en' | 'ur') => (lang === 'ur' ? i.nameUr : i.nameEn)

// ------------------------------------------------------------------ lists

function ListsHome() {
  const d = useData()
  const { t, lang } = useT()
  const [creating, setCreating] = useState(false)
  const lists = [...d.lists].sort((a, b) => b.updatedAt - a.updatedAt)
  return (
    <>
      <TopBar title={t(SShop.title)} backTo="/modules" />
      <Page>
        {lists.length === 0 && <Empty icon="cart" title={t(SShop.empty)} body={t(SShop.emptyBody)} />}
        {lists.map((l) => (
          <Card key={l.id} onClick={() => go(`/shopping/${l.id}`)}>
            <div className="row between">
              <strong>{l.name}</strong>
              {l.isDemo && <DemoChip />}
            </div>
            <div className="small muted">
              {t(SShop.items, d.items.filter((i) => i.listId === l.id && !i.checked).length)} · {Fmt.shortDate(ldtDate(l.updatedAt), lang)}
            </div>
          </Card>
        ))}
        <button type="button" className="btn fab" onClick={() => setCreating(true)}><Icon name="add" /> {t(SShop.newList)}</button>
      </Page>
      {creating && <NewListSheet onClose={() => setCreating(false)} />}
    </>
  )
}

function NewListSheet({ onClose }: { onClose: () => void }) {
  const { t } = useT()
  const defaultName = t(SShop.defaultName)
  const [name, setName] = useState(defaultName)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    const items = await normalize(text)
    const id = act((x) => createList(x, name.trim() || defaultName, items))
    setBusy(false)
    onClose()
    go(`/shopping/${id}`)
  }
  return (
    <Sheet open onClose={onClose} title={t(SShop.newList)}>
      <Field label={t(SShop.listName)} value={name} onChange={(v) => setName(v.slice(0, 40))} />
      <ListInput text={text} onText={setText} />
      <div className="btnrow" style={{ marginTop: 12 }}>
        <Button variant="outline" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button disabled={busy} onClick={() => void create()}>{t(SCommon.save)}</Button>
      </div>
    </Sheet>
  )
}

/** Text box + "Speak" (the browser's speech recognition) for lists like "2 kg cheeni, 1 dozen anday". */
function ListInput({ text, onText }: { text: string; onText: (s: string) => void }) {
  const { t, lang } = useT()
  const [listening, setListening] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  const latest = useRef(text)
  useEffect(() => {
    latest.current = text
  }, [text])
  useEffect(() => () => stop.current?.(), [])
  const toggle = () => {
    if (listening) {
      stop.current?.()
      return
    }
    setListening(true)
    stop.current = listen(
      lang,
      (heard, final) => {
        if (final && heard.trim()) onText([latest.current, heard].filter((s) => s.trim()).join(', '))
      },
      () => setListening(false),
      () => setListening(false),
    )
  }
  return (
    <div>
      <Field label={t(SShop.typeList)} placeholder={t(SShop.typeListHint)} value={text} onChange={(v) => onText(v.slice(0, 2000))} multiline rows={3} />
      {canListen() && (
        <Button small variant="text" icon={listening ? 'stop' : 'mic'} onClick={toggle}>{t(listening ? SUrdu.listening : SShop.speak)}</Button>
      )}
    </div>
  )
}

function ListPage({ id }: { id: number }) {
  const d = useData()
  const { t, lang } = useT()
  const [input, setInput] = useState('')
  const [searching, setSearching] = useState<ShoppingItem | null>(null)
  const [pricing, setPricing] = useState<ShoppingItem | null>(null)
  const [sharing, setSharing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const list = d.lists.find((l) => l.id === id)
  if (!list) return <NotFound />
  const detail = listDetail(d, id)
  const add = async () => {
    const items = await normalize(input)
    act((x) => addItems(x, id, items))
    setInput('')
  }
  const update = (itemId: number, fn: (i: ShoppingItem) => void) => act((x) => { const i = x.items.find((y) => y.id === itemId); if (i) fn(i) })
  const share = (l: 'en' | 'ur') => {
    setSharing(false)
    void shareOrCopy(shareText(detail.items, l, tr(SShop.shareHeader, l))).then((r) => r === 'copied' && toast(t(SCommon.copied)))
  }
  return (
    <>
      <TopBar
        title={list.name}
        backTo="/shopping"
        actions={
          <>
            <IconButton icon="share" label={t(SShop.share)} onClick={() => setSharing(true)} />
            <IconButton icon="delete" label={t(SShop.deleteList)} onClick={() => setConfirmDelete(true)} />
          </>
        }
      />
      <Page>
        <ListInput text={input} onText={setInput} />
        <Button variant="tonal" icon="add" disabled={!input.trim()} onClick={() => void add()}>{t(SShop.addItems)}</Button>
        <Card mod="SHOPPING">
          <h3 style={{ margin: 0 }}>{t(SShop.estimateTotal, Fmt.rupees(detail.estimate, lang))}</h3>
          {detail.groceriesLeft != null && (
            <>
              <p style={{ margin: '6px 0 0' }}>{t(SShop.budgetLink, Fmt.rupees(detail.estimate, lang), Fmt.rupees(Math.max(0, detail.groceriesLeft), lang))}</p>
              {detail.estimate > detail.groceriesLeft && (
                <>
                  <div className="banner warn" style={{ marginTop: 8 }}><Icon name="warning" /><span>{t(SShop.budgetOver, Fmt.rupees(detail.estimate - detail.groceriesLeft, lang))}</span></div>
                  {detail.estimateMustHave < detail.estimate && <p className="small" style={{ margin: '6px 0 0' }}>{t(SShop.withoutSkippable, Fmt.rupees(detail.estimateMustHave, lang))}</p>}
                </>
              )}
            </>
          )}
          <Button block icon="swap" onClick={() => go(`/shopping/${id}/compare`)} className="mt">{t(SShop.compare)}</Button>
        </Card>
        {detail.items.map((item) => {
          const best = item.itemKey ? detail.comparison.cheapestPerItem.get(item.itemKey) : undefined
          const price = item.manualPrice ?? best?.cost
          const unknown = !item.itemKey || (item.category === 'other' && item.nameEn === item.nameUr)
          return (
            <Card key={item.id}>
              <div className={`row${item.checked ? ' excluded' : ''}`} style={{ gap: 10, opacity: item.checked ? 0.55 : 1, alignItems: 'flex-start' }}>
                <input type="checkbox" className="checkbox" checked={item.checked} onChange={() => update(item.id, (i) => { i.checked = !i.checked })} aria-label={itemName(item, lang)} style={{ marginTop: 3 }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, textDecoration: item.checked ? 'line-through' : undefined }}>
                    {itemName(item, lang)}{item.brandPref ? ` (${item.brandPref})` : ''}
                  </div>
                  <div className="small muted">
                    {Fmt.ltr(`${Fmt.smart(item.qty)} ${item.unit ?? ''}`.trim(), lang)} · {itemName(item, lang === 'ur' ? 'en' : 'ur')}
                  </div>
                  {unknown && <div className="small" style={{ color: 'var(--watch)' }}>{t(SShop.notRecognised)}</div>}
                </div>
                <div style={{ textAlign: 'end' }}>
                  {price != null && <div className="num" style={{ fontWeight: 700 }}>{Fmt.rupees(price, lang)}</div>}
                  <div className="small muted">
                    {item.manualPrice != null ? t(SShop.typedByYou, item.manualPriceSource ?? '') : best ? detail.stores.get(best.storeId)?.name ?? '' : ''}
                  </div>
                </div>
              </div>
              <div className="chips" style={{ marginTop: 8, alignItems: 'center' }}>
                <button type="button" className="chip select" aria-pressed={item.priority === 2} onClick={() => update(item.id, (i) => { i.priority = i.priority === 1 ? 2 : 1 })}>{t(SShop.canSkip)}</button>
                <button type="button" className="chip" onClick={() => setSearching(item)}><Icon name="open" size={16} /> {t(SShop.searchOnline)}</button>
                <button type="button" className="chip" onClick={() => setPricing(item)}>{t(SShop.foundPrice)}</button>
                <IconButton icon="delete" label={t(SCommon.delete)} onClick={() => act((x) => deleteItem(x, item.id))} />
              </div>
            </Card>
          )
        })}
      </Page>
      <Sheet open={searching != null} onClose={() => setSearching(null)} title={searching?.nameEn}>
        <p className="small" style={{ marginTop: 0 }}>{t(SShop.searchOnlineNote)}</p>
        <div style={{ display: 'grid', gap: 8 }}>
          {searching && RETAILERS.map((r) => {
            const query = [searching.brandPref, searching.nameEn.replace(/\s*\(.*$/, '')].filter(Boolean).join(' ')
            return (
              <a key={r.id} className="btn outline" href={searchUrl(r, query)} target="_blank" rel="noopener noreferrer">
                <Icon name="open" /> {t(SShop.searchOn, r.name)}
              </a>
            )
          })}
        </div>
      </Sheet>
      {pricing && <FoundPriceSheet item={pricing} onClose={() => setPricing(null)} />}
      <Sheet open={sharing} onClose={() => setSharing(false)} title={t(SShop.share)}>
        <div className="btnrow">
          <Button onClick={() => share('ur')}>{t(SShop.shareUrdu)}</Button>
          <Button variant="outline" onClick={() => share('en')}>{t(SShop.shareEnglish)}</Button>
        </div>
      </Sheet>
      <ConfirmSheet open={confirmDelete} title={t(SShop.deleteList) + '?'} confirmLabel={t(SCommon.delete)} danger onClose={() => setConfirmDelete(false)} onConfirm={() => { act((x) => deleteList(x, id)); go('/shopping', true) }} />
    </>
  )
}

const UNITS = ['kg', 'g', 'l', 'ml', 'dozen', 'piece', 'packet']

function FoundPriceSheet({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
  const { t } = useT()
  const [price, setPrice] = useState('')
  const [retailer, setRetailer] = useState(RETAILERS[0]?.name ?? '')
  const [pack, setPack] = useState(Fmt.smart(item.unit == null ? 1 : item.qty))
  const [unit, setUnit] = useState(item.unit ?? 'packet')
  const ok = Number(price) > 0 && Number(pack) > 0
  return (
    <Sheet open onClose={onClose} title={t(SShop.priceFor, item.nameEn)}>
      <Field label={`${t(SCommon.amount)} (Rs)`} value={price} onChange={(v) => setPrice(v.replace(/[^\d.]/g, '').slice(0, 8))} inputMode="decimal" dir="ltr" autoFocus />
      <Field label={t(SShop.packSize)} value={pack} onChange={(v) => setPack(v.replace(/[^\d.]/g, '').slice(0, 6))} inputMode="decimal" dir="ltr" />
      <div className="chips">
        {UNITS.map((u) => (
          <button key={u} type="button" className="chip select en" aria-pressed={unit === u} onClick={() => setUnit(u)}>{u}</button>
        ))}
      </div>
      <div className="field" style={{ marginTop: 8 }}><label>{t(SShop.where)}</label></div>
      <div className="chips">
        {RETAILERS.map((r) => (
          <button key={r.id} type="button" className="chip select" aria-pressed={retailer === r.name} onClick={() => setRetailer(r.name)}>{r.name}</button>
        ))}
      </div>
      <div className="btnrow" style={{ marginTop: 12 }}>
        <Button variant="outline" onClick={onClose}>{t(SCommon.cancel)}</Button>
        <Button disabled={!ok} onClick={() => { act((x) => setManualPrice(x, item.id, Number(price), retailer, Number(pack), unit)); onClose() }}>{t(SCommon.save)}</Button>
      </div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ compare

const unitTxt = (dim: Dimension) => (dim === 'MASS' ? SShop.unitKg : dim === 'VOLUME' ? SShop.unitL : dim === 'COUNT' ? SShop.unitPiece : SShop.unitPack)

function Compare({ id }: { id: number }) {
  const d = useData()
  const { t, lang } = useT()
  const [syncing, setSyncing] = useState(false)
  const list = d.lists.find((l) => l.id === id)
  const detail = list ? listDetail(d, id) : null
  const logged = useRef(false)
  useEffect(() => {
    if (!detail || logged.current) return
    logged.current = true
    if (list?.isDemo) return
    const savings = detail.comparison.savingsVsAverage
    act((x) => {
      logImpact(x, ImpactEvents.SHOPPING_COMPARED, 'shopping')
      if (savings > 0) logImpact(x, ImpactEvents.SHOPPING_SAVINGS, 'shopping', savings)
    })
  }, [detail, list])
  if (!list || !detail) return <NotFound />
  const c = detail.comparison
  const open = detail.items.filter((i) => !i.checked && i.itemKey)
  const nameOf = (key: string) => {
    const i = detail.items.find((x) => x.itemKey === key)
    return i ? itemName(i, lang) : key
  }
  const storeName = (storeId: string) => {
    const s = detail.stores.get(storeId)
    if (!s) return storeId
    return s.name + (s.area && s.area !== 'online' ? ` · ${s.area}` : '')
  }
  const refresh = async () => {
    setSyncing(true)
    const ok = await syncCommunity([...new Set(detail.items.map((i) => i.itemKey).filter((k): k is string => !!k))])
    setSyncing(false)
    toast(t(ok ? SShop.refreshed : SWeb.offlinePricesWeb))
  }
  return (
    <>
      <TopBar title={t(SShop.compare)} backTo={`/shopping/${id}`} actions={firebaseConfigured ? <IconButton icon="history" label={t(SShop.refresh)} disabled={syncing} onClick={() => void refresh()} /> : undefined} />
      <Page>
        {syncing && <div className="row" style={{ gap: 10 }}><Spinner /><span className="small muted">{t(SCommon.loading)}</span></div>}
        <div className="banner info"><Icon name="info" /><span>{t(SShop.notGuaranteed)}</span></div>
        {!firebaseConfigured && <p className="small muted" style={{ margin: 0 }}>{t(SWeb.communityOff)}</p>}
        {detail.anyDemoPrice && <div><DemoChip /></div>}
        <h3 style={{ margin: 0 }}>{t(SShop.cheapestPerItem)}</h3>
        {[...c.cheapestPerItem.values()].map((opt) => <OptionCard key={opt.itemKey} opt={opt} name={nameOf(opt.itemKey)} store={storeName(opt.storeId)} />)}
        {c.itemsWithoutPrices.length > 0 && <p className="small" style={{ margin: 0 }}>{t(SShop.noPrices, c.itemsWithoutPrices.map(nameOf).join(lang === 'ur' ? '، ' : ', '))}</p>}
        {c.bestSingleStore && <PlanCard title={t(SShop.bestSingle)} plan={c.bestSingleStore} itemCount={open.length} storeName={storeName} nameOf={nameOf} />}
        {c.bestSplit && c.bestSplit.storeIds.length === 2 && <PlanCard title={t(SShop.bestSplit)} plan={c.bestSplit} itemCount={open.length} storeName={storeName} nameOf={nameOf} />}
        {c.savingsVsMostExpensive > 0 && (
          <Card style={{ background: 'color-mix(in srgb, var(--safe) 14%, var(--surface-low))' }}>
            <strong>{t(SShop.savings, Fmt.rupees(c.savingsVsMostExpensive, lang), Fmt.rupees(c.savingsVsAverage, lang))}</strong>
          </Card>
        )}
      </Page>
    </>
  )
}

function OptionCard({ opt, name, store }: { opt: ItemOption; name: string; store: string }) {
  const { t, lang } = useT()
  const age = Fmt.relativeDay(ldtDate(opt.price.latest), todayLd(), lang)
  return (
    <Card>
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        <div className="grow" style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{name}</div>
          <div className="small">{store}</div>
          <div className="small muted">{opt.storeId.startsWith('online:') ? t(SShop.typedByYou, store) : t(SShop.reported, age, opt.price.reports)}</div>
        </div>
        <div style={{ textAlign: 'end', display: 'grid', justifyItems: 'end', gap: 4 }}>
          <span className="num" style={{ fontWeight: 700 }}>{Fmt.rupees(opt.cost, lang)}</span>
          <span className="chip small">{t(SShop.perUnit, Fmt.rupees(opt.price.unitPrice, lang), t(unitTxt(opt.price.dimension)))}</span>
        </div>
      </div>
    </Card>
  )
}

function PlanCard({ title, plan, itemCount, storeName, nameOf }: { title: string; plan: StorePlan; itemCount: number; storeName: (id: string) => string; nameOf: (key: string) => string }) {
  const { t, lang } = useT()
  return (
    <Card>
      <h3 style={{ margin: 0 }}>{title}</h3>
      <div>{plan.storeIds.map(storeName).join(' + ')}</div>
      <div style={{ fontWeight: 600, margin: '4px 0 8px' }}>{t(SShop.covers, plan.covered, itemCount, Fmt.rupees(plan.total, lang))}</div>
      <div className="kv">
        {[...plan.choices.values()].map((o) => (
          <PlanRow key={o.itemKey} a={`${storeName(o.storeId).split(' ·')[0]} · ${nameOf(o.itemKey)}`} b={Fmt.rupees(o.cost, lang)} />
        ))}
      </div>
    </Card>
  )
}

function PlanRow({ a, b }: { a: string; b: string }) {
  return (
    <>
      <span>{a}</span>
      <span className="num">{b}</span>
    </>
  )
}
