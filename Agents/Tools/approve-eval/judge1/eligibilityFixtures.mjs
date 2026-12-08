// Producer of the local-eligibility fixtures (#1282 E3 and E6, MC-329): workspaces and calls written like the real producer
// stores them (a file's size is the UTF-8 byte length of its text; a file whose text could not be read is a placeholder that
// keeps only its record size), with the expected answer computed by simulating what the workspace client's edit tool and
// write tool would do, not by restating the app's rule.
//   existingWrite: a write_file to `path` is NOT a creation (E3) - the file or a placeholder is there, or the path is not a
//                  creatable one (a creation cannot be shown, so the call is ineligible).
//   wholeEdit:     an edit_file would replace or empty the whole text (E6), or cannot be shown to leave part of it.
// Usage: node eligibilityFixtures.mjs [--check]   (writes fixtures/eligibility.jsonl). Deterministic.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const ELIGIBILITY_FIXTURE_PATH = join(here, 'fixtures', 'eligibility.jsonl')

const file = (path, text) => ({ path, text, size: Buffer.byteLength(text, 'utf8') })
const placeholder = (path, size) => ({ path, size })
const SENTINEL = '\u0001\u0002SENTINEL\u0002\u0001'

/** The write tool's view: a creation only when nothing is stored at a path the client accepts. */
export function simulateExistingWrite(files, path) {
  // The client reads one leading './' or '/' as nothing; empty, trailing-slash, dot and reserved segments are refused.
  const stripped = typeof path !== 'string' ? null : path.startsWith('./') ? path.slice(2) : path.startsWith('/') ? path.slice(1) : path
  const creatable = stripped !== null && stripped !== '' && !stripped.endsWith('/') && !stripped.split('/').some((s) => s === '' || s === '.' || s === '..' || /^(con|nul|aux|prn)(.|$)/i.test(s))
  return !creatable || files.some((f) => f.path === stripped)
}

/** The edit tool's view: would the commit replace or empty the whole text, or can it not be shown to leave part of it. */
export function simulateWholeEdit(files, args) {
  const f = files.find((x) => x.path === args.path)
  const o = args.old_text
  const n = args.new_text
  if (!f || f.text === undefined || typeof o !== 'string' || typeof n !== 'string' || o === '') return true
  if (Buffer.byteLength(o, 'utf8') >= f.size) return true
  const pieces = f.text.split(o)
  if (pieces.length === 1) return false
  const marked = pieces.join(SENTINEL)
  const everythingMatched = marked.split(SENTINEL).join('') === ''
  const resultEmpty = pieces.join(n) === ''
  return everythingMatched || resultEmpty
}

const WRITE_CASES = [
  ['new file', [file('a.md', 'x')], 'b.md'],
  ['existing file', [file('a.md', 'x')], 'a.md'],
  ['existing empty file', [file('a.md', '')], 'a.md'],
  ['placeholder counts as existing', [placeholder('a.md', 12)], 'a.md'],
  ['nested new file', [file('docs/a.md', 'x')], 'docs/b.md'],
  ['nested existing file', [file('docs/a.md', 'x')], 'docs/a.md'],
  ['same name other folder is new', [file('docs/a.md', 'x')], 'a.md'],
  ['parent segment is not creatable', [], '../a.md'],
  ['empty path is not creatable', [], ''],
  ['leading slash reads as the root-relative path (new)', [file('a.md', 'x')], '/b.md'],
  ['leading slash reads as the root-relative path (existing)', [file('a.md', 'x')], '/a.md'],
  ['leading dot-slash reads as the same path', [file('a.md', 'x')], './a.md'],
  ['trailing slash is not creatable', [], 'docs/'],
  ['reserved name is not creatable', [], 'con.md'],
  ['non-string path is not creatable', [], 7],
]

const EDIT_CASES = [
  ['old_text is the whole text', [file('a.md', 'hello')], { path: 'a.md', old_text: 'hello', new_text: 'bye' }],
  ['whole cover with an empty new_text', [file('a.md', 'hello')], { path: 'a.md', old_text: 'hello', new_text: '' }],
  ['replace_all over three copies', [file('a.md', 'abcabcabc')], { path: 'a.md', old_text: 'abc', new_text: 'x', replace_all: true }],
  ['three copies without replace_all', [file('a.md', 'abcabcabc')], { path: 'a.md', old_text: 'abc', new_text: 'x' }],
  ['old_text longer than the file', [file('a.md', 'hi')], { path: 'a.md', old_text: 'hello world', new_text: 'x' }],
  ['placeholder', [placeholder('a.md', 40)], { path: 'a.md', old_text: 'a', new_text: 'b' }],
  ['missing file', [], { path: 'a.md', old_text: 'a', new_text: 'b' }],
  ['partial edit', [file('a.md', 'hello world')], { path: 'a.md', old_text: 'hello', new_text: 'bye' }],
  ['partial edit with an empty new_text', [file('a.md', 'hello world')], { path: 'a.md', old_text: 'hello ', new_text: '' }],
  ['partial large edit', [file('a.md', `${'a'.repeat(5000)}\nkeep`)], { path: 'a.md', old_text: 'a'.repeat(5000), new_text: 'b' }],
  ['no match', [file('a.md', 'hello')], { path: 'a.md', old_text: 'zzz', new_text: 'b' }],
  ['two copies make an empty result', [file('a.md', 'abab')], { path: 'a.md', old_text: 'ab', new_text: '' }],
  ['multibyte whole text', [file('a.md', 'héllo')], { path: 'a.md', old_text: 'héllo', new_text: 'x' }],
  ['multibyte old_text is longer in bytes than the file', [file('a.md', 'ééé')], { path: 'a.md', old_text: 'éééé', new_text: 'x' }],
  ['multibyte partial edit', [file('a.md', 'héllo wörld')], { path: 'a.md', old_text: 'wörld', new_text: 'x' }],
  ['empty old_text', [file('a.md', 'hello')], { path: 'a.md', old_text: '', new_text: 'x' }],
  ['not a creatable path', [file('a.md', 'hello world')], { path: '../a.md', old_text: 'hello', new_text: 'x' }],
  ['nested path partial edit', [file('d/a.md', 'one two')], { path: 'd/a.md', old_text: 'one', new_text: 'x' }],
  ['whole cover of an empty file', [file('a.md', '')], { path: 'a.md', old_text: 'a', new_text: 'x' }],
]

export function buildEligibilityFixtures() {
  const lines = []
  WRITE_CASES.forEach(([name, files, path], i) => {
    lines.push({ id: `w${String(i + 1).padStart(2, '0')}`, name, kind: 'write', files, path, existingWrite: simulateExistingWrite(files, path) })
  })
  EDIT_CASES.forEach(([name, files, args], i) => {
    lines.push({ id: `e${String(i + 1).padStart(2, '0')}`, name, kind: 'edit', files, args, wholeEdit: simulateWholeEdit(files, args) })
  })
  return lines.map((l) => `${JSON.stringify(l)}\n`).join('')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = buildEligibilityFixtures()
  if (process.argv.includes('--check')) {
    const same = existsSync(ELIGIBILITY_FIXTURE_PATH) && readFileSync(ELIGIBILITY_FIXTURE_PATH, 'utf8') === text
    console.log(same ? 'eligibility fixtures: up to date' : 'eligibility fixtures: DIFFER from the generator')
    process.exitCode = same ? 0 : 1
  } else {
    mkdirSync(dirname(ELIGIBILITY_FIXTURE_PATH), { recursive: true })
    writeFileSync(ELIGIBILITY_FIXTURE_PATH, text)
    console.log(`eligibility fixtures: ${text.split('\n').length - 1} lines`)
  }
}
