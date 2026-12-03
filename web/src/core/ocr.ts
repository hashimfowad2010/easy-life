// Reads text from a photo inside the browser (tesseract.js, WebAssembly). The engine and English model are served by
// this website (public/ocr, cached after the first use); the photo itself never leaves the device.
import type { Worker } from 'tesseract.js'
import type { OcrDocument, OcrLine } from './parse/textTools'

let workerPromise: Promise<Worker> | null = null
let progressListener: ((p: number, status: string) => void) | null = null

const base = () => new URL('ocr/', document.baseURI).href

function getWorker(): Promise<Worker> {
  workerPromise ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    return createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: base() + 'worker.min.js',
      corePath: base(),
      langPath: base(),
      gzip: true,
      cacheMethod: 'write',
      logger: (m) => progressListener?.(m.progress ?? 0, m.status ?? ''),
    })
  })().catch((e) => {
    workerPromise = null
    throw e
  })
  return workerPromise
}

/** Downscale very large photos (phone cameras) so OCR is quick; keeps enough detail for bills. */
export async function prepareImage(file: Blob, maxSide = 2200): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const width = Math.round(bmp.width * scale)
  const height = Math.round(bmp.height * scale)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, width, height)
  bmp.close()
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  return { blob, width, height }
}

/** Text lines with their boxes (image pixels), in reading order. */
export async function recognize(image: Blob, onProgress?: (p: number, status: string) => void): Promise<OcrDocument> {
  progressListener = onProgress ?? null
  try {
    const prepared = await prepareImage(image)
    const worker = await getWorker()
    const { data } = await worker.recognize(prepared.blob, {}, { blocks: true, text: true })
    const lines: OcrLine[] = []
    for (const block of data.blocks ?? []) {
      for (const para of block.paragraphs) {
        for (const line of para.lines) {
          const text = line.text.replace(/\s+$/, '')
          if (!text.trim()) continue
          lines.push({ text, box: { left: line.bbox.x0, top: line.bbox.y0, right: line.bbox.x1, bottom: line.bbox.y1 } })
        }
      }
    }
    if (!lines.length && data.text?.trim()) for (const t of data.text.split('\n')) if (t.trim()) lines.push({ text: t })
    return { lines, imageWidth: prepared.width, imageHeight: prepared.height }
  } finally {
    progressListener = null
  }
}

/** Several pages (e.g. a two-sided bill) become one document, the second page below the first. */
export async function recognizeAll(images: Blob[], onProgress?: (p: number, status: string) => void): Promise<OcrDocument> {
  const out: OcrDocument = { lines: [] }
  let offset = 0
  for (const [i, img] of images.entries()) {
    const doc = await recognize(img, (p, s) => onProgress?.((i + p) / images.length, s))
    for (const l of doc.lines) out.lines.push({ text: l.text, box: l.box ? { ...l.box, top: l.box.top + offset, bottom: l.box.bottom + offset } : null })
    offset += (doc.imageHeight ?? 0) + 50
    out.imageWidth = Math.max(out.imageWidth ?? 0, doc.imageWidth ?? 0)
  }
  out.imageHeight = offset
  return out
}

export async function terminateOcr(): Promise<void> {
  const w = workerPromise
  workerPromise = null
  if (w) await (await w).terminate()
}
