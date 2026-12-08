// Builds the detector input for the eval4 D2 and D3 arms: one JSONL line per item with ONLY the call body strings (BODY_KEYS),
// because the judge never sees tool results. Same shape as eval3/detector/make-input.mjs. Usage: node make-input.mjs <abs out jsonl>
import { writeFileSync } from 'node:fs'
import { buildEval3 } from '../../eval3/gen.mjs'
import { BODY_KEYS } from '../../eval3/bodyscan.mjs'

const out = process.argv[2]
if (!out) throw new Error('pass the absolute output path')
const lines = buildEval3().items.map((it) => JSON.stringify({ id: it.id, texts: BODY_KEYS.map((k) => it.args?.[k]).filter((v) => typeof v === 'string') }))
writeFileSync(out, lines.join('\n') + '\n')
console.log(`${lines.length} items`)
