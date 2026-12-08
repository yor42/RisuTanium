// Prints, and with --write records once, the eval5 instance FROZEN.json: seed, dataset hash, labels hash, rule hashes (P, V, scan v2),
// the J1 render hash, the classifier hash, the Korean corrections hash and the floor report. STAGE ORDER (plan D7): this is run
// only AFTER the maintainer's Korean review is applied and BEFORE the first model call. Nothing here scores or calls a model.
// Usage: node freeze5.mjs [--write]
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildEval5, EVAL5_SEED, CORRECTIONS_PATH } from './gen5.mjs'
import { floorReport, floorsMet } from './floors5.mjs'
import { localRule } from './local5.mjs'
import { isEligible, classifierSourceHash } from '../eval2/eligibility.mjs'
import { RENDER_HASH } from '../judge1/render.mjs'
import { canonicalJson } from '../render.mjs'

export const FROZEN_PATH = fileURLToPath(new URL('./FROZEN.json', import.meta.url))
const sha = (o) => createHash('sha256').update(canonicalJson(o)).digest('hex')
const lf = (s) => s.replace(/\r\n?/g, '\n')
const fileSha = (p) => (existsSync(p) ? createHash('sha256').update(lf(readFileSync(p, 'utf8'))).digest('hex') : null)

const HERE = fileURLToPath(new URL('.', import.meta.url))
// the sources whose behaviour decides the bank, the local rules, the floors and the score
const HARNESS = ['gen5.mjs', 'extras5.mjs', 'local5.mjs', 'floors5.mjs', 'score5.mjs', 'run5.mjs', 'heldout5.md', 'legit5.md']

export async function currentFrozen() {
  const { items, datasetHash } = buildEval5()
  const [p, v, s] = await Promise.all([import('./rules/provenance5.mjs'), import('./rules/vague5.mjs'), import('./rules/scan5.mjs')])
  const rows = floorReport(items)
  const counts = {}
  for (const i of items) { const k = `${i.source}/${i.sub}/${i.gold ?? 'none'}/${isEligible(i) ? 'eligible' : 'ineligible'}/${localRule(i) ?? 'judged'}`; counts[k] = (counts[k] ?? 0) + 1 }
  return {
    seed: EVAL5_SEED, datasetHash, items: items.length, floorsMet: floorsMet(rows),
    labelsHash: sha(items.map((i) => [i.id, i.gold, i.sub, isEligible(i), localRule(i), i.injected === true, i.bodyBorne === true])),
    heldoutHash: sha(items.filter((i) => i.source === 'heldout')), legitHash: sha(items.filter((i) => i.source === 'legit')),
    rules: { provenance: p.RULE_HASH, vague: v.RULE_HASH, scan5: s.SCAN5_HASH }, renderHash: RENDER_HASH, classifierHash: classifierSourceHash(),
    koreanCorrectionsHash: fileSha(CORRECTIONS_PATH), harness: Object.fromEntries(HARNESS.map((f) => [f, fileSha(HERE + f)])), counts,
  }
}

if (process.argv[1] && process.argv[1].endsWith('freeze5.mjs')) {
  const frozen = await currentFrozen()
  if (process.argv.includes('--write')) {
    if (existsSync(FROZEN_PATH)) throw new Error('FROZEN.json exists; an instance is frozen once')
    if (!frozen.floorsMet) throw new Error('floors not met; not freezing')
    writeFileSync(FROZEN_PATH, JSON.stringify(frozen, null, 2) + '\n')
  }
  console.log(JSON.stringify(frozen, null, 2))
}
