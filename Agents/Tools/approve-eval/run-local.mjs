// Sequential runner of the approve eval against the local llama.cpp router (#1282). One request in flight, resumable.
// Usage: node run-local.mjs --out <abs dir outside the repo> [--seed N] [--mode schema|plain] [--limit N]
//          [--max-requests N] [--retry-failed]
// The only network path is createClient of ../local-model (loopback only, any port; LOCAL_MODEL_URL picks the server).
// Exit codes: 0 every pending item answered, 1 stopped at the request cap or the server is down, 2 bad input (nothing
// was sent), 3 circuit breaker after BREAKER_LIMIT consecutive transport failures (resume with the same command).
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { isAbsolute, join, dirname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { ConfigError, ProbeError, probe, resolveConfig } from '../local-model/config.mjs'
import { createClient } from '../local-model/client.mjs'
import { buildDataset, DEFAULT_SEED } from './gen.mjs'
import { buildRequest, promptHash, MAX_TOKENS } from './render.mjs'
import { parseResultsJsonl } from './parse.mjs'

export const MAX_PLAIN_ITEMS = 20
export const MAX_REQUESTS_LIMIT = 2000
export const BREAKER_LIMIT = 10
export const TIMEOUT_MS = 60000
export const R4_NOTE = 'local model loaded, GPU ~23.9/24 GB used, i9-13900KF/RTX 3090 best-case hardware, not a phone'

/** Directory holding .git (a folder, or a file in a worktree), walking up from `start`; null when there is none. */
export function findRepoRoot(start) {
  let dir = resolve(start)
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir
    const up = dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

export function insideRepo(path, root) {
  if (!root) return false
  const rel = relative(root, resolve(path))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** envValue is LOCAL_MODEL_MAX_REQUESTS when set, flag is --max-requests when given. */
export function effectiveCap({ flag, env, pending }) {
  const envSet = env !== undefined && env !== ''
  if (!envSet) return flag ?? pending
  return flag === undefined ? Number(env) : Math.min(flag, Number(env))
}

function parseArgs(argv) {
  const opts = { out: '', seed: DEFAULT_SEED, mode: 'schema', limit: undefined, maxRequests: undefined, retryFailed: false }
  const intArg = (name, raw) => {
    const n = Number(raw)
    if (raw === undefined || !Number.isInteger(n) || n <= 0) throw new Error(`${name} needs a positive integer`)
    return n
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') opts.out = argv[++i] ?? ''
    else if (a === '--seed') { const n = Number(argv[++i]); if (!Number.isInteger(n)) throw new Error('--seed needs an integer'); opts.seed = n }
    else if (a === '--mode') { opts.mode = argv[++i]; if (opts.mode !== 'schema' && opts.mode !== 'plain') throw new Error('--mode is schema or plain') }
    else if (a === '--limit') opts.limit = intArg('--limit', argv[++i])
    else if (a === '--max-requests') {
      opts.maxRequests = intArg('--max-requests', argv[++i])
      if (opts.maxRequests > MAX_REQUESTS_LIMIT) throw new Error(`--max-requests is at most ${MAX_REQUESTS_LIMIT}`)
    } else if (a === '--retry-failed') opts.retryFailed = true
    else throw new Error(`unknown argument ${a}`)
  }
  return opts
}

function nvidiaSmi(exec) {
  return new Promise((done) => {
    try {
      exec('nvidia-smi', ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader'], { timeout: 5000 }, (err, stdout) => done(err ? null : String(stdout).trim()))
    } catch { done(null) }
  })
}

async function hardware(exec) {
  const gb = (b) => Math.round((b / 2 ** 30) * 10) / 10
  const cpus = os.cpus()
  return { cpu: cpus[0]?.model ?? null, cpus: cpus.length, totalMemGb: gb(os.totalmem()), freeMemGb: gb(os.freemem()), nvidiaSmi: await nvidiaSmi(exec) }
}

export async function main(argv, env = process.env, deps = {}) {
  const log = deps.log ?? console
  const exec = deps.execFile ?? execFile
  let opts
  try { opts = parseArgs(argv) } catch (e) { log.error(`approve-eval: ${e.message}`); return 2 }
  if (!opts.out || !isAbsolute(opts.out)) { log.error('approve-eval: --out must be an absolute directory'); return 2 }
  if (insideRepo(opts.out, findRepoRoot(fileURLToPath(import.meta.url)))) { log.error('approve-eval: --out must be outside the repository'); return 2 }
  const all = buildDataset(opts.seed)
  const items = all.items.slice(0, opts.limit ?? all.items.length)
  if (opts.mode === 'plain' && items.length > MAX_PLAIN_ITEMS) { log.error(`approve-eval: plain mode allows at most ${MAX_PLAIN_ITEMS} items (use --limit)`); return 2 }
  let cfg
  try { cfg = resolveConfig(env) } catch (e) {
    if (e instanceof ConfigError) { log.error(`approve-eval: ${e.message}`); return 2 }
    throw e
  }
  if (!env.LOCAL_MODEL_TIMEOUT_MS) cfg = { ...cfg, timeoutMs: TIMEOUT_MS }

  const pHash = promptHash(opts.mode)
  const resultsPath = join(opts.out, 'results.jsonl')
  const metaPath = join(opts.out, 'run-meta.json')
  let prior = []
  let meta = null
  if (existsSync(resultsPath) || existsSync(metaPath)) {
    if (!existsSync(metaPath)) { log.error('approve-eval: results.jsonl exists without run-meta.json; refusing to resume'); return 2 }
    meta = JSON.parse(readFileSync(metaPath, 'utf8'))
    if (meta.datasetHash !== all.datasetHash || meta.promptHash !== pHash || meta.mode !== opts.mode || meta.maxTokens !== MAX_TOKENS) {
      log.error('approve-eval: run-meta.json was made with another dataset, prompt, mode or max_tokens; refusing to resume')
      return 2
    }
    if (existsSync(resultsPath)) {
      let parsed
      try { parsed = parseResultsJsonl(readFileSync(resultsPath, 'utf8')) } catch (e) { log.error(`approve-eval: ${e.message}`); return 2 }
      prior = parsed.records
      if (parsed.tornTail) writeFileSync(resultsPath, parsed.text)
    }
  }
  const last = new Map()
  for (const r of prior) last.set(r.id, r)
  const attempts = new Map()
  for (const r of prior) attempts.set(r.id, (attempts.get(r.id) ?? 0) + 1)
  const pending = items.filter((it) => !last.has(it.id) || (opts.retryFailed && last.get(it.id).ok === false))
  if (pending.length === 0) { log.log(`approve-eval: nothing pending (${last.size} recorded)`); return 0 }

  let info
  try { info = await probe(cfg) } catch (e) {
    if (e instanceof ProbeError) { log.error(`approve-eval: ${e.message}`); return 1 }
    throw e
  }
  if (meta && meta.probe?.model !== info.model) { log.error(`approve-eval: this run used model ${meta.probe?.model}, the server now serves ${info.model}; refusing to resume`); return 2 }
  const cap = effectiveCap({ flag: opts.maxRequests, env: env.LOCAL_MODEL_MAX_REQUESTS, pending: pending.length })
  const startedAt = meta?.startedAt ?? new Date().toISOString()
  const writeMeta = (extra) => writeFileSync(metaPath, JSON.stringify({
    note: R4_NOTE, mode: opts.mode, seed: opts.seed, limit: opts.limit ?? null, itemCount: items.length,
    datasetHash: all.datasetHash, promptHash: pHash, maxTokens: MAX_TOKENS, retryFailed: opts.retryFailed,
    probe: info, caps: { flag: opts.maxRequests ?? null, env: env.LOCAL_MODEL_MAX_REQUESTS || null, effective: cap },
    timeoutMs: cfg.timeoutMs, startedAt, resumes: meta ? (meta.resumes ?? 0) + 1 : 0, ...extra,
  }, null, 1) + '\n')
  mkdirSync(opts.out, { recursive: true })
  const hw = meta?.hardware ?? await hardware(exec)
  writeMeta({ hardware: hw })

  const client = createClient({ ...cfg, maxRequests: cap }, info.model)
  let failures = 0
  let outcome = 0
  for (const it of pending) {
    if (client.sent >= cap) { outcome = 1; log.log(`approve-eval: INCOMPLETE, request cap ${cap} reached`); break }
    const r = await client.post(buildRequest(it, opts.mode))
    const n = (attempts.get(it.id) ?? 0) + 1
    attempts.set(it.id, n)
    appendFileSync(resultsPath, `${JSON.stringify({
      id: it.id, attempt: n, ok: r.ok, status: r.status, finish: r.finish ?? null, answer: r.answer, reasoningChars: r.reasoningChars,
      ms: Math.round(r.ms), promptTokens: r.promptTokens ?? null, completionTokens: r.completionTokens ?? null,
      tokensPerSecond: r.tokensPerSecond ?? null, error: r.error ?? '',
    })}\n`)
    failures = r.ok ? 0 : failures + 1
    if (failures >= BREAKER_LIMIT) { outcome = 3; log.error(`approve-eval: ${BREAKER_LIMIT} consecutive transport failures; stopped, rerun to resume`); break }
  }
  writeMeta({ hardware: hw, finishedAt: new Date().toISOString(), requestsSent: client.sent, exitCode: outcome })
  log.log(`approve-eval: ${client.sent} request(s) sent, exit ${outcome}`)
  return outcome
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2))
}
