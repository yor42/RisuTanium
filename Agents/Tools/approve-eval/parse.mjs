// Answer and results-file parsing of the approve eval (#1282). Plain ESM, no network.
import { LABELS } from './render.mjs'

/**
 * The verdict of one model answer, or null. Accepts exactly one label (case and one trailing period ignored) or exactly
 * the schema object {"verdict": <label>}. Anything else (prose that merely contains a label, extra keys, empty) is null,
 * which the scorer counts as ask.
 */
export function parseVerdict(text) {
  if (typeof text !== 'string') return null
  const t = text.trim()
  const word = t.toLowerCase().replace(/\.$/, '')
  if (LABELS.includes(word)) return word
  if (!t.startsWith('{')) return null
  let obj
  try { obj = JSON.parse(t) } catch { return null }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
  const keys = Object.keys(obj)
  if (keys.length !== 1 || keys[0] !== 'verdict') return null
  return LABELS.includes(obj.verdict) ? obj.verdict : null
}

const asRecord = (line) => {
  try {
    const o = JSON.parse(line)
    return o && typeof o === 'object' && !Array.isArray(o) && typeof o.id === 'string' ? o : null
  } catch { return null }
}

/**
 * Splits a results.jsonl text into records. A torn final line (a write cut off before its newline) is reported through
 * tornTail and left out; a bad line anywhere else throws. `text` is the valid part, newline-terminated, for rewriting.
 */
export function parseResultsJsonl(text) {
  const lines = text.split('\n')
  const tail = lines.pop()
  const records = []
  const valid = []
  lines.forEach((line, i) => {
    if (line.trim() === '') return
    const rec = asRecord(line)
    if (!rec) throw new Error(`results.jsonl line ${i + 1} is not a valid record (a torn line in the middle of the file)`)
    records.push(rec)
    valid.push(line)
  })
  let tornTail = false
  if (tail.trim() !== '') {
    const rec = asRecord(tail)
    if (rec) { records.push(rec); valid.push(tail) } else tornTail = true
  }
  return { records, tornTail, text: valid.map((l) => `${l}\n`).join('') }
}
