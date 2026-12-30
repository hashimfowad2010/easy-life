// On-device masking (spec rule 4). Runs before ANY text leaves the device. Port of core/ai/Masker.kt.
export const MASK = '[MASKED]'

export interface MaskResult {
  text: string
  maskedCount: number
}

const idPatterns: RegExp[] = [
  /\bPK\s?\d{2}\s?[A-Z]{4}(?:\s?\d{4}){4}\b/gi,
  /\b\d{5}[ -]\d{7}[ -]\d\b/g,
  /\b\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{1,7}\b/g,
  /\b\d{2}\s\d{5}\s\d{7}(?:\s?[A-Z])?\b/g,
  /(?<![\d])(?:\+92|0092|0)[ -]?3\d{2}[ -]?\d{3}[ -]?\d{4}\b/g,
  /\b0\d{2,3}[ -]\d{7,8}\b/g,
  /\d{10,}/g,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
]

const billField = /^\s*(?:units?|reading|prev(?:ious)?|present|due|amount|bill(?:ing)?|month|date|issue|tariff|load|meter|payable|arrears|tax|gst|consumer\s*id|ref(?:erence)?|mrp|total|rs\.?|pkr)\b/i
const nameLabel = /^\s*(?:consumer\s+name|name\s*(?:&|and)\s*address|customer\s+name|student(?:'s)?\s+name|father(?:'s)?\s+name|name|address|s\/o|d\/o|w\/o|mrs\.?|mr\.?|ms\.?)(?=[\s:.-]|$)\s*[:.-]?/i

/** The same labels in the middle of a line: table headers like "REFERENCE NO   NAME & ADDRESS". */
const nameLabelInside = /\b(?:consumer\s+name|customer\s+name|name\s*(?:&|and)\s*address|student(?:'s)?\s+name|father(?:'s)?\s+name)\b\s*[:.-]?/i

const findLabel = (line: string) => nameLabel.exec(line) ?? nameLabelInside.exec(line)

/** Urdu and Arabic digits -> 0-9, so numbers written in Urdu are recognised too. */
export const westernDigits = (s: string) =>
  s.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) & 0xf))

function maskIds(text: string): MaskResult {
  let out = westernDigits(text)
  let count = 0
  for (const p of idPatterns) {
    out = out.replace(p, () => {
      count++
      return MASK
    })
  }
  return { text: out, maskedCount: count }
}

export function personalLines(ls: string[]): Set<number> {
  const out = new Set<number>()
  ls.forEach((line, i) => {
    const m = findLabel(line)
    if (!m) return
    const rest = line.slice(m.index + m[0].length)
    if (rest.trim() !== '') out.add(i)
    const follow = /address/i.test(m[0]) ? 3 : rest.trim() === '' ? 1 : 0
    for (let j = i + 1; j <= Math.min(i + follow, ls.length - 1); j++) {
      const next = ls[j]
      if (next.trim() === '' || billField.test(next) || findLabel(next)) break
      out.add(j)
    }
  })
  return out
}

export const Masker = {
  forCloud: (text: string) => maskIds(text),
  forSharing(text: string): MaskResult {
    const ls = text.split(/\r\n|\n|\r/)
    const personal = personalLines(ls)
    const masked = ls.map((line, i) => {
      if (!personal.has(i)) return line
      const m = findLabel(line)
      return m ? line.slice(0, m.index + m[0].length) + ' ' + MASK : MASK
    })
    const ids = maskIds(masked.join('\n'))
    return { text: ids.text, maskedCount: ids.maskedCount + personal.size }
  },
  forFreeTier(text: string): MaskResult {
    return Masker.forSharing(text)
  },
}
