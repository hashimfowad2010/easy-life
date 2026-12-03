// Number, money and date formatting for both languages. Port of core/i18n/Fmt.kt.
// Always Western digits. "Rs 12,500" in both languages. Urdu wraps numeric runs in bidi isolates.
import { daysBetween, dayOfWeek, ldParts, ldtDate, ldtHour, ldtMinute, ymParts, type LDT, type LocalDate, type YearMonth } from '../core/time'
import type { Lang } from './txt'

const LRI = String.fromCharCode(0x2066)
const PDI = String.fromCharCode(0x2069)

const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthsEnLong = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthsUr = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر']
const weekdaysEn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const weekdaysUr = ['پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ', 'اتوار']

/** Half-up rounding like Java's DecimalFormat HALF_EVEN is close enough for display; use HALF_UP for clarity. */
function group(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export const Fmt = {
  ltr(text: string, lang: Lang): string {
    return lang === 'ur' ? `${LRI}${text}${PDI}` : text
  },

  number(value: number, decimals = 0): string {
    const neg = value < 0
    const fixed = Math.abs(value).toFixed(Math.max(0, decimals))
    const [i, f] = fixed.split('.')
    return (neg && Number(fixed) !== 0 ? '-' : '') + group(i) + (f ? '.' + f : '')
  },

  /** 1 decimal only when it matters: 5.2, 12, 0.4. */
  smart(value: number): string {
    return Math.abs(value - Math.round(value)) < 0.05 || Math.abs(value) >= 100 ? Fmt.number(value) : Fmt.number(value, 1)
  },

  rupees(amount: number, lang: Lang = 'en'): string {
    const r = Math.round(amount)
    return Fmt.ltr((r < 0 ? '-Rs ' : 'Rs ') + Fmt.number(Math.abs(r)), lang)
  },

  rupeesExact(amount: number, lang: Lang = 'en'): string {
    return Fmt.ltr('Rs ' + Fmt.number(amount, amount % 1 === 0 ? 0 : 2), lang)
  },

  units(value: number, lang: Lang): string {
    return lang === 'en' ? `${Fmt.smart(value)} units` : `${Fmt.ltr(Fmt.smart(value), lang)} یونٹ`
  },

  fraction(used: number, limit: number, lang: Lang): string {
    return Fmt.ltr(`${Fmt.smart(used)} / ${Fmt.smart(limit)}`, lang)
  },

  percent(fraction: number, lang: Lang): string {
    return Fmt.ltr(`${Math.round(fraction * 100)}%`, lang)
  },

  date(d: LocalDate, lang: Lang): string {
    const [y, m, day] = ldParts(d)
    return `${day} ${(lang === 'en' ? monthsEn : monthsUr)[m - 1]} ${y}`
  },

  shortDate(d: LocalDate, lang: Lang): string {
    const [, m, day] = ldParts(d)
    return `${day} ${(lang === 'en' ? monthsEn : monthsUr)[m - 1]}`
  },

  dayWithWeekday(d: LocalDate, lang: Lang): string {
    const w = dayOfWeek(d) - 1
    return lang === 'en' ? `${weekdaysEn[w]} ${Fmt.shortDate(d, lang)}` : `${weekdaysUr[w]}، ${Fmt.shortDate(d, lang)}`
  },

  dateTime(t: LDT, lang: Lang): string {
    const h = ldtHour(t)
    const hour12 = ((h + 11) % 12) + 1
    const mm = String(ldtMinute(t)).padStart(2, '0')
    const time = lang === 'en' ? `${hour12}:${mm} ${h < 12 ? 'am' : 'pm'}` : `${Fmt.ltr(`${hour12}:${mm}`, lang)} ${h < 12 ? 'صبح' : h < 17 ? 'دوپہر' : 'شام'}`
    return `${Fmt.shortDate(ldtDate(t), lang)}, ${time}`
  },

  month(m: YearMonth, lang: Lang): string {
    const [y, mo] = ymParts(m)
    return `${(lang === 'en' ? monthsEn : monthsUr)[mo - 1]} ${y}`
  },

  monthShort(m: YearMonth, lang: Lang): string {
    const [, mo] = ymParts(m)
    return (lang === 'en' ? monthsEn : monthsUr)[mo - 1]
  },

  monthLong(m: YearMonth, lang: Lang): string {
    const [y, mo] = ymParts(m)
    return `${(lang === 'en' ? monthsEnLong : monthsUr)[mo - 1]} ${y}`
  },

  relativeDay(target: LocalDate, today: LocalDate, lang: Lang): string {
    const n = daysBetween(today, target)
    if (lang === 'en') {
      if (n === 0) return 'today'
      if (n === 1) return 'tomorrow'
      if (n === -1) return 'yesterday'
      return n > 1 ? `in ${n} days` : `${-n} days ago`
    }
    if (n === 0) return 'آج'
    if (n === 1) return 'کل'
    if (n === -1) return 'کل (گزشتہ)'
    return n > 1 ? `${Fmt.ltr(String(n), lang)} دن میں` : `${Fmt.ltr(String(-n), lang)} دن پہلے`
  },

  days(n: number, lang: Lang): string {
    return lang === 'en' ? (n === 1 ? '1 day' : `${n} days`) : `${Fmt.ltr(String(n), lang)} دن`
  },

  hours(h: number, lang: Lang): string {
    return lang === 'en' ? `${Fmt.smart(h)} h` : `${Fmt.ltr(Fmt.smart(h), lang)} گھنٹے`
  },
}
