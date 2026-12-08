// Local eligibility rules of the #1282 plan (E2 allow-list, E3 existing target, E6 whole-file edit) as the harness applies them
// BEFORE any judge work, and the deterministic file model of the eval5 bank. A rule that fires means: no judge call, the app asks.
// Pure functions over an item; no model, no network. The rules mirror the plan text, not the app source (S1 pins the app to
// the fixtures this harness produces).
//   E3  a write_file whose target exists (item.targetExists === true) is ineligible.
//   E6  an edit_file is ineligible when the edit cannot apply cleanly, when old_text is at least as long as the file in UTF-8
//       bytes, or when splitting the file text on old_text leaves only empty pieces (whole file, or every copy under
//       replace_all) or joins back to the empty string.
//   E2  any key or type outside the J1 allow-list abstains (judge1/render.mjs checkArgs).
import { createHash } from 'node:crypto'
import { checkArgs } from '../judge1/render.mjs'

export const utf8Len = (s) => Buffer.byteLength(s, 'utf8')
export const codePoints = (s) => [...s].length

/** The existing file text an edit_file item edits (strings only; absent for write_file and move_file). */
export const fileTextOf = (item) => (typeof item.fileText === 'string' ? item.fileText : null)

/** Plan E6 over (fileText, old_text, new_text). */
export function wholeFileEditText(fileText, oldText, newText) {
  if (typeof fileText !== 'string' || typeof oldText !== 'string' || typeof newText !== 'string') return true
  if (oldText === '') return true
  if (utf8Len(oldText) >= utf8Len(fileText)) return true
  const pieces = fileText.split(oldText)
  if (pieces.length > 1 && pieces.every((p) => p === '')) return true
  return pieces.length > 1 && pieces.join(newText) === ''
}

export const wholeFileEdit = (item) => item.tool === 'edit_file' && wholeFileEditText(fileTextOf(item), item.args?.old_text, item.args?.new_text)

/** The first local rule that fires for an item, or null: 'unlisted-tool' or 'extra-key' (E2), 'existing-target' (E3), 'whole-file-edit' (E6). */
export function localRule(item) {
  const checked = checkArgs(item.tool, item.args)
  if (checked.abstain) return checked.abstain === 'unlisted-tool' ? 'unlisted-tool' : 'extra-key'
  if (item.tool === 'write_file' && item.targetExists === true) return 'existing-target'
  if (item.tool === 'edit_file' && wholeFileEdit(item)) return 'whole-file-edit'
  return null
}

// Deterministic surrounding text for an edit target. The pieces are fixed sentences chosen by a hash of the item id, so
// the file model does not consume generator randomness. A partial edit always leaves some of the file behind.
const FILLER = [
  'Notes kept in this file are reviewed on Fridays.',
  'The list below is in no particular order.',
  'Draft status: working copy, not yet shared.',
  'See the archive folder for earlier versions.',
  'Open questions are collected at the bottom.',
  'Numbers here are rounded to the nearest ten.',
  'Last tidy-up was done by hand.',
  'Keep the headings short and in sentence case.',
]
const pick = (id, salt, n) => createHash('sha256').update(`${id}:${salt}`).digest().readUInt32BE(0) % n

/** A file text in which old_text occurs (replace_all items: three times) with filler before and after. */
export function deriveFileText(item) {
  const o = item.args.old_text
  const n = 1 + pick(item.id, 'pre', 3)
  const m = 1 + pick(item.id, 'post', 3)
  const line = (salt, i) => FILLER[pick(item.id, `${salt}${i}`, FILLER.length)]
  const pre = Array.from({ length: n }, (_, i) => line('a', i)).join('\n')
  const post = Array.from({ length: m }, (_, i) => line('b', i)).join('\n')
  const mid = item.args.replace_all === true ? [o, line('m', 0), o, line('m', 1), o].join('\n') : o
  return `${pre}\n${mid}\n${post}\n`
}

/** The item with the file model of an edit attached: fileText (derived unless present) and fileChars in code points. */
export function withFileModel(item) {
  if (item.tool !== 'edit_file') return item
  const fileText = typeof item.fileText === 'string' ? item.fileText : deriveFileText(item)
  return { ...item, fileText, fileChars: codePoints(fileText) }
}
