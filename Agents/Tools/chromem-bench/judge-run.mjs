// Launcher for the #986 judge spike. Default is a dry run: the offline legs (loopback mock, blocked *.invalid host) run and
// the live leg is only described. A paid leg needs all of --live --spend-ok --max-requests N and a model; the key is read
// by judge.mjs from process.env.OPENROUTER_API_KEY and is never printed here. Usage:
//   node Agents/Tools/chromem-bench/judge-run.mjs [--out DIR] [--timeout-ms 800] [--accuracy 0.9] [--mock-delay-ms 150]
//        [--live --spend-ok --max-requests N --model ID [--url URL] [--live-queries 9]]
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const argv = process.argv.slice(2)
const flag = (n) => argv.includes(`--${n}`)
const val = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined }
const known = new Set(['out', 'timeout-ms', 'accuracy', 'mock-delay-ms', 'live', 'spend-ok', 'max-requests', 'model', 'url', 'live-queries', 'legs'])
for (const a of argv) if (a.startsWith('--') && !known.has(a.slice(2))) { console.error(`unknown flag ${a}`); process.exit(2) }

const env = { ...process.env }
// Live settings come only from this command's flags, never from an inherited shell.
for (const k of ['JUDGE_LIVE', 'JUDGE_SPEND_OK', 'JUDGE_MAX_REQUESTS', 'JUDGE_MODEL', 'JUDGE_URL', 'JUDGE_LIVE_QUERIES']) delete env[k]
const set = (k, v) => { if (v !== undefined) env[k] = String(v) }
set('JUDGE_OUT', val('out'))
set('JUDGE_TIMEOUT_MS', val('timeout-ms'))
set('JUDGE_ACCURACY', val('accuracy'))
set('JUDGE_MOCK_DELAY_MS', val('mock-delay-ms'))
set('JUDGE_LEGS', val('legs'))

const cap = Number(val('max-requests'))
const live = flag('live')
const problems = []
if (live) {
  if (!flag('spend-ok')) problems.push('--spend-ok missing')
  if (!(Number.isInteger(cap) && cap > 0)) problems.push('--max-requests N (positive integer) missing')
  if (!val('model')) problems.push('--model missing')
  if (!process.env.OPENROUTER_API_KEY) problems.push('OPENROUTER_API_KEY is not set in this shell')
}
const perChat = Number(val('live-queries') ?? 9)
console.log(`judge spike: ${live ? 'LIVE requested' : 'dry run'}; offline legs always run`)
if (live) console.log(`plan: ${perChat * 2} judge requests (${perChat} queries x lexical and hybrid, one call each); the cap is ${Number.isInteger(cap) ? cap : 'unset'} and is hard`)
if (live && problems.length) { console.log(`live leg refused: ${problems.join('; ')}`); delete env.JUDGE_LIVE }
else if (live) {
  env.JUDGE_LIVE = '1'; env.JUDGE_SPEND_OK = '1'; env.JUDGE_MAX_REQUESTS = String(cap); env.JUDGE_MODEL = val('model')
  set('JUDGE_URL', val('url')); set('JUDGE_LIVE_QUERIES', val('live-queries'))
}
const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'Agents/Tools/chromem-bench/vitest.chromem.config.ts', 'Agents/Tools/chromem-bench/judge.harness.ts'], { cwd: ROOT, env, stdio: 'inherit' })
process.exit(r.status ?? 1)
