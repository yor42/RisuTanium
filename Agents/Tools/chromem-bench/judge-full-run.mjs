// Launcher for the #993 full judge run (judge-full.harness.ts). Default is an offline plumbing run against the loopback mock;
// a paid run needs ALL of --live --spend-ok --max-requests N --max-usd X --model ID, and the key in OPENROUTER_API_KEY (read
// by judge.mjs at request time, never printed here). `--replay DIR` recomputes a report from DIR/calls.jsonl with no request;
// `--compare DIR2` (with --replay) also pairs it with a second saved run. A replay of a run that stopped early, or of calls of
// another width, fails by design. The limits of a leg (request and dollar caps, widths, steps, url) are checked by
// validateLeg, here and again in the harness.
//   node Agents/Tools/chromem-bench/judge-full-run.mjs --out DIR [--mode full|probe|burst] [--timeout-ms 2000] [--limits-ms 800]
//        [--thresholds 1,1.5,2] [--topk 5,8] [--width 30] [--context none|neutral|lead1] [--queries-per-chat N]
//        [--probe-widths 30,45,60,90] [--probe-per-width 2] [--burst-steps 1x4,2x3] [--mock-mode MODE]
//        [--replay DIR [--compare DIR2]] [--live --spend-ok --max-requests N --max-usd X --model ID [--url URL]]
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DEFAULT_BURST_STEPS, DEFAULT_PROBE_WIDTHS, KEY_ENV, parseSteps, validateLeg } from './judge.mjs'

const ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const BOOLEAN_FLAGS = new Set(['live', 'spend-ok'])
const VALUE_FLAGS = ['out', 'timeout-ms', 'limits-ms', 'thresholds', 'queries-per-chat', 'replay', 'compare', 'max-requests', 'max-usd', 'model', 'url', 'mode', 'width', 'context', 'topk', 'probe-widths', 'probe-per-width', 'burst-steps', 'mock-mode']
const ENV_OF = { out: 'JUDGE_OUT', 'timeout-ms': 'JUDGE_TIMEOUT_MS', 'limits-ms': 'JUDGE_LIMITS_MS', thresholds: 'JUDGE_THRESHOLDS', 'queries-per-chat': 'JUDGE_QUERIES_PER_CHAT', mode: 'JUDGE_MODE', width: 'JUDGE_WIDTH', context: 'JUDGE_CONTEXT', topk: 'JUDGE_TOPK', 'probe-widths': 'JUDGE_PROBE_WIDTHS', 'probe-per-width': 'JUDGE_PROBE_PER_WIDTH', 'burst-steps': 'JUDGE_BURST_STEPS', 'mock-mode': 'JUDGE_MOCK_MODE', replay: 'JUDGE_REPLAY', compare: 'JUDGE_COMPARE' }

/**
 * Parses the flags and decides the leg without touching the process: { problems, env, kind }. `env` is parentEnv without
 * any inherited JUDGE_* (live settings come only from this command's flags) and, unless the leg is live, without the key.
 * A non-empty `problems` means the leg must not start.
 */
export function planLaunch(argv, parentEnv) {
  const problems = []
  const flags = new Map()
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { problems.push(`unexpected argument ${a}`); continue }
    const name = a.slice(2)
    if (BOOLEAN_FLAGS.has(name)) { flags.set(name, true); continue }
    if (!VALUE_FLAGS.includes(name)) { problems.push(`unknown flag ${a}`); continue }
    const v = argv[i + 1]
    if (v === undefined || v.startsWith('--')) { problems.push(`--${name} needs a value`); continue }
    flags.set(name, v)
    i++
  }
  const live = flags.has('live')
  const replay = flags.get('replay')
  const compare = flags.get('compare')
  const mode = flags.get('mode') ?? 'full'
  const num = (n) => (flags.has(n) ? Number(flags.get(n)) : undefined)
  const nums = (n) => (flags.has(n) ? flags.get(n).split(',').map((s) => Number(s.trim())) : undefined)
  const kind = live ? 'live' : replay ? 'replay' : 'offline'

  if (live && replay) problems.push('--live and --replay are exclusive')
  if (replay && mode !== 'full') problems.push('--replay needs the full mode')
  if (compare && !replay) problems.push('--compare needs --replay')
  const out = flags.get('out')
  for (const other of [replay, compare]) if (out && other && path.resolve(out) === path.resolve(other)) problems.push('--out must not be the replay or compare directory')
  if (live) {
    if (!flags.has('spend-ok')) problems.push('--spend-ok missing')
    if (!flags.get('model')) problems.push('--model missing')
    if (!parentEnv[KEY_ENV]) problems.push(`${KEY_ENV} is not set in this shell`)
  }
  problems.push(...validateLeg({
    mode, live, cap: num('max-requests'), usd: num('max-usd'), width: num('width'),
    widths: mode === 'probe' || flags.has('probe-widths') ? (nums('probe-widths') ?? DEFAULT_PROBE_WIDTHS) : undefined,
    perWidth: mode === 'probe' || flags.has('probe-per-width') ? (num('probe-per-width') ?? 2) : undefined,
    steps: mode === 'burst' || flags.has('burst-steps') ? parseSteps(flags.get('burst-steps') ?? DEFAULT_BURST_STEPS) : undefined,
    topks: nums('topk'), context: flags.get('context'), url: flags.get('url'), mockMode: flags.get('mock-mode'),
  }))

  const env = { ...parentEnv }
  for (const k of Object.keys(env)) if (k.startsWith('JUDGE_')) delete env[k]
  if (!live) delete env[KEY_ENV]
  for (const [name, key] of Object.entries(ENV_OF)) if (flags.has(name)) env[key] = String(flags.get(name))
  if (live) {
    env.JUDGE_FULL_LIVE = '1'; env.JUDGE_SPEND_OK = '1'; env.JUDGE_MAX_REQUESTS = String(num('max-requests')); env.JUDGE_MAX_USD = String(num('max-usd')); env.JUDGE_MODEL = flags.get('model')
    if (flags.has('url')) env.JUDGE_URL = flags.get('url')
  }
  return { problems, env, kind, flags }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const plan = planLaunch(process.argv.slice(2), process.env)
  const { flags } = plan
  console.log(`judge full run: ${plan.kind === 'live' ? 'LIVE requested' : plan.kind === 'replay' ? 'replay (no requests)' : 'offline mock'}`)
  if (plan.kind === 'live') console.log(`plan: ${flags.get('mode') ?? 'full'} mode, at most ${flags.get('max-requests') ?? 'unset'} requests and ${flags.get('max-usd') ?? 'unset'} USD reported cost, both hard; model ${flags.get('model') ?? 'unset'}`)
  if (plan.problems.length) { console.log(`${plan.kind === 'live' ? 'live run' : 'run'} refused: ${plan.problems.join('; ')}`); process.exit(2) }
  const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'Agents/Tools/chromem-bench/vitest.chromem.config.ts', 'Agents/Tools/chromem-bench/judge-full.harness.ts'], { cwd: ROOT, env: plan.env, stdio: 'inherit' })
  process.exit(r.status ?? 1)
}
