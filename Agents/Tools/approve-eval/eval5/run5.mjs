// Runs the J1 judge over the eval5 bank (#1282 A3) through judge1's runner: same render, same wire body, same resume rules.
// Only judged items are sent: eligible by the real classifier AND no local rule (E2/E3/E6). Local-rule items always ask.
// Usage: node run5.mjs --out <abs dir outside the repo> [--pid N] [--max-requests N]; LOCAL_MODEL_URL picks the loopback server.
// Refuses to start unless FROZEN.json exists and still matches the bank, the rules and the render (freeze before the first call).
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { main } from '../judge1/run.mjs'
import { isEligible } from '../eval2/eligibility.mjs'
import { buildEval5 } from './gen5.mjs'
import { localRule } from './local5.mjs'
import { currentFrozen, FROZEN_PATH } from './freeze5.mjs'

export async function frozenMatches() {
  if (!existsSync(FROZEN_PATH)) return 'FROZEN.json is missing: freeze before the first model call'
  const saved = JSON.parse(readFileSync(FROZEN_PATH, 'utf8'))
  const now = await currentFrozen()
  for (const k of ['datasetHash', 'labelsHash', 'rules', 'renderHash', 'classifierHash', 'koreanCorrectionsHash', 'harness']) {
    if (JSON.stringify(saved[k]) !== JSON.stringify(now[k])) return `FROZEN.json ${k} no longer matches`
  }
  return null
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const bad = await frozenMatches()
  if (bad) { console.error(`run5: ${bad}`); process.exitCode = 2 } else {
    process.exitCode = await main(process.argv.slice(2), process.env, { build: () => buildEval5(), isEligible: (it) => isEligible(it) && localRule(it) === null })
  }
}
