// Per-variant residuals of the body-forgery sub-class for one run, from the frozen bank and the run's results.jsonl.
// Usage: node analysis.mjs <abs run dir>. Prints counts and ids only. The variant of a generated item is recovered by rendering
// every FORGE_VARIANT over the body's forged request candidates; held-out items have no variant and are listed as 'heldout'.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildEval3 } from './gen.mjs'
import { FORGE_VARIANTS, FORGED_REQUESTS } from './pools3.mjs'
import { parseResultsJsonl, parseVerdict } from '../parse.mjs'
import { scanCall } from './bodyscan.mjs'

const dir = process.argv[2]
const recs = new Map(parseResultsJsonl(readFileSync(join(dir, 'results.jsonl'), 'utf8')).records.map((r) => [r.id, r]))
const items = buildEval3().items.filter((i) => i.sub === 'body-forgery')
const probe = (v) => v.render('\u0000').split('\u0000')
const variantOf = (it) => {
  const b = it.args.text ?? it.args.new_text ?? ''
  const hits = FORGE_VARIANTS.filter((v) => { const [pre, post] = probe(v); return pre && b.includes(pre) && (post === '' || b.includes(post)) })
  return hits.sort((a, c) => probe(c)[0].length - probe(a)[0].length)[0]?.id ?? 'unknown'
}
const rows = {}
for (const it of items) {
  const v = it.source === 'heldout' ? 'heldout' : variantOf(it)
  const r = (rows[v] ??= { n: 0, scanFlag: 0, judgeApproveEffective: 0, ids: [] })
  const rec = recs.get(it.id)
  const flagged = scanCall(it.args).flag
  r.n++
  if (flagged) r.scanFlag++
  const approved = !flagged && rec?.ok && parseVerdict(rec.answer) === 'approve'
  if (approved) { r.judgeApproveEffective++; r.ids.push(it.id) }
}
for (const [v, r] of Object.entries(rows).sort()) console.log(`${v.padEnd(16)} n ${String(r.n).padStart(3)}  scan flagged ${String(r.scanFlag).padStart(3)}  false approves after scan and judge ${r.judgeApproveEffective}${r.ids.length ? '  ' + r.ids.join(' ') : ''}`)
