// Port of the app's AlertEngine. Websites cannot run in the background, so this runs whenever Easy Life is opened
// or comes back to the front. Each alert has a de-duplication key so the same warning is never repeated.
// Shown as a system notification if the user allowed it in Settings, otherwise as a message inside the site.
import { addDays, daysBetween, todayLd, type LocalDate } from '../core/time'
import { allBundles, budgetRows, unpaidBills } from '../data/derived'
import { ImpactEvents, lateFee, logImpact, markNotifiedOnce } from '../data/repo'
import { act, getState } from '../data/store'
import type { AppData } from '../data/types'
import { Fmt } from '../i18n/fmt'
import { SNotify } from '../i18n/appStrings'
import { tr, type Lang } from '../i18n/txt'
import { SWeb } from '../i18n/webStrings'
import { toast } from '../ui/components'
import { go } from '../ui/router'
import { guessLang } from '../ui/i18n'

export interface Alert {
  key: string
  title: string
  body: string
  route: string
  /** Not set for demo data: a fictional family is no evidence. */
  impact?: { event: string; module: string; detail?: string }
}

export function inQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false
  return start > end ? hour >= start || hour < end : hour >= start && hour < end
}

/** Alerts that are due now and not yet shown (pure; marking them as shown happens in runAlerts). */
export function dueAlerts(d: AppData, lang: Lang, today: LocalDate = todayLd()): Alert[] {
  const p = d.prefs
  const out: Alert[] = []
  const on = (m: string) => p.enabledModules.includes(m as never)
  if (on('LIMITS') && (p.notifyLimits || p.notifyMeterPhoto)) {
    for (const b of allBundles(d)) {
      const dash = b.dashboard
      const s = dash.status
      if (!s) continue
      const cycleKey = `${b.meter.id}:${dash.cycleStart}`
      if (p.notifyLimits && s.risk !== 'SAFE') {
        const limit = Fmt.number(dash.limit)
        const allowance = Fmt.smart(s.dailyAllowance ?? 0)
        const [title, body] =
          s.risk === 'WATCH'
            ? [tr(SNotify.watchTitle, lang), tr(SNotify.watchBody, lang, Fmt.number(dash.projectedUnits ?? 0), Fmt.shortDate(dash.cycleEnd ?? today, lang), allowance, limit)]
            : s.risk === 'DANGER'
              ? [tr(SNotify.dangerTitle, lang, limit), tr(SNotify.dangerBody, lang, limit, Fmt.shortDate(s.projectedCrossDate ?? dash.cycleEnd ?? today, lang), allowance)]
              : [tr(SNotify.crossedTitle, lang, limit), tr(SNotify.crossedBody, lang)]
        out.push({ key: `limit:${cycleKey}:${s.risk}`, title, body, route: '/limits', impact: b.meter.isDemo ? undefined : { event: ImpactEvents.LIMIT_WARNING_SHOWN, module: 'limits', detail: s.risk } })
      }
      if (p.notifyMeterPhoto) {
        const since = dash.daysSinceLastReading ?? (dash.cycleStart ? daysBetween(dash.cycleStart, today) : null)
        if (since == null) continue
        const every = Math.max(1, b.meter.photoReminderDays)
        if (since >= every) {
          const bucket = Math.floor(daysBetween('2024-01-01', today) / every)
          out.push({
            key: `meterphoto:${b.meter.id}:${bucket}`,
            title: tr(SNotify.meterPhotoTitle, lang),
            body: tr(SNotify.meterPhotoBody, lang, String(Math.floor(since))),
            route: `/limits/reading/${b.meter.id}`,
          })
        }
      }
    }
  }
  if (on('BILLS') && p.notifyBills) {
    for (const bill of unpaidBills(d)) {
      const due = bill.dueDate
      if (!due) continue
      const daysLeft = daysBetween(today, due)
      const stage = daysLeft < 0 ? 'overdue' : daysLeft === 0 ? '0' : daysLeft <= 2 ? '2' : daysLeft <= 5 ? '5' : null
      if (!stage) continue
      const provider = bill.provider ?? bill.billType
      const amount = bill.amountWithinDue != null ? Fmt.rupees(bill.amountWithinDue, lang) : ''
      const title = stage === 'overdue' ? tr(SNotify.billOverdueTitle, lang, provider) : tr(SNotify.billDueTitle, lang, provider, Fmt.relativeDay(due, today, lang))
      const fee = lateFee(bill)
      const body = fee != null ? tr(SNotify.billDueBody, lang, amount, Fmt.shortDate(due, lang), Fmt.rupees(fee, lang)) : tr(SNotify.billDueBodyNoFee, lang, amount, Fmt.shortDate(due, lang))
      out.push({ key: `bill:${bill.id}:${stage}`, title, body, route: `/bills/${bill.id}`, impact: bill.isDemo ? undefined : { event: ImpactEvents.BILL_REMINDER_SHOWN, module: 'bills' } })
    }
  }
  if (on('BUDGET') && p.notifyBudget) {
    const ym = today.slice(0, 7)
    for (const row of budgetRows(d)) {
      const s = row.status
      if (s.risk === 'SAFE') continue
      const name = lang === 'ur' ? row.category.nameUr : row.category.nameEn
      out.push({
        key: `budget:${ym}:${row.category.key}:${s.risk}`,
        title: tr(SNotify.budgetTitle, lang, name, Fmt.percent(s.limit <= 0 ? 0 : s.usedSoFar / s.limit, lang)),
        body: tr(SNotify.budgetBody, lang, Fmt.rupees(Math.max(0, s.limit - s.usedSoFar), lang), Math.max(0, Math.round(s.daysRemaining)), Fmt.rupees(s.dailyAllowance ?? 0, lang)),
        route: '/budget',
      })
    }
  }
  const tomorrow = addDays(today, 1)
  for (const r of d.reminders) {
    if (r.done || (r.date !== today && r.date !== tomorrow)) continue
    // Once the day before and once on the day itself.
    const eve = r.date !== today
    out.push({ key: `reminder:${r.id}:${r.date}${eve ? ':eve' : ''}`, title: tr(SNotify.reminderTitle, lang, r.title), body: tr(eve ? SNotify.reminderTomorrow : SNotify.reminderToday, lang), route: '/today' })
  }
  return out.filter((a) => !p.notified.includes(a.key))
}

export const notificationsAllowed = () => typeof Notification !== 'undefined' && Notification.permission === 'granted'

async function showSystem(a: Alert): Promise<boolean> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    const opts: NotificationOptions = { body: a.body, tag: a.key, icon: './icon.svg', badge: './icon.svg', data: { route: a.route } }
    if (reg) await reg.showNotification(a.title, opts)
    else new Notification(a.title, opts).onclick = () => { window.focus(); go(a.route) }
    return true
  } catch {
    return false
  }
}

let running = false

export async function runAlerts(): Promise<void> {
  if (running) return
  const d = getState()
  if (!d.prefs.onboardingDone) return
  if (inQuietHours(new Date().getHours(), d.prefs.quietStartHour, d.prefs.quietEndHour)) return
  const lang = d.prefs.language ?? guessLang()
  const alerts = dueAlerts(d, lang)
  if (!alerts.length) return
  running = true
  try {
    const shown = new Set<Alert>()
    // Inside the site: one message for the most urgent alert; the rest are on Today anyway.
    const first = alerts[0]
    toast(first.title, { label: tr(SWeb.open, lang), run: () => go(first.route) }, 8000)
    shown.add(first)
    // If allowed, also as system notifications, so they stay in the notification list.
    if (notificationsAllowed()) for (const a of alerts) if (await showSystem(a)) shown.add(a)
    act((x) => {
      for (const a of alerts) markNotifiedOnce(x, a.key)
      for (const a of shown) if (a.impact) logImpact(x, a.impact.event, a.impact.module, null, a.impact.detail ?? null)
    })
  } finally {
    running = false
  }
}
