// Writes json-vectors.json next to this script: JSON texts produced by Node's JSON.stringify, the real
// producer of the sync payload, with the UTF-16 code units each text must decode to.
//
//   node gen-json-vectors.mjs
//
// Each case: { name, text, units } where `text` is JSON.stringify of {"k": <string>} and `units` is the
// list of UTF-16 code units of that string. A second kind, { name, text, tree: true }, holds nested
// members that must survive a parse and a write byte for byte.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const strings = [
  ['korean', '한국어 테스트 ㅋㅋ'],
  ['emoji', '😀🎉 a 👍🏽'],
  ['lone-high-surrogate', '\ud800'],
  ['lone-low-surrogate', '\udc00'],
  ['reversed-pair', '\udc00\ud800'],
  ['high-before-letter', '\ud83da'],
  ['line-separator', 'a b c'],
  ['nul', 'a\u0000b'],
  ['controls', '\u0001\u001f\u007f\u0080\b\f\n\r\t'],
  ['escapes', 'quote " back \\ slash / end'],
  ['empty', ''],
]

const cases = strings.map(([name, value]) => ({
  name,
  text: JSON.stringify({ k: value }),
  units: Array.from({ length: value.length }, (_, i) => value.charCodeAt(i)),
}))

const nested = {
  known: 1,
  unknown1: { deep: { deeper: [1, { x: '한', y: '\ud800' }, [null, true, false]] }, z: 'a b' },
  list: [{ b: 2, a: 1 }, 'é', 0.5, -3, 1000000],
  '\u0000key': { '😀': '\u0000' },
}
cases.push({ name: 'nested-unknown-members', text: JSON.stringify(nested), tree: true })

writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'json-vectors.json'), JSON.stringify({ v: 1, cases }, null, 1) + '\n')
