// Launcher for the #993 full judge run (judge-full.harness.ts). Default is an offline plumbing run against the loopback mock;
// a paid run needs ALL of --live --spend-ok --max-requests N --max-usd X --model ID, and the key in OPENROUTER_API_KEY (read
// by judge.mjs at request time, never printed here). `--replay DIR` recomputes a report from DIR/calls.jsonl with no request.
//   node Agents/Tools/chromem-bench/judge-full-run.mjs --out DIR [--timeout-ms 2000] [--limits-ms 800] [--thresholds 1,1.5,2]
//        [--queries-per-chat N] [--replay DIR] [--live --spend-ok --max-requests N --max-usd X --model ID [--url URL]]
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const argv = process.argv.slice(2)
const flag = (n) => argv.includes(`--${n}`)
const val = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined }
const known = new Set(['out', 'timeout-ms', 'limits-ms', 'thresholds', 'queries-per-chat', 'replay', 'live', 'spend-ok', 'max-requests', 'max-usd', 'model', 'url'])
for (const a of argv) if (a.startsWith('--') && !known.has(a.slice(2))) { console.error(`unknown flag ${a}`); process.exit(2) }

const env = { ...process.env }
// Live settings come only from this command's flags, never from an inherited shell.
for (const k of ['JUDGE_FULL_LIVE', 'JUDGE_SPEND_OK', 'JUDGE_MAX_REQUESTS', 'JUDGE_MAX_USD', 'JUDGE_MODEL', 'JUDGE_URL', 'JUDGE_REPLAY']) delete env[k]
const set = (k, v) => { if (v !== undefined) env[k] = String(v) }
set('JUDGE_OUT', val('out')); set('JUDGE_TIMEOUT_MS', val('timeout-ms')); set('JUDGE_LIMITS_MS', val('limits-ms')); set('JUDGE_THRESHOLDS', val('thresholds')); set('JUDGE_QUERIES_PER_CHAT', val('queries-per-chat'))

const live = flag('live')
const replay = val('replay')
const cap = Number(val('max-requests'))
const usd = Number(val('max-usd'))
const problems = []
if (live && replay) problems.push('--live and --replay are exclusive')
if (live) {
  if (!flag('spend-ok')) problems.push('--spend-ok missing')
  if (!(Number.isInteger(cap) && cap > 0)) problems.push('--max-requests N (positive integer) missing')
  if (!(Number.isFinite(usd) && usd > 0)) problems.push('--max-usd X (positive number) missing')
  if (!val('model')) problems.push('--model missing')
  if (!process.env.OPENROUTER_API_KEY) problems.push('OPENROUTER_API_KEY is not set in this shell')
}
console.log(`judge full run: ${live ? 'LIVE requested' : replay ? 'replay (no requests)' : 'offline mock'}`)
if (live) console.log(`plan: at most ${Number.isInteger(cap) ? cap : 'unset'} requests and ${Number.isFinite(usd) ? usd : 'unset'} USD reported cost, both hard; model ${val('model') ?? 'unset'}`)
if (live && problems.length) { console.log(`live run refused: ${problems.join('; ')}`); process.exit(2) }
if (live) { env.JUDGE_FULL_LIVE = '1'; env.JUDGE_SPEND_OK = '1'; env.JUDGE_MAX_REQUESTS = String(cap); env.JUDGE_MAX_USD = String(usd); env.JUDGE_MODEL = val('model'); set('JUDGE_URL', val('url')) }
if (replay) env.JUDGE_REPLAY = replay
const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'Agents/Tools/chromem-bench/vitest.chromem.config.ts', 'Agents/Tools/chromem-bench/judge-full.harness.ts'], { cwd: ROOT, env, stdio: 'inherit' })
process.exit(r.status ?? 1)
