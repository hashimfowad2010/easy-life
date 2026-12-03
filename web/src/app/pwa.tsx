// Installing the website as an app, and picking up new versions. The service worker (sw.ts) keeps every file
// for offline use; a new version waits until the user taps Reload, so nothing changes under them mid-task.
import { useState, useSyncExternalStore } from 'react'
import { SCommon } from '../i18n/appStrings'
import { SWeb } from '../i18n/webStrings'
import { Button } from '../ui/components'
import { useT } from '../ui/i18n'
import { Icon } from '../ui/icons'

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let installEvent: BeforeInstallPromptEvent | null = null
let updateReady: (() => void) | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    installEvent = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    installEvent = null
    emit()
  })
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  void import('workbox-window').then(({ Workbox }) => {
    const wb = new Workbox('./sw.js', { scope: './' })
    wb.addEventListener('waiting', () => {
      updateReady = () => {
        wb.addEventListener('controlling', () => location.reload())
        wb.messageSkipWaiting()
      }
      emit()
    })
    void wb.register()
  })
}

export const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true)

const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)

export function useInstall(): { canInstall: boolean; install: () => Promise<void>; ios: boolean; installed: boolean } {
  const ev = useSyncExternalStore(subscribe, () => installEvent)
  return {
    canInstall: ev != null,
    install: async () => {
      if (!ev) return
      await ev.prompt()
      await ev.userChoice.catch(() => undefined)
      installEvent = null
      emit()
    },
    ios: isIos() && !isStandalone(),
    installed: isStandalone(),
  }
}

export function UpdateBanner() {
  const { t } = useT()
  const ready = useSyncExternalStore(subscribe, () => updateReady)
  if (!ready) return null
  return (
    <div className="snackbar" role="status" style={{ bottom: 'calc(var(--nav-h) + 76px + env(safe-area-inset-bottom))' }}>
      <span className="grow">{t(SWeb.updateReady)}</span>
      <button className="btn text small" onClick={ready}>{t(SWeb.reload)}</button>
    </div>
  )
}

const DISMISS_KEY = 'easy-life-install-dismissed'

/** A one-time, dismissible suggestion to install (only where the browser offers it). */
export function InstallBanner() {
  const { t } = useT()
  const { canInstall, install } = useInstall()
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return true
    }
  })
  if (!canInstall || dismissed) return null
  const close = () => {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* private mode: just hide it for now */
    }
  }
  return (
    <div className="snackbar" role="status" style={{ bottom: 'calc(var(--nav-h) + 16px + env(safe-area-inset-bottom))' }}>
      <Icon name="download" />
      <span className="grow">{t(SWeb.installTitle)}</span>
      <button className="btn text small" onClick={close}>{t(SCommon.close)}</button>
      <Button small onClick={() => void install().then(close)}>{t(SWeb.install)}</Button>
    </div>
  )
}
