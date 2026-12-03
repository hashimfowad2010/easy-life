// Before a photo goes to Smart AI (Gemini free tier): downscale it and black out every line that holds a
// number-like identifier (account/CNIC/phone/reference) or a name/address, using the boxes from on-device OCR.
// Port of CloudImagePreparer.kt (hidePersonal = true).
import { Masker, personalLines } from './masker'
import type { OcrDocument } from '../parse/textTools'

export async function redactForCloud(image: Blob, doc: OcrDocument | null, maxSide = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(image, { imageOrientation: 'from-image' })
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, w, h)
  if (doc?.lines.length) {
    // OCR boxes are in the coordinates of the image OCR saw (doc.imageWidth); map them onto this canvas.
    const k = doc.imageWidth ? w / doc.imageWidth : scale
    const texts = doc.lines.map((l) => l.text)
    const personal = personalLines(texts)
    ctx.fillStyle = '#000'
    doc.lines.forEach((l, i) => {
      if (!l.box) return
      const hasId = Masker.forCloud(l.text).maskedCount > 0
      if (!hasId && !personal.has(i)) return
      const pad = 4
      ctx.fillRect(l.box.left * k - pad, l.box.top * k - pad, (l.box.right - l.box.left) * k + 2 * pad, (l.box.bottom - l.box.top) * k + 2 * pad)
    })
  }
  bmp.close()
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
}

export function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
}
