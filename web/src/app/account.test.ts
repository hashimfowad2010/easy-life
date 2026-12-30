// The account must open the same way in the app and on the website (see AccountTest.kt / DataSafetyTest.kt).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { emptyData } from '../data/defaults'
import { loadDemo } from '../data/demo'
import type { AppData } from '../data/types'
import { derive, fromTables, hashOf, importKey, isEmpty, open, seal, syncStep, toTables, type Tables } from './accountFormat'

const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const zone = env.TZ
beforeAll(() => { env.TZ = 'Asia/Karachi'; vi.useFakeTimers({ now: new Date('2026-12-30T10:00:00+05:00'), toFake: ['Date'] }) })
afterAll(() => { env.TZ = zone; vi.useRealTimers() })

/** The demo family's data as if it were real: every table has rows. */
function family(): AppData {
  const d = emptyData()
  loadDemo(d)
  for (const v of Object.values(d)) if (Array.isArray(v)) for (const r of v as { isDemo?: boolean; isMine?: boolean }[]) { if (r.isDemo) r.isDemo = false; if (r.isMine === false) r.isMine = true }
  return d
}

describe('account', () => {
  it('derives the same secrets as the app', async () => {
    const s = await derive(' Ali@Example.com ', 'Meri-Bijli-اردو1')
    const hex = [...Uint8Array.from(atob(s.login), (c) => c.charCodeAt(0)), ...s.raw].map((b) => b.toString(16).padStart(2, '0')).join('')
    expect(hex).toBe('c53b45c9cfb750199302e1568d8a6f2fb5c0077fbddaa74e7c931a70afe140eac502767eb647f9c7f4c0335fa19af44c258f661458366bc89274ed93e571c812')
  })
  it('locks and opens, and refuses a wrong key or changed data', async () => {
    const key = await importKey(new Uint8Array(32).fill(7))
    const locked = await seal(key, 'بل Rs 3,872')
    expect(await open(key, locked)).toBe('بل Rs 3,872')
    expect(locked).not.toContain('3872')
    await expect(open(await importKey(new Uint8Array(32).fill(8)), locked)).rejects.toThrow()
    await expect(open(key, (locked[20] === 'A' ? locked.slice(0, 20) + 'B' : locked.slice(0, 20) + 'A') + locked.slice(21))).rejects.toThrow()
    // The same fixed sample is opened by AccountTest.kt.
    expect(await open(key, 'AwMDAwMDAwMDAwMDOnWrA1ooXkJ6SvjtCTF0Tr2NYl46EC1hLyCTM8voQLixH2SFyIRpjFm1Ed080rXUEw==')).toBe('بل Rs 3,872')
  })
  it('website data survives the trip through the app format', async () => {
    const d = family()
    const tables = toTables(d)
    const back = fromTables(JSON.parse(JSON.stringify(tables)) as Tables, emptyData())
    for (const k of ['meters', 'readings', 'usage', 'bills', 'items', 'reminders', 'accounts', 'customLimits'] as const) expect(back[k]).toEqual(d[k])
    expect(back.transactions).toEqual(d.transactions.map((t) => ({ ...t, currency: 'PKR' })))
    expect(await hashOf(toTables(back))).toBe(await hashOf(tables))
    expect(back.nextId).toBeGreaterThan(Math.max(...d.transactions.map((t) => t.id)))
    expect(back.categories.find((c) => c.key === 'groceries')?.color).toBe(d.categories.find((c) => c.key === 'groceries')?.color)
  })
  it('keeps what only the app understands, and never sends demo rows or message texts', () => {
    const t = toTables(family())
    t.meters[0].solarScheme = 'NET_BILLING'
    t.sms_senders = [{ sender: 'HBL', bankId: 'HBL', allowed: 1 }]
    const again = toTables(fromTables(t, emptyData()))
    expect(again.meters[0].solarScheme).toBe('NET_BILLING')
    expect(again.sms_senders).toEqual(t.sms_senders)
    const demo = emptyData()
    loadDemo(demo)
    expect(isEmpty(toTables(demo))).toBe(true)
    expect(Object.keys(t)).not.toContain('raw_messages')
  })
  it('asks before anything unseen would be replaced', () => {
    expect([syncStep(0, 0, true, false), syncStep(3, 3, false, false), syncStep(3, 3, true, false), syncStep(4, 3, false, false), syncStep(4, 0, true, true), syncStep(4, 3, true, false)])
      .toEqual(['UPLOAD', 'NOTHING', 'UPLOAD', 'DOWNLOAD', 'DOWNLOAD', 'ASK'])
  })
  it('gives the app a file it can restore (used by DataSafetyTest.kt)', async () => {
    await expect(JSON.stringify({ app: 'Easy Life', schema: 2, tables: toTables(family()) }, null, 1)).toMatchFileSnapshot('../../../app/src/androidTest/assets/web-account.json')
  })
})
