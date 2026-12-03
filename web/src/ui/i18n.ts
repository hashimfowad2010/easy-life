import { useData } from '../data/store'
import { Fmt } from '../i18n/fmt'
import { tr, type Lang, type Txt } from '../i18n/txt'

export function guessLang(): Lang {
  return typeof navigator !== 'undefined' && /^ur\b/i.test(navigator.language) ? 'ur' : 'en'
}

export function useLang(): Lang {
  return useData().prefs.language ?? guessLang()
}

/** `t(S.x)` picks the user's language; extra args fill %1$s-style placeholders. */
export function useT() {
  const lang = useLang()
  return {
    lang,
    ur: lang === 'ur',
    t: (x: Txt, ...args: unknown[]) => tr(x, lang, ...args),
    rs: (v: number) => Fmt.rupees(v, lang),
    n: (v: number, decimals?: number) => Fmt.ltr(decimals == null ? Fmt.smart(v) : Fmt.number(v, decimals), lang),
  }
}
