// node expect.mjs <seed> <bytes>   prints the SHA-256 (hex) of the first <bytes> bytes of the synthetic stream (pattern.js).
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const [seedText, bytesText] = process.argv.slice(2)
const seed = Number(seedText), total = Number(bytesText)
if (!Number.isInteger(seed) || !Number.isSafeInteger(total) || total < 0) { console.error('usage: node expect.mjs <seed> <bytes>'); process.exit(2) }
const { patFill, UNIT } = new Function(readFileSync(new URL('./pattern.js', import.meta.url), 'utf8') + '\nreturn { patFill, UNIT }')()
const hash = createHash('sha256')
const STEP = 64 * UNIT
const buf = new Uint8Array(STEP)
for (let off = 0; off < total; off += STEP) {
  const n = Math.min(STEP, total - off)
  const view = n === STEP ? buf : buf.subarray(0, n)
  patFill(view, seed, off / UNIT)
  hash.update(view)
}
console.log(hash.digest('hex'))
