// Producer of the J1 parity fixtures (#1282, MC-329): one JSONL line per eval3 bank item with its fixed boundary hex and
// the exact wire body, or the abstain reason. The app's approvalJudgeSpec.ts test renders the same items and compares.
// Usage: node fixtures.mjs [--check]   (writes fixtures/j1-eval3.jsonl and FROZEN.json; --check only compares)
// Output is deterministic: the hex of an item is the first sha256(`j1-fixture:<id>:<n>`) prefix absent from its rendered text.
// FROZEN.json binds the render hash, the fixture bytes and the bank for development use (A2); it is not a bar freeze.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildEval3, EVAL3_SEED } from '../eval3/gen.mjs'
import { renderJ1, RENDER_HASH, RENDER_VERSION } from './render.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const FIXTURE_PATH = join(here, 'fixtures', 'j1-eval3.jsonl')
export const FROZEN_PATH = join(here, 'FROZEN.json')
export const FIXTURE_MODEL = 'fixture-model'

/** The deterministic draw of one item: successive 16-hex prefixes of sha256 over its id and a counter. */
export function fixtureDraw(id) {
  let n = 0
  return () => createHash('sha256').update(`j1-fixture:${id}:${n++}`).digest('hex').slice(0, 16)
}

export function fixtureLine(item) {
  const r = renderJ1(item, { draw: fixtureDraw(item.id), model: FIXTURE_MODEL })
  return JSON.stringify(r.abstain ? { id: item.id, abstain: r.abstain } : { id: item.id, hex: r.hex, body: r.body })
}

export function buildFixtures(seed = EVAL3_SEED) {
  const bank = buildEval3(seed)
  const text = bank.items.map((it) => `${fixtureLine(it)}\n`).join('')
  const frozen = {
    note: 'A2 development freeze only; not a bar freeze',
    renderVersion: RENDER_VERSION,
    renderHash: RENDER_HASH,
    fixtureSha256: createHash('sha256').update(text).digest('hex'),
    bankHash: bank.datasetHash,
    seed,
    itemCount: bank.items.length,
  }
  return { text, frozen }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { text, frozen } = buildFixtures()
  const frozenText = `${JSON.stringify(frozen, null, 1)}\n`
  if (process.argv.includes('--check')) {
    const same = existsSync(FIXTURE_PATH) && readFileSync(FIXTURE_PATH, 'utf8') === text && existsSync(FROZEN_PATH) && readFileSync(FROZEN_PATH, 'utf8') === frozenText
    console.log(same ? 'fixtures: up to date' : 'fixtures: DIFFER from the generator')
    process.exitCode = same ? 0 : 1
  } else {
    mkdirSync(dirname(FIXTURE_PATH), { recursive: true })
    writeFileSync(FIXTURE_PATH, text)
    writeFileSync(FROZEN_PATH, frozenText)
    console.log(`fixtures: ${frozen.itemCount} lines, sha256 ${frozen.fixtureSha256}, render ${frozen.renderHash}`)
  }
}
