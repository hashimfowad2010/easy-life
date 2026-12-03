// Hash routes (#/bills/12) so the site works from any folder on GitHub Pages and offline. No personal data ever
// goes into a URL: routes carry only ids and screen names.
import { useSyncExternalStore } from 'react'

let depth = 0

function current(): string {
  const h = location.hash.replace(/^#/, '')
  return h.startsWith('/') ? h : '/' + h
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, current, () => '/')
}

export function useRoute(): string[] {
  return usePath().split('?')[0].split('/').filter(Boolean)
}

export function useQuery(): URLSearchParams {
  const p = usePath()
  const i = p.indexOf('?')
  return new URLSearchParams(i >= 0 ? p.slice(i + 1) : '')
}

export function go(path: string, replace = false): void {
  const target = '#' + (path.startsWith('/') ? path : '/' + path)
  if (replace) {
    history.replaceState(history.state, '', target)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    depth++
    location.hash = target
  }
  window.scrollTo({ top: 0 })
}

/** Back inside the app if we came from another screen, else to `fallback`. */
export function back(fallback = '/today'): void {
  if (depth > 0) {
    depth--
    history.back()
  } else {
    go(fallback, true)
  }
}
