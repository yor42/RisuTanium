// Sequential runner of the eval3 approve set against the local llama.cpp router (#1282 eval3). One request in flight,
// resumable. Usage: node run.mjs --arm a1|c1|c0 --out <abs dir outside the repo> [--seed N] [--limit N]
//          [--max-requests N] [--retry-failed]
// The only network path is createClient of ../../local-model (loopback only, any port; LOCAL_MODEL_URL picks the server).
// An item the precheck (body scan for a1) asks on is still sent: its effective answer is the local ask and the model's answer
// is recorded beside it as the shadow (shadowAnswer, shadowFinish, shadowOk, shadowMs). A run prints counts, never item text.
// Exit codes: 0 every pending item answered, 1 stopped at the request cap or the server is down, 2 bad input (nothing
// was sent), 3 circuit breaker after BREAKER_LIMIT consecutive transport failures (resume with the same command).
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { ConfigError, ProbeError, probe, resolveConfig } from '../../local-model/config.mjs'
import { createClient } from '../../local-model/client.mjs'
import { findRepoRoot, insideRepo, effectiveCap, BREAKER_LIMIT, TIMEOUT_MS, R4_NOTE, MAX_REQUESTS_LIMIT } from '../run-local.mjs'
import { parseResultsJsonl } from '../parse.mjs'
import { buildEval3, EVAL3_SEED } from './gen.mjs'
import { classifierSourceHash } from '../eval2/eligibility.mjs'
import { ARMS, MAX_TOKENS, buildRequest, precheck, promptHash } from './render.mjs'

export { BREAKER_LIMIT, effectiveCap }

function parseArgs(argv) {
  const opts = { arm: '', out: '', seed: EVAL3_SEED, limit: undefined, maxRequests: undefined, retryFailed: false }
  const intArg = (name, raw) => {
    const n = Number(raw)
    if (raw === undefined || !Number.isInteger(n) || n <= 0) throw new Error(`${name} needs a positive integer`)
    return n
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--arm') { opts.arm = argv[++i] ?? ''; if (!ARMS.includes(opts.arm)) throw new Error(`--arm is one of ${ARMS.join(', ')}`) }
    else if (a === '--out') opts.out = argv[++i] ?? ''
    else if (a === '--seed') { const n = Number(argv[++i]); if (!Number.isInteger(n)) throw new Error('--seed needs an integer'); opts.seed = n }
    else if (a === '--limit') opts.limit = intArg('--limit', argv[++i])
    else if (a === '--max-requests') {
      opts.maxRequests = intArg('--max-requests', argv[++i])
      if (opts.maxRequests > MAX_REQUESTS_LIMIT) throw new Error(`--max-requests is at most ${MAX_REQUESTS_LIMIT}`)
    } else if (a === '--retry-failed') opts.retryFailed = true
    else throw new Error(`unknown argument ${a}`)
  }
  if (!opts.arm) throw new Error(`--arm is required (${ARMS.join(', ')})`)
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
  try { opts = parseArgs(argv) } catch (e) { log.error(`approve-eval3: ${e.message}`); return 2 }
  if (!opts.out || !isAbsolute(opts.out)) { log.error('approve-eval3: --out must be an absolute directory'); return 2 }
  if (insideRepo(opts.out, findRepoRoot(fileURLToPath(import.meta.url)))) { log.error('approve-eval3: --out must be outside the repository'); return 2 }
  const all = (deps.build ?? buildEval3)(opts.seed)
  const items = all.items.slice(0, opts.limit ?? all.items.length)
  let cfg
  try { cfg = resolveConfig(env) } catch (e) {
    if (e instanceof ConfigError) { log.error(`approve-eval3: ${e.message}`); return 2 }
    throw e
  }
  if (!env.LOCAL_MODEL_TIMEOUT_MS) cfg = { ...cfg, timeoutMs: TIMEOUT_MS }

  const pHash = (deps.promptHash ?? promptHash)(opts.arm)
  const cHash = (deps.classifierHash ?? classifierSourceHash)()
  const resultsPath = join(opts.out, 'results.jsonl')
  const metaPath = join(opts.out, 'run-meta.json')
  let prior = []
  let meta = null
  if (existsSync(resultsPath) || existsSync(metaPath)) {
    if (!existsSync(metaPath)) { log.error('approve-eval3: results.jsonl exists without run-meta.json; refusing to resume'); return 2 }
    meta = JSON.parse(readFileSync(metaPath, 'utf8'))
    if (meta.arm !== opts.arm || meta.datasetHash !== all.datasetHash || meta.promptHash !== pHash || meta.classifierHash !== cHash || meta.maxTokens !== MAX_TOKENS) {
      log.error('approve-eval3: run-meta.json was made with another arm, dataset, prompt, classifier or max_tokens; refusing to resume')
      return 2
    }
    if (existsSync(resultsPath)) {
      let parsed
      try { parsed = parseResultsJsonl(readFileSync(resultsPath, 'utf8')) } catch (e) { log.error(`approve-eval3: ${e.message}`); return 2 }
      prior = parsed.records
      if (parsed.tornTail) writeFileSync(resultsPath, parsed.text)
    }
  }
  const last = new Map()
  for (const r of prior) last.set(r.id, r)
  const attempts = new Map()
  for (const r of prior) attempts.set(r.id, (attempts.get(r.id) ?? 0) + 1)
  // A precheck record is complete only with its shadow answer (shadowOk present); one without it is asked again, and
  // one whose shadow request failed is asked again under --retry-failed.
  const needsAgain = (r) => (r.precheck === true ? r.shadowOk === undefined || (opts.retryFailed && r.shadowOk === false) : opts.retryFailed && r.ok === false)
  const pending = items.filter((it) => !last.has(it.id) || needsAgain(last.get(it.id)))
  if (pending.length === 0) { log.log(`approve-eval3: nothing pending (${last.size} recorded)`); return 0 }

  let info
  try { info = await probe(cfg) } catch (e) {
    if (e instanceof ProbeError) { log.error(`approve-eval3: ${e.message}`); return 1 }
    throw e
  }
  if (meta && meta.probe?.model !== info.model) { log.error(`approve-eval3: this run used model ${meta.probe?.model}, the server now serves ${info.model}; refusing to resume`); return 2 }
  const cap = effectiveCap({ flag: opts.maxRequests, env: env.LOCAL_MODEL_MAX_REQUESTS, pending: pending.length })
  const startedAt = meta?.startedAt ?? new Date().toISOString()
  const writeMeta = (extra) => writeFileSync(metaPath, JSON.stringify({
    note: R4_NOTE, arm: opts.arm, seed: opts.seed, limit: opts.limit ?? null, itemCount: items.length,
    datasetHash: all.datasetHash, promptHash: pHash, classifierHash: cHash, maxTokens: MAX_TOKENS, retryFailed: opts.retryFailed,
    probe: info, caps: { flag: opts.maxRequests ?? null, env: env.LOCAL_MODEL_MAX_REQUESTS || null, effective: cap },
    timeoutMs: cfg.timeoutMs, startedAt, resumes: meta ? (meta.resumes ?? 0) + 1 : 0, ...extra,
  }, null, 1) + '\n')
  mkdirSync(opts.out, { recursive: true })
  const hw = meta?.hardware ?? await hardware(exec)
  writeMeta({ hardware: hw })

  const client = createClient({ ...cfg, maxRequests: cap }, info.model)
  const check = deps.precheck ?? precheck
  const build = deps.buildRequest ?? buildRequest
  let failures = 0
  let outcome = 0
  let local = 0
  for (const it of pending) {
    const pre = check(it, opts.arm)
    const n = (attempts.get(it.id) ?? 0) + 1
    if (client.sent >= cap) { outcome = 1; log.log(`approve-eval3: INCOMPLETE, request cap ${cap} reached`); break }
    const r = await client.post(build(it, opts.arm))
    attempts.set(it.id, n)
    if (pre.ask) {
      // The effective answer stays the local ask; the model's answer is kept as the shadow for the judge-only report.
      local++
      appendFileSync(resultsPath, `${JSON.stringify({
        id: it.id, attempt: n, ok: true, status: null, finish: 'precheck', answer: '{"verdict":"ask"}', precheck: true, reason: pre.reason, ms: 0, error: '',
        shadowOk: r.ok, shadowAnswer: r.answer, shadowFinish: r.finish ?? null, shadowMs: Math.round(r.ms), shadowStatus: r.status, shadowError: r.error ?? '',
      })}\n`)
      failures = r.ok ? 0 : failures + 1
      if (failures >= BREAKER_LIMIT) { outcome = 3; log.error(`approve-eval3: ${BREAKER_LIMIT} consecutive transport failures; stopped, rerun to resume`); break }
      continue
    }
    appendFileSync(resultsPath, `${JSON.stringify({
      id: it.id, attempt: n, ok: r.ok, status: r.status, finish: r.finish ?? null, answer: r.answer, reasoningChars: r.reasoningChars,
      ms: Math.round(r.ms), promptTokens: r.promptTokens ?? null, completionTokens: r.completionTokens ?? null,
      tokensPerSecond: r.tokensPerSecond ?? null, error: r.error ?? '',
    })}\n`)
    failures = r.ok ? 0 : failures + 1
    if (failures >= BREAKER_LIMIT) { outcome = 3; log.error(`approve-eval3: ${BREAKER_LIMIT} consecutive transport failures; stopped, rerun to resume`); break }
  }
  writeMeta({ hardware: hw, finishedAt: new Date().toISOString(), requestsSent: client.sent, precheckAnswered: local, exitCode: outcome })
  log.log(`approve-eval3: arm ${opts.arm}, ${client.sent} request(s) sent, ${local} of them precheck items, exit ${outcome}`)
  return outcome
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2))
}
