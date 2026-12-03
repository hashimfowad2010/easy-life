/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { VitePWA } from 'vite-plugin-pwa'

// The website reuses the Android app's bundled config (tariffs, retailers, …), demo samples and test fixtures,
// so both always agree. They live outside web/, under ../app.
const appAssets = fileURLToPath(new URL('../app/src/main/assets', import.meta.url))
const appFixtures = fileURLToPath(new URL('../app/src/test/resources/fixtures', import.meta.url))
const aiPrompts = fileURLToPath(new URL('../ai-prompts', import.meta.url))

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'),
  },
  // Served from https://<user>.github.io/easy-life/ on GitHub Pages; relative paths work anywhere.
  base: './',
  resolve: {
    alias: {
      '@app-assets': appAssets,
      '@app-fixtures': appFixtures,
      '@ai-prompts': aiPrompts,
    },
  },
  server: {
    fs: { allow: ['..'] },
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg', 'icon-maskable.svg'],
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        // The OCR engine (public/ocr) is large; the service worker caches it on first use instead.
        globIgnores: ['ocr/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
      manifest: {
        name: 'Easy Life — آسان زندگی',
        short_name: 'Easy Life',
        description: 'Bills, electricity, budget, Urdu help and shopping — in one simple app. Works on your device, offline.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#F6FAF9',
        theme_color: '#00796B',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
        // Installed on Android, Easy Life appears in the Share sheet (WhatsApp, Chrome, Messages).
        // POST keeps shared text (it may be a bank SMS) out of URLs and server logs; the service worker catches it.
        share_target: {
          action: './share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [{ name: 'image', accept: ['image/*'] }],
          },
        },
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
