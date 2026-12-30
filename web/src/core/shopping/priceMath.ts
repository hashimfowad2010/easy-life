// Unit prices, robust medians and the basket optimizer. Port of core/shopping/PriceMath.kt.
import type { LDT } from '../time'

export type Dimension = 'MASS' | 'VOLUME' | 'COUNT' | 'PACK'

export interface Quantity {
  amount: number
  dimension: Dimension
}

export function quantityOf(qty: number, unit: string | null | undefined): Quantity {
  switch (unit?.toLowerCase()) {
    case 'kg': return { amount: qty, dimension: 'MASS' }
    case 'g': return { amount: qty / 1000, dimension: 'MASS' }
    case 'l': return { amount: qty, dimension: 'VOLUME' }
    case 'ml': return { amount: qty / 1000, dimension: 'VOLUME' }
    case 'dozen': return { amount: qty * 12, dimension: 'COUNT' }
    case 'piece': return { amount: qty, dimension: 'COUNT' }
    default: return { amount: qty, dimension: 'PACK' }
  }
}

/** Java's String.hashCode as hex, so the app and the website give the same shop the same id. */
export function hashHex(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(16)
}

/** Rules that keep shared prices honest: one shop is one shop, one device is one vote, old prices drop out. */
export const CommunityPrices = {
  MAX_AGE_MS: 90 * 86_400_000,
  storeId: (name: string, area: string | null | undefined) => `local:${hashHex(`${name.trim().toLowerCase()}:${(area ?? '').trim().toLowerCase()}`)}`,
  /** A device's newest report for an item at a shop replaces its older ones, so repeating a price adds no weight. */
  reportId: (reporter: string, storeId: string, itemKey: string) => `c:${hashHex(`${reporter}|${storeId}|${itemKey}`)}`,
  isFresh: (reportedAt: number, now: number) => reportedAt > now - 90 * 86_400_000,
}

export interface PricePoint {
  storeId: string
  itemKey: string
  pricePkr: number
  packSize: number
  unit: string
  reportedAt: LDT
}

export function unitPrice(p: PricePoint): [number, Dimension] | null {
  const q = quantityOf(p.packSize, p.unit)
  if (q.amount <= 0 || p.pricePkr <= 0) return null
  return [p.pricePkr / q.amount, q.dimension]
}

export function median(values: number[]): number {
  if (!values.length) throw new Error('empty')
  const s = [...values].sort((a, b) => a - b)
  return s.length % 2 === 1 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

export function withoutOutliers(values: number[], k = 3): number[] {
  if (values.length < 3) return values
  const med = median(values)
  const mad = median(values.map((v) => Math.abs(v - med))) * 1.4826
  if (mad === 0) {
    const f = values.filter((v) => Math.abs(v - med) <= med * 0.25)
    return f.length ? f : values
  }
  return values.filter((v) => Math.abs(v - med) <= k * mad)
}

export interface StorePrice {
  storeId: string
  itemKey: string
  unitPrice: number
  dimension: Dimension
  reports: number
  latest: LDT
}

export interface ListNeed {
  itemKey: string
  quantity: Quantity
}

export interface ItemOption {
  itemKey: string
  storeId: string
  cost: number
  price: StorePrice
}

export interface StorePlan {
  storeIds: string[]
  total: number
  covered: number
  choices: Map<string, ItemOption>
}

export interface BasketComparison {
  cheapestPerItem: Map<string, ItemOption>
  bestSingleStore: StorePlan | null
  bestSplit: StorePlan | null
  itemsWithoutPrices: string[]
  savingsVsMostExpensive: number
  savingsVsAverage: number
}

export function storePrices(points: PricePoint[]): StorePrice[] {
  const groups = new Map<string, PricePoint[]>()
  for (const p of points) {
    const k = `${p.storeId}\u0000${p.itemKey}`
    groups.set(k, [...(groups.get(k) ?? []), p])
  }
  const out: StorePrice[] = []
  for (const [k, pts] of groups) {
    const [storeId, itemKey] = k.split('\u0000')
    const ups = pts.map((p) => [unitPrice(p), p] as const).filter((x): x is readonly [[number, Dimension], PricePoint] => x[0] != null)
    if (!ups.length) continue
    const byDim = new Map<Dimension, number>()
    for (const [[, d]] of ups) byDim.set(d, (byDim.get(d) ?? 0) + 1)
    let dim: Dimension = ups[0][0][1]
    let best = -1
    for (const [d, n] of byDim) if (n > best) { best = n; dim = d }
    const values = ups.filter(([[, d]]) => d === dim).map(([[v]]) => v)
    const clean = withoutOutliers(values)
    out.push({ storeId, itemKey, unitPrice: median(clean), dimension: dim, reports: clean.length, latest: Math.max(...pts.map((p) => p.reportedAt)) })
  }
  return out
}

export function lineCost(needQty: number, needUnit: string | null, packPrice: number, packSize: number, packUnit: string | null): number {
  const need = quantityOf(needQty, needUnit)
  const pack = quantityOf(packSize, packUnit)
  if (need.dimension === pack.dimension && pack.amount > 0) return (packPrice * need.amount) / pack.amount
  if (need.dimension === 'PACK') return packPrice * need.amount
  return packPrice
}

export const costAt = (need: ListNeed, price: StorePrice) => (need.quantity.dimension === price.dimension ? need.quantity.amount * price.unitPrice : null)

export function compareBasket(needs: ListNeed[], points: PricePoint[]): BasketComparison {
  const prices = storePrices(points)
  const options = new Map<string, ItemOption[]>()
  for (const n of needs) {
    options.set(
      n.itemKey,
      prices.filter((p) => p.itemKey === n.itemKey).flatMap((p) => {
        const c = costAt(n, p)
        return c == null ? [] : [{ itemKey: n.itemKey, storeId: p.storeId, cost: c, price: p }]
      }),
    )
  }
  const minBy = (opts: ItemOption[]) => (opts.length ? opts.reduce((a, b) => (b.cost < a.cost ? b : a)) : null)
  const cheapest = new Map<string, ItemOption>()
  for (const [k, opts] of options) {
    const m = minBy(opts)
    if (m) cheapest.set(k, m)
  }
  const missing = needs.map((n) => n.itemKey).filter((k) => !(options.get(k)?.length))
  const stores = [...new Set(prices.map((p) => p.storeId))]
  const plan = (set: string[]): StorePlan => {
    const choices = new Map<string, ItemOption>()
    for (const [k, opts] of options) {
      const m = minBy(opts.filter((o) => set.includes(o.storeId)))
      if (m) choices.set(k, m)
    }
    return { storeIds: set, total: [...choices.values()].reduce((s, o) => s + o.cost, 0), covered: choices.size, choices }
  }
  const better = (a: StorePlan, b: StorePlan) => b.covered - a.covered || a.total - b.total
  const singles = stores.map((s) => plan([s])).filter((p) => p.covered > 0).sort(better)
  const single = singles[0] ?? null
  const pairs: StorePlan[] = []
  stores.forEach((a, i) => stores.slice(i + 1).forEach((b) => pairs.push(plan([a, b]))))
  const split = [...pairs, ...(single ? [single] : [])].filter((p) => p.covered > 0).sort(better)[0] ?? null
  let savingsMax = 0
  let savingsAvg = 0
  for (const opts of options.values()) {
    if (new Set(opts.map((o) => o.storeId)).size < 2) continue
    const costs = opts.map((o) => o.cost)
    const mn = Math.min(...costs)
    savingsMax += Math.max(...costs) - mn
    savingsAvg += costs.reduce((a, b) => a + b, 0) / costs.length - mn
  }
  return { cheapestPerItem: cheapest, bestSingleStore: single, bestSplit: split, itemsWithoutPrices: missing, savingsVsMostExpensive: savingsMax, savingsVsAverage: savingsAvg }
}
