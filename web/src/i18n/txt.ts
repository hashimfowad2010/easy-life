export type Lang = 'en' | 'ur'

/** One piece of UI text in both languages (same idea as the app's Txt). */
export interface Txt {
  readonly en: string
  readonly ur: string
}

export function T(en: string, ur: string): Txt {
  return { en, ur }
}

/**
 * Format a Kotlin/printf-style template: %1$s, %2$d, %s, %d, %.1f, %%.
 * Arguments are inserted as given (callers pre-format numbers with Fmt so digits stay Western).
 */
export function format(template: string, ...args: unknown[]): string {
  let next = 0
  return template.replace(/%(?:(\d+)\$)?([-#+ 0,(]*)(\d+)?(?:\.(\d+))?([sdf%])/g, (_m, pos, _flags, _w, prec, conv) => {
    if (conv === '%') return '%'
    const idx = pos ? Number(pos) - 1 : next++
    const v = args[idx]
    if (conv === 'f' && typeof v === 'number') return v.toFixed(prec ? Number(prec) : 6)
    if (conv === 'd' && typeof v === 'number') return String(Math.trunc(v))
    return v == null ? '' : String(v)
  })
}

export function tr(t: Txt, lang: Lang, ...args: unknown[]): string {
  const s = lang === 'ur' ? t.ur : t.en
  return args.length ? format(s, ...args) : s
}
