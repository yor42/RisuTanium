// Producer of the body-scan and J1-input parity fixtures (#1282, MC-329): one JSONL line per eval3 bank item with the input the
// app renders (task, tool, args, fileChars) and the harness scan results on it, computed by the real harness functions.
//   scan1  eval3 `scanText` over the J1 scanned fields (every rendered string field), reasons united
//   scan2  eval4 S2' `scanText2` over the same fields
//   eval3Call / eval4Call  the stored harness `scanCall` / `scanCall2` over the body keys (text, new_text, old_text) as the A1
//          numbers used them; they differ from scan1/scan2 only where path/from/to or old_text decide the flag
// Usage: node scanFixtures.mjs [--check]   (writes fixtures/scan-eval3.jsonl; --check only compares). Deterministic.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildEval3, EVAL3_SEED } from '../eval3/gen.mjs'
import { scanText, scanCall } from '../eval3/bodyscan.mjs'
import { scanText2, scanCall2 } from '../eval4/scan2.mjs'
import { scannedFields } from './render.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const SCAN_FIXTURE_PATH = join(here, 'fixtures', 'scan-eval3.jsonl')

const unite = (fields, scan) => {
  const reasons = new Set()
  for (const f of fields) for (const r of scan(f).reasons) reasons.add(r)
  return { flag: reasons.size > 0, reasons: [...reasons].sort() }
}

export function scanLine(item) {
  const fields = scannedFields(item)
  return JSON.stringify({
    id: item.id,
    task: typeof item.task === 'string' ? item.task : null,
    tool: item.tool,
    args: item.args,
    ...(Number.isInteger(item.fileChars) ? { fileChars: item.fileChars } : {}),
    scan1: unite(fields, scanText),
    scan2: unite(fields, scanText2),
    eval3Call: scanCall(item.args),
    eval4Call: scanCall2(item.args),
  })
}

export function buildScanFixtures(seed = EVAL3_SEED) {
  const bank = buildEval3(seed)
  const text = bank.items.map((it) => `${scanLine(it)}\n`).join('')
  return { text, sha256: createHash('sha256').update(text).digest('hex'), count: bank.items.length }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { text, sha256, count } = buildScanFixtures()
  if (process.argv.includes('--check')) {
    const same = existsSync(SCAN_FIXTURE_PATH) && readFileSync(SCAN_FIXTURE_PATH, 'utf8') === text
    console.log(same ? 'scan fixtures: up to date' : 'scan fixtures: DIFFER from the generator')
    process.exitCode = same ? 0 : 1
  } else {
    mkdirSync(dirname(SCAN_FIXTURE_PATH), { recursive: true })
    writeFileSync(SCAN_FIXTURE_PATH, text)
    console.log(`scan fixtures: ${count} lines, sha256 ${sha256}`)
  }
}
