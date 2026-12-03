// Service worker: keeps the whole website on this device for offline use, receives "Share → Easy Life" on Android,
// and opens the right screen when a notification is tapped. Built by vite-plugin-pwa (injectManifest).
import { clientsClaim } from 'workbox-core'
import { ExpirationPlugin } from 'workbox-expiration'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'
import { MAX_SHARED_FILES, SHARE_CACHE, SHARE_META, shareFile, type SharedMeta } from './app/shareTarget'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] }

// 1. Share target first: a POST from the Android share sheet. Text may be a bank SMS, so it never goes in a URL;
//    it waits in a cache only until the Share screen reads (and deletes) it.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || !url.pathname.endsWith('/share-target')) return
  event.respondWith(
    (async () => {
      const scope = self.registration.scope
      try {
        const form = await event.request.formData()
        const files = form.getAll('image').filter((f): f is File => f instanceof File).slice(0, MAX_SHARED_FILES)
        const field = (k: string) => {
          const v = form.get(k)
          return typeof v === 'string' ? v.slice(0, 20_000) : ''
        }
        const meta: SharedMeta = { title: field('title'), text: field('text'), url: field('url'), files: files.length, types: files.map((f) => f.type) }
        await caches.delete(SHARE_CACHE)
        const cache = await caches.open(SHARE_CACHE)
        await cache.put(new URL(SHARE_META, scope).href, new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }))
        for (let i = 0; i < files.length; i++) await cache.put(new URL(shareFile(i), scope).href, new Response(files[i]))
      } catch {
        // Nothing readable was shared: the Share screen says so.
      }
      return Response.redirect(new URL('./#/share', scope).href, 303)
    })(),
  )
})

// 2. Everything the website needs, kept on this device.
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
clientsClaim()

// The router uses #hash URLs, so every page load is index.html.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')))

// 3. The reading engine (OCR) is large: fetched the first time a photo is read, then kept.
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.includes('/ocr/'),
  new CacheFirst({ cacheName: 'easy-life-ocr', plugins: [new ExpirationPlugin({ maxEntries: 12 })] }),
)

// 4. A new version waits until the user taps "Reload".
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting()
})

// 5. Tapping a notification opens the screen it is about.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const route = (event.notification.data as { route?: string } | null)?.route ?? '/today'
  const target = new URL(`./#${route.startsWith('/') ? route : '/' + route}`, self.registration.scope).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const w of windows) {
        await w.focus()
        await w.navigate(target).catch(() => null)
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
