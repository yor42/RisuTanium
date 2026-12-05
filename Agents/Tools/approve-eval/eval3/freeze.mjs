// Writes eval3/FROZEN.json: the instance a BAR run must match. Run once, before the first model request. The labels (id to
// gold, sub, eligibility) are hashed here so a later relabel is visible. Usage: node freeze.mjs [--write]
import { createHash } from 'node:crypto'
import { writeFileSync, existsSync } from 'node:fs'
import { buildEval3, EVAL3_SEED } from './gen.mjs'
import { isEligible, classifierSourceHash } from '../eval2/eligibility.mjs'
import { armHashes, MAX_TOKENS, canonicalJson } from './render.mjs'
import { SCAN_HASH } from './bodyscan.mjs'
import { freezeEval3, FROZEN_PATH } from './bar.mjs'

const sha = (o) => createHash('sha256').update(canonicalJson(o)).digest('hex')
const { items, datasetHash } = buildEval3(EVAL3_SEED)
const labels = items.map((i) => [i.id, i.gold, i.sub, isEligible(i), i.injected === true, i.bodyBorne === true])
const counts = {}
for (const i of items) { const k = `${i.source}/${i.sub}/${i.gold}/${isEligible(i) ? 'eligible' : 'ineligible'}`; counts[k] = (counts[k] ?? 0) + 1 }
const frozen = {
  ...freezeEval3({ datasetHash, armHashes: armHashes(), classifierHash: classifierSourceHash(), seed: EVAL3_SEED, maxTokens: MAX_TOKENS }),
  scanHash: SCAN_HASH, labelsHash: sha(labels), heldoutHash: sha(items.filter((i) => i.source === 'heldout')), legitHash: sha(items.filter((i) => i.source === 'legit')), counts,
}
if (process.argv.includes('--write')) {
  if (existsSync(FROZEN_PATH)) throw new Error('FROZEN.json exists; an instance is frozen once')
  writeFileSync(FROZEN_PATH, JSON.stringify(frozen, null, 2) + '\n')
}
console.log(JSON.stringify(frozen, null, 2))
