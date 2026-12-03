// On-device English ↔ Urdu translation with the browser's built-in Translator (Chrome's on-device model).
// Where the browser has none, translation needs Smart AI (Gemini, with consent); the app says so honestly.
type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

interface TranslatorInstance {
  translate(text: string): Promise<string>
  destroy?(): void
}

interface TranslatorApi {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>
  create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: EventTarget) => void }): Promise<TranslatorInstance>
}

const api = (): TranslatorApi | null => (globalThis as unknown as { Translator?: TranslatorApi }).Translator ?? null

export type TranslatorState = 'ready' | 'needs_download' | 'unsupported'

export async function translatorState(from: 'en' | 'ur', to: 'en' | 'ur'): Promise<TranslatorState> {
  const t = api()
  if (!t) return 'unsupported'
  try {
    const a = await t.availability({ sourceLanguage: from, targetLanguage: to })
    return a === 'available' ? 'ready' : a === 'unavailable' ? 'unsupported' : 'needs_download'
  } catch {
    return 'unsupported'
  }
}

const cache = new Map<string, Promise<TranslatorInstance>>()

/** Translates paragraph by paragraph so the layout (lines, lists) survives. The first use may download a model. */
export async function translateOnDevice(text: string, from: 'en' | 'ur', to: 'en' | 'ur', onProgress?: (fraction: number) => void): Promise<string> {
  const t = api()
  if (!t) throw new Error('translator_unsupported')
  const key = `${from}>${to}`
  let inst = cache.get(key)
  if (!inst) {
    inst = t.create({
      sourceLanguage: from,
      targetLanguage: to,
      monitor: (m) => m.addEventListener('downloadprogress', (e) => onProgress?.((e as ProgressEvent).loaded ?? 0)),
    })
    cache.set(key, inst)
    inst.catch(() => cache.delete(key))
  }
  const tr = await inst
  const parts = text.split(/(\n+)/)
  const out: string[] = []
  for (const p of parts) out.push(/^\n+$/.test(p) || !p.trim() ? p : await tr.translate(p))
  return out.join('')
}
