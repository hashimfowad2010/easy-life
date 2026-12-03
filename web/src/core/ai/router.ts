// Picks providers per task in the order from the bundled `ai_routing` config, skipping any that are off,
// unconsented, unavailable or cooling down, and always falls back to ON_DEVICE. Port of AiRouter.kt (web has no
// Claude path: that needs the paid Cloud Function, which stays off until funding).
import routing from '@app-assets/config/ai_routing.json'
import scalars from '@app-assets/config/scalars.json'
import type { Provenance } from '../../data/types'
import { Masker } from './masker'
import { TASKS, type ProviderId, type TaskKey, type TaskResults } from './tasks'
import type { OcrDocument } from '../parse/textTools'

export interface AiInput {
  text?: string | null
  params?: Record<string, string>
  ocr?: OcrDocument | null
  /** Photos for cloud providers; already downscaled and with personal areas blacked out (see imagePrep.ts). */
  images?: Blob[]
  lang?: 'en' | 'ur'
}

export interface AiAttempt {
  provider: ProviderId
  error: string | null
  ms: number
}

export interface AiResult<T> {
  value: T | null
  confidence: number
  uncertainFields: string[]
  source: ProviderId
  error: string | null
  attempts: AiAttempt[]
}

export const provenanceOf = (p: ProviderId): Provenance => (p === 'GEMINI_FREE' ? 'GEMINI_FREE' : p === 'MOCK' ? 'DEMO' : 'ON_DEVICE')

export interface AiProvider {
  id: ProviderId
  supports(task: TaskKey): boolean
  availability(task: TaskKey): Promise<string | null>
  run<K extends TaskKey>(task: K, input: AiInput): Promise<AiResult<TaskResults[K]>>
}

export interface AiSettings {
  smartAiEnabled: boolean
  geminiConsent: boolean
  geminiEnabled: boolean
}

export interface RouteStep {
  provider: ProviderId
  willTry: boolean
  reason: string
}

export const RATE_LIMIT_COOLDOWN = 10 * 60_000
export const FAILURE_COOLDOWN = 2 * 60_000
export const geminiEnabledByConfig = String((scalars as Record<string, string>).gemini_enabled) === 'true'
export const geminiModel = String((scalars as Record<string, string>).gemini_model)
export const geminiDailyLimit = Number((scalars as Record<string, string>).gemini_daily_limit) || 15

export function failure<T>(source: ProviderId, error: string): AiResult<T> {
  return { value: null, confidence: 0, uncertainFields: [], source, error, attempts: [] }
}

export class AiRouter {
  private cooldownUntil = new Map<ProviderId, number>()
  private providers: Partial<Record<ProviderId, AiProvider>>
  private settings: () => AiSettings
  private onResult?: (task: TaskKey, r: AiResult<unknown>) => void
  private clock: () => number
  private cloudTimeoutMs: number
  constructor(
    providers: Partial<Record<ProviderId, AiProvider>>,
    settings: () => AiSettings,
    onResult?: (task: TaskKey, r: AiResult<unknown>) => void,
    clock: () => number = Date.now,
    cloudTimeoutMs = 25_000,
  ) {
    this.providers = providers
    this.settings = settings
    this.onResult = onResult
    this.clock = clock
    this.cloudTimeoutMs = cloudTimeoutMs
  }

  async plan(task: TaskKey): Promise<RouteStep[]> {
    const s = this.settings()
    const configured = ((routing as Record<string, string[]>)[task] ?? []).map((k) => k.toUpperCase() as ProviderId)
    const order = [...new Set([...configured.filter((p) => p === 'GEMINI_FREE' || p === 'ON_DEVICE'), 'ON_DEVICE' as ProviderId])]
    const steps: RouteStep[] = []
    for (const id of order) {
      const reason = await this.skipReason(id, task, s)
      steps.push(reason ? { provider: id, willTry: false, reason } : { provider: id, willTry: true, reason: 'will try' })
    }
    return steps
  }

  private async skipReason(id: ProviderId, task: TaskKey, s: AiSettings): Promise<string | null> {
    const provider = this.providers[id]
    if (!provider) return 'provider not installed'
    if (id === 'GEMINI_FREE') {
      if (!s.smartAiEnabled) return 'Smart AI is off (on-device only)'
      if (TASKS[task].sensitive) return 'financial data is never sent to a free-tier AI (rule 5)'
      if (!s.geminiEnabled) return 'gemini_enabled = false'
      if (!s.geminiConsent) return 'no consent yet for Gemini'
      const until = this.cooldownUntil.get(id)
      if (until != null && this.clock() < until) return 'cooling down after a failure'
    }
    if (!provider.supports(task)) return `does not support ${task}`
    return provider.availability(task)
  }

  /** Run `task` through the plan. `force` runs exactly one provider (Demo mode = MOCK, Parser Lab). */
  async run<K extends TaskKey>(task: K, input: AiInput, force?: ProviderId): Promise<AiResult<TaskResults[K]>> {
    const candidates = force ? [force] : (await this.plan(task)).filter((s) => s.willTry).map((s) => s.provider)
    const attempts: AiAttempt[] = []
    let last: AiResult<TaskResults[K]> | null = null
    for (const id of candidates) {
      const provider = this.providers[id]
      if (!provider) continue
      const started = this.clock()
      const cloud = id === 'GEMINI_FREE'
      const prepared = cloud ? maskForCloud(input) : input
      let result: AiResult<TaskResults[K]>
      try {
        result = cloud ? await withTimeout(provider.run(task, prepared), this.cloudTimeoutMs) : await provider.run(task, prepared)
      } catch (e) {
        result = failure(id, e instanceof TimeoutError ? 'timeout' : `${(e as Error)?.name ?? 'Error'}: ${(e as Error)?.message ?? ''}`)
      }
      attempts.push({ provider: id, error: result.error, ms: this.clock() - started })
      if (result.value != null && !result.error) {
        this.cooldownUntil.delete(id)
        const ok = { ...result, attempts }
        this.onResult?.(task, ok)
        return ok
      }
      if (cloud) {
        const pause = result.error === 'rate_limited' ? RATE_LIMIT_COOLDOWN : result.error === 'timeout' || result.error?.startsWith('invalid_json') ? FAILURE_COOLDOWN : 0
        if (pause > 0) this.cooldownUntil.set(id, this.clock() + pause)
      }
      last = result
    }
    const final = { ...(last ?? failure<TaskResults[K]>('ON_DEVICE', 'no provider available')), attempts }
    this.onResult?.(task, final)
    return final
  }
}

/** The free tier (Gemini) gets numbers AND names/addresses hidden: Google may keep and review free-tier input. */
function maskForCloud(input: AiInput): AiInput {
  const mask = (s: string) => Masker.forFreeTier(s).text
  return {
    ...input,
    text: input.text != null ? mask(input.text) : input.text,
    params: Object.fromEntries(Object.entries(input.params ?? {}).map(([k, v]) => [k, mask(v)])),
    // OCR text never goes to the cloud; photos are redacted before they get here.
    ocr: null,
  }
}

class TimeoutError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new TimeoutError('timeout')), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}
