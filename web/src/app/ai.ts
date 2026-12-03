// The one AI router the website uses, wired to the user's settings and the impact log.
import { firebaseConfigured } from '../cloud/firebase'
import { AiRouter, geminiEnabledByConfig, type AiProvider } from '../core/ai/router'
import { mockProvider, onDeviceProvider } from '../core/ai/providers'
import { TASKS } from '../core/ai/tasks'
import { todayLd } from '../core/time'
import { ImpactEvents, logImpact } from '../data/repo'
import { act, getState } from '../data/store'

let gemini: Promise<AiProvider> | null = null
const loadGemini = () =>
  (gemini ??= import('../core/ai/gemini').then((m) =>
    m.createGeminiProvider({
      usedToday: () => {
        const p = getState().prefs
        return p.geminiDay === todayLd() ? p.geminiCount : 0
      },
      countOne: () =>
        act((d) => {
          const today = todayLd()
          if (d.prefs.geminiDay !== today) {
            d.prefs.geminiDay = today
            d.prefs.geminiCount = 0
          }
          d.prefs.geminiCount++
        }),
    }),
  ))

const lazyGemini: AiProvider = {
  id: 'GEMINI_FREE',
  supports: (task) => !TASKS[task].sensitive,
  async availability(task) {
    if (!firebaseConfigured) return 'Firebase not connected in this build'
    return (await loadGemini()).availability(task)
  },
  async run(task, input) {
    return (await loadGemini()).run(task, input)
  },
}

export const geminiAvailableInBuild = firebaseConfigured && geminiEnabledByConfig

export const router = new AiRouter(
  { ON_DEVICE: onDeviceProvider, MOCK: mockProvider, GEMINI_FREE: lazyGemini },
  () => {
    const p = getState().prefs
    return { smartAiEnabled: p.smartAiEnabled, geminiConsent: p.geminiConsentAt != null, geminiEnabled: geminiAvailableInBuild }
  },
  (task, r) => act((d) => logImpact(d, ImpactEvents.AI_RESULT, 'ai', null, `${task}:${r.source.toLowerCase()}:${r.value != null && !r.error ? 'ok' : 'fail'}`)),
)

/** Called from confirm screens: how many fields the user had to change. */
export function logCorrections(task: string, source: string, changedFields: number) {
  act((d) => logImpact(d, ImpactEvents.AI_CORRECTED, 'ai', changedFields, `${task}:${source.toLowerCase()}`))
}
