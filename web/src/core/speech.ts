// Read aloud (speechSynthesis, on the device) and "Speak" (the browser's speech recognition).
// Note shown in the UI: Chrome's speech recognition may send audio to Google to turn it into text.

export function canSpeak(): boolean {
  return typeof speechSynthesis !== 'undefined'
}

export function voicesFor(lang: 'en' | 'ur'): SpeechSynthesisVoice[] {
  if (!canSpeak()) return []
  const tag = lang === 'ur' ? 'ur' : 'en'
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(tag))
}

export function hasVoice(lang: 'en' | 'ur'): boolean {
  return voicesFor(lang).length > 0
}

/** Voices load asynchronously in some browsers. */
export function voicesReady(): Promise<void> {
  if (!canSpeak() || speechSynthesis.getVoices().length) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => resolve()
    speechSynthesis.addEventListener('voiceschanged', done, { once: true })
    setTimeout(done, 1500)
  })
}

export function speak(text: string, lang: 'en' | 'ur', rate = 0.95, onEnd?: () => void): void {
  if (!canSpeak()) return
  speechSynthesis.cancel()
  const voice = voicesFor(lang).sort((a, b) => Number(b.lang.toLowerCase() === (lang === 'ur' ? 'ur-pk' : 'en-gb')) - Number(a.lang.toLowerCase() === (lang === 'ur' ? 'ur-pk' : 'en-gb')))[0]
  // Long text is spoken sentence by sentence (some engines stop after ~15 s).
  const chunks = text.split(/(?<=[.!?۔؟\n])\s+/).map((s) => s.trim()).filter(Boolean)
  chunks.forEach((chunk, i) => {
    const u = new SpeechSynthesisUtterance(chunk)
    u.lang = lang === 'ur' ? 'ur-PK' : 'en-US'
    if (voice) u.voice = voice
    u.rate = rate
    if (i === chunks.length - 1 && onEnd) {
      u.onend = onEnd
      u.onerror = onEnd
    }
    speechSynthesis.speak(u)
  })
}

export function stopSpeaking(): void {
  if (canSpeak()) speechSynthesis.cancel()
}

interface RecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  start(): void
  stop(): void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}

const Recognition = (): (new () => RecognitionLike) | null => {
  const g = globalThis as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike }
  return g.SpeechRecognition ?? g.webkitSpeechRecognition ?? null
}

export const canListen = () => Recognition() != null

/** Starts listening; returns a stop function. `onText` gets the running transcript. */
export function listen(lang: 'en' | 'ur', onText: (text: string, final: boolean) => void, onError: (code: string) => void, onEnd: () => void): () => void {
  const R = Recognition()
  if (!R) {
    onError('unsupported')
    return () => undefined
  }
  const r = new R()
  r.lang = lang === 'ur' ? 'ur-PK' : 'en-US'
  r.interimResults = true
  r.continuous = false
  r.onresult = (e) => {
    let text = ''
    let final = false
    for (let i = 0; i < e.results.length; i++) {
      text += e.results[i][0].transcript
      final = e.results[i].isFinal
    }
    onText(text, final)
  }
  r.onerror = (e) => onError(e.error)
  r.onend = onEnd
  r.start()
  return () => r.stop()
}
