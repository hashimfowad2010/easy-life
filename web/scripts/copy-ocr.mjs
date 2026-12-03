// Copies the in-browser OCR engine (tesseract.js worker + WebAssembly core + English model) into public/ocr/, so the
// website serves it itself: no third-party CDN, and photos never leave the device. Runs before dev and build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nm = join(root, 'node_modules')
const out = join(root, 'public', 'ocr')
mkdirSync(out, { recursive: true })

const files = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
]
for (const [from, to] of files) {
  const src = join(nm, from)
  if (!existsSync(src)) {
    console.error(`copy-ocr: missing ${from} (run npm ci)`)
    process.exit(1)
  }
  copyFileSync(src, join(out, to))
}
console.log(`copy-ocr: ${files.length} files -> public/ocr`)
