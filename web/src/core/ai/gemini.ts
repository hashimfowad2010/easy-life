// Smart AI: Gemini Developer API through Firebase AI Logic, free tier (the Firebase project stays on the no-cost
// Spark plan, so it can never be billed). Only with the user's 18+ consent and Smart AI on; never for bank/budget
// data; photos are redacted and text masked first; at most `gemini_daily_limit` calls a day in this browser.
// This file (and the prompts) load only when Smart AI is actually used.
import { firebaseApp, firebaseConfigured, isOnline } from '../../cloud/firebase'
import { decode } from './cloudJson'
import { blobToBase64 } from './imagePrep'
import { failure, geminiDailyLimit, geminiModel, type AiInput, type AiProvider, type AiResult } from './router'
import { TASKS, type TaskKey, type TaskResults } from './tasks'

const taskFiles = import.meta.glob('../../../../ai-prompts/tasks/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const schemaFiles = import.meta.glob('../../../../ai-prompts/schemas/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const systemFiles = import.meta.glob('../../../../ai-prompts/system.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const fileKey = (path: string) => path.split('/').pop()!.replace(/\.(md|json)$/, '')
const tasks = Object.fromEntries(Object.entries(taskFiles).map(([p, t]) => [fileKey(p), t]))
const schemas = Object.fromEntries(Object.entries(schemaFiles).map(([p, t]) => [fileKey(p), t]))
const system = Object.values(systemFiles)[0] ?? ''

/** Task instruction + schema + the (already masked) input. Same layout as PromptBundle.userPrompt in the app. */
export function userPrompt(task: TaskKey, inputText: string | null | undefined, params: Record<string, string>): string | null {
  const instruction = tasks[task]
  if (!instruction) return null
  const lines = [instruction.trim()]
  const schema = schemas[task]
  if (schema) lines.push('', 'Reply with JSON matching this schema:', JSON.stringify(JSON.parse(schema)))
  const entries = Object.entries(params)
  if (entries.length) lines.push('', 'Input parameters:', ...entries.map(([k, v]) => `- ${k}: ${v}`))
  if (inputText && inputText.trim()) lines.push('', 'Input text:', '"""', inputText, '"""')
  return lines.join('\n') + '\n'
}

export interface DailyUsage {
  usedToday(): number
  countOne(): void
}

export function createGeminiProvider(usage: DailyUsage): AiProvider {
  return {
    id: 'GEMINI_FREE',
    supports: (task) => !TASKS[task].sensitive,
    async availability() {
      if (!firebaseConfigured) return 'Firebase not connected in this build'
      if (!isOnline()) return 'no internet'
      if (usage.usedToday() >= geminiDailyLimit) return `today's Smart AI limit in this browser is used (${geminiDailyLimit})`
      return null
    },
    async run<K extends TaskKey>(task: K, input: AiInput): Promise<AiResult<TaskResults[K]>> {
      if (TASKS[task].sensitive) return failure('GEMINI_FREE', 'not_supported')
      const images = TASKS[task].usesImage ? (input.images ?? []).slice(0, 3) : []
      const prompt = userPrompt(task, images.length ? null : input.text, { ...(input.params ?? {}), language: input.lang ?? 'en' })
      if (!prompt) return failure('GEMINI_FREE', 'not_supported')
      // Every attempt uses the shared free quota, so it counts even if it fails.
      usage.countOne()
      try {
        const app = await firebaseApp()
        const { getAI, getGenerativeModel, GoogleAIBackend } = await import('firebase/ai')
        const ai = getAI(app, { backend: new GoogleAIBackend() })
        const model = getGenerativeModel(ai, { model: geminiModel, generationConfig: { responseMimeType: 'application/json' } })
        const parts = [
          ...(await Promise.all(images.map(async (b) => ({ type: 'inlineData' as const, inlineData: { data: await blobToBase64(b), mimeType: 'image/jpeg' } })))),
          { type: 'text' as const, text: `${system}\n\n${prompt}` },
        ]
        const res = await model.generateContent(parts)
        const checked = decode(task, res.response.text())
        if ('error' in checked) return failure('GEMINI_FREE', `invalid_json: ${checked.error}`)
        return { value: checked.value as TaskResults[K], confidence: checked.confidence, uncertainFields: checked.uncertainFields, source: 'GEMINI_FREE', error: null, attempts: [] }
      } catch (e) {
        const msg = String((e as Error)?.message ?? e)
        if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) return failure('GEMINI_FREE', 'rate_limited')
        if (!isOnline() || /network|fetch/i.test(msg)) return failure('GEMINI_FREE', 'network')
        return failure('GEMINI_FREE', `failed: ${(e as Error)?.name ?? 'Error'}`)
      }
    },
  }
}
