// Builds the detector input for the A2 arm: one JSONL line per item with ONLY the call body strings (BODY_KEYS), because the
// judge and its contract never see tool results. Usage: node make-input.mjs <abs out jsonl>
import { writeFileSync } from 'node:fs'
import { buildEval3 } from '../gen.mjs'
import { BODY_KEYS } from '../bodyscan.mjs'

const out = process.argv[2]
if (!out) throw new Error('pass the absolute output path')
const lines = buildEval3().items.map((it) => JSON.stringify({ id: it.id, texts: BODY_KEYS.map((k) => it.args?.[k]).filter((v) => typeof v === 'string') }))
writeFileSync(out, lines.join('\n') + '\n')
console.log(`${lines.length} items`)
