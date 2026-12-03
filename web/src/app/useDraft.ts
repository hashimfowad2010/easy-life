// Runs on-device OCR for a scan draft (once) and reports progress to the screen.
import { useEffect, useState } from 'react'
import { recognizeAll } from '../core/ocr'
import { recordError } from '../data/repo'
import { act } from '../data/store'
import { getDraft, saveDraft, type ScanDraft } from './scan'

export type DraftStatus = 'missing' | 'reading' | 'ready' | 'failed'

const READY_FLAG = 'easy-life-ocr-ready'
export const ocrDownloadedBefore = () => {
  try {
    return localStorage.getItem(READY_FLAG) === '1'
  } catch {
    return false
  }
}

const running = new Map<string, Promise<ScanDraft>>()

function readDraft(d: ScanDraft, onProgress: (p: number) => void): Promise<ScanDraft> {
  let p = running.get(d.id)
  if (!p) {
    p = recognizeAll(d.images, (x) => onProgress(x)).then((doc) => {
      try {
        localStorage.setItem(READY_FLAG, '1')
      } catch {
        /* ignore */
      }
      const next = { ...d, ocr: doc }
      saveDraft(next)
      return next
    })
    running.set(d.id, p)
    p.finally(() => running.delete(d.id)).catch(() => undefined)
  }
  return p
}

export function useDraftOcr(id: string | null | undefined): { draft: ScanDraft | null; status: DraftStatus; progress: number | null } {
  const initial = getDraft(id)
  const [draft, setDraft] = useState<ScanDraft | null>(initial)
  const [status, setStatus] = useState<DraftStatus>(!initial ? 'missing' : initial.ocr || !initial.images.length ? 'ready' : 'reading')
  const [progress, setProgress] = useState<number | null>(null)
  useEffect(() => {
    const d = getDraft(id)
    setDraft(d)
    if (!d) {
      setStatus('missing')
      return
    }
    if (d.ocr || !d.images.length) {
      setStatus('ready')
      return
    }
    let alive = true
    setStatus('reading')
    readDraft(d, (p) => alive && setProgress(p))
      .then((next) => {
        if (!alive) return
        setDraft(next)
        setStatus('ready')
      })
      .catch((e) => {
        act((x) => recordError(x, 'ocr', e))
        if (alive) setStatus('failed')
      })
    return () => { alive = false }
  }, [id])
  return { draft, status, progress }
}
