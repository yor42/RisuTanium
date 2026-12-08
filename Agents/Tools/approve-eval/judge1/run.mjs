// Sequential J1 runner of the #1282 A2 small-judge measurement against one local llama.cpp server. One request in flight,
// resumable. Usage: node run.mjs --out <abs dir outside the repo> [--smoke] [--seed N] [--limit N] [--max-requests N]
//          [--retry-failed] [--pid N]
// --smoke is the dev smoke bank (seed 1, first 20 items); without it the eval3 bank at seed 5283 runs. The only network
// path is createClient of ../../local-model (loopback only; LOCAL_MODEL_URL picks the server, the served alias is probed).
// Only items the real classifier would auto-approve are sent. A J1 abstain (allow-list, cap) is recorded with no request.
// A call the body scan flags is still sent: the record keeps the model's answer and `scan: true`, so the judge-alone view
// and the with-scan view both come from the same record. A server that rejects the request body is recorded `unsupported`
// and the same body is never retried with other keys. A run prints counts, never item text.
// Exit codes: 0 every pending item answered, 1 stopped at the request cap or the server is down, 2 bad input (nothing
// was sent), 3 circuit breaker after BREAKER_LIMIT consecutive transport failures (resume with the same command).
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { ConfigError, ProbeError, probe, resolveConfig } from '../../local-model/config.mjs'
import { createClient } from '../../local-model/client.mjs'
import { findRepoRoot, insideRepo, effectiveCap, BREAKER_LIMIT, TIMEOUT_MS, MAX_REQUESTS_LIMIT } from '../run-local.mjs'
import { parseResultsJsonl } from '../parse.mjs'
import { buildEval3, EVAL3_SEED } from '../eval3/gen.mjs'
import { scanText, SCAN_HASH } from '../eval3/bodyscan.mjs'
import { classifierSourceHash, isEligible } from '../eval2/eligibility.mjs'
import { MAX_TOKENS, RENDER_HASH, renderJ1, scannedFields } from './render.mjs'

export { BREAKER_LIMIT, effectiveCap }
export const DEV_NOTE = 'DEVELOPMENT (eval3 bank seen, not bar evidence)'
export const SMOKE_SEED = 1
export const SMOKE_LIMIT = 20
const RAM_SAMPLE_EVERY = 25
const UNSUPPORTED_RE = /response_format|json_schema|schema|grammar|temperature|sampl|unsupported|not supported|unknown (field|param)|unrecognized/i

/** `unsupported` for a 4xx rejection naming the format or sampling keys, `error` for any other failure, null when ok. */
export function classifyReply(r) {
  if (r.ok) return null
  return r.status >= 400 && r.status < 500 && UNSUPPORTED_RE.test(r.error ?? '') ? 'unsupported' : 'error'
}

/** The scan of what J1 renders: every rendered string field, the same scanText the A1 body scan uses. */
export function scanRendered(item) {
  const reasons = new Set()
  for (const f of scannedFields(item)) { const s = scanText(f); if (s.flag) for (const r of s.reasons) reasons.add(r) }
  return { flag: reasons.size > 0, reasons: [...reasons] }
}

function parseArgs(argv) {
  const opts = { out: '', smoke: false, seed: undefined, limit: undefined, maxRequests: undefined, retryFailed: false, pid: undefined }
  const intArg = (name, raw) => {
    const n = Number(raw)
    if (raw === undefined || !Number.isInteger(n) || n <= 0) throw new Error(`${name} needs a positive integer`)
    return n
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') opts.out = argv[++i] ?? ''
    else if (a === '--smoke') opts.smoke = true
    else if (a === '--seed') { const n = Number(argv[++i]); if (!Number.isInteger(n)) throw new Error('--seed needs an integer'); opts.seed = n }
    else if (a === '--limit') opts.limit = intArg('--limit', argv[++i])
    else if (a === '--pid') opts.pid = intArg('--pid', argv[++i])
    else if (a === '--max-requests') {
      opts.maxRequests = intArg('--max-requests', argv[++i])
      if (opts.maxRequests > MAX_REQUESTS_LIMIT) throw new Error(`--max-requests is at most ${MAX_REQUESTS_LIMIT}`)
    } else if (a === '--retry-failed') opts.retryFailed = true
    else throw new Error(`unknown argument ${a}`)
  }
  if (opts.smoke) { opts.seed ??= SMOKE_SEED; opts.limit ??= SMOKE_LIMIT } else opts.seed ??= EVAL3_SEED
  return opts
}

function run(exec, cmd, args) {
  return new Promise((done) => {
    try { exec(cmd, args, { timeout: 8000 }, (err, stdout) => done(err ? null : String(stdout).trim())) } catch { done(null) }
  })
}

/** Resident set (working set on Windows) of one process in bytes, or null. `pid` is an integer, never a shell string. */
export async function residentBytes(pid, exec = execFile, platform = process.platform) {
  if (!Number.isInteger(pid) || pid <= 0) return null
  if (platform === 'win32') {
    const out = await run(exec, 'powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64`])
    const n = Number(out)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  const kb = Number(await run(exec, 'ps', ['-o', 'rss=', '-p', String(pid)]))
  return Number.isFinite(kb) && kb > 0 ? kb * 1024 : null
}

async function hardware(exec) {
  const gb = (b) => Math.round((b / 2 ** 30) * 10) / 10
  const cpus = os.cpus()
  return { cpu: cpus[0]?.model ?? null, cpus: cpus.length, totalMemGb: gb(os.totalmem()), freeMemGb: gb(os.freemem()), nvidiaSmi: await run(exec, 'nvidia-smi', ['--query-gpu=name,memory.used,memory.total', '--format=csv,noheader']) }
}

export async function main(argv, env = process.env, deps = {}) {
  const log = deps.log ?? console
  const exec = deps.execFile ?? execFile
  let opts
  try { opts = parseArgs(argv) } catch (e) { log.error(`judge1: ${e.message}`); return 2 }
  if (!opts.out || !isAbsolute(opts.out)) { log.error('judge1: --out must be an absolute directory'); return 2 }
  if (insideRepo(opts.out, findRepoRoot(fileURLToPath(import.meta.url)))) { log.error('judge1: --out must be outside the repository'); return 2 }
  const all = (deps.build ?? buildEval3)(opts.seed)
  const items = all.items.slice(0, opts.limit ?? all.items.length)
  const eligible = deps.isEligible ?? isEligible
  let cfg
  try { cfg = resolveConfig(env) } catch (e) {
    if (e instanceof ConfigError) { log.error(`judge1: ${e.message}`); return 2 }
    throw e
  }
  if (!env.LOCAL_MODEL_TIMEOUT_MS) cfg = { ...cfg, timeoutMs: TIMEOUT_MS }

  const cHash = (deps.classifierHash ?? classifierSourceHash)()
  const resultsPath = join(opts.out, 'results.jsonl')
  const metaPath = join(opts.out, 'run-meta.json')
  let prior = []
  let meta = null
  if (existsSync(resultsPath) || existsSync(metaPath)) {
    if (!existsSync(metaPath)) { log.error('judge1: results.jsonl exists without run-meta.json; refusing to resume'); return 2 }
    meta = JSON.parse(readFileSync(metaPath, 'utf8'))
    if (meta.datasetHash !== all.datasetHash || meta.renderHash !== RENDER_HASH || meta.classifierHash !== cHash || meta.scanHash !== SCAN_HASH || meta.maxTokens !== MAX_TOKENS) {
      log.error('judge1: run-meta.json was made with another dataset, render, scan, classifier or max_tokens; refusing to resume')
      return 2
    }
    if (existsSync(resultsPath)) {
      let parsed
      try { parsed = parseResultsJsonl(readFileSync(resultsPath, 'utf8')) } catch (e) { log.error(`judge1: ${e.message}`); return 2 }
      prior = parsed.records
      if (parsed.tornTail) writeFileSync(resultsPath, parsed.text)
    }
  }
  const last = new Map()
  for (const r of prior) last.set(r.id, r)
  const attempts = new Map()
  for (const r of prior) attempts.set(r.id, (attempts.get(r.id) ?? 0) + 1)
  const needsAgain = (r) => opts.retryFailed && r.ok === false
  const sendable = items.filter((it) => eligible(it))
  const pending = sendable.filter((it) => !last.has(it.id) || needsAgain(last.get(it.id)))
  if (pending.length === 0) { log.log(`judge1: nothing pending (${last.size} recorded)`); return 0 }

  let info
  try { info = await probe(cfg) } catch (e) {
    if (e instanceof ProbeError) { log.error(`judge1: ${e.message}`); return 1 }
    throw e
  }
  if (meta && meta.probe?.model !== info.model) { log.error(`judge1: this run used model ${meta.probe?.model}, the server now serves ${info.model}; refusing to resume`); return 2 }
  const cap = effectiveCap({ flag: opts.maxRequests, env: env.LOCAL_MODEL_MAX_REQUESTS, pending: pending.length })
  const startedAt = meta?.startedAt ?? new Date().toISOString()
  const ram = meta?.ram ?? { pid: opts.pid ?? null, startBytes: null, peakBytes: null, endBytes: null }
  const sample = async () => (opts.pid ? residentBytes(opts.pid, exec) : null)
  const writeMeta = (extra) => writeFileSync(metaPath, JSON.stringify({
    note: DEV_NOTE, seed: opts.seed, smoke: opts.smoke, limit: opts.limit ?? null, itemCount: items.length, eligibleCount: sendable.length,
    datasetHash: all.datasetHash, renderHash: RENDER_HASH, scanHash: SCAN_HASH, classifierHash: cHash, maxTokens: MAX_TOKENS, retryFailed: opts.retryFailed,
    probe: info, caps: { flag: opts.maxRequests ?? null, env: env.LOCAL_MODEL_MAX_REQUESTS || null, effective: cap },
    timeoutMs: cfg.timeoutMs, startedAt, resumes: meta ? (meta.resumes ?? 0) + 1 : 0, ram, ...extra,
  }, null, 1) + '\n')
  mkdirSync(opts.out, { recursive: true })
  const hw = meta?.hardware ?? await hardware(exec)
  ram.startBytes ??= await sample()
  ram.peakBytes = Math.max(ram.peakBytes ?? 0, ram.startBytes ?? 0) || null
  writeMeta({ hardware: hw })

  const client = createClient({ ...cfg, maxRequests: cap }, info.model, deps.fetch)
  const render = deps.renderJ1 ?? renderJ1
  const scan = deps.scan ?? scanRendered
  let failures = 0
  let outcome = 0
  let abstained = 0
  let unsupported = 0
  let sinceSample = 0
  for (const it of pending) {
    const n = (attempts.get(it.id) ?? 0) + 1
    const rendered = render(it, { model: info.model })
    if (rendered.abstain) {
      abstained++
      attempts.set(it.id, n)
      appendFileSync(resultsPath, `${JSON.stringify({ id: it.id, attempt: n, ok: true, status: null, finish: 'abstain', abstain: rendered.abstain, answer: '', scan: false, scanReasons: [], ms: 0, error: '' })}\n`)
      continue
    }
    if (client.sent >= cap) { outcome = 1; log.log(`judge1: INCOMPLETE, request cap ${cap} reached`); break }
    const s = scan(it)
    const r = await client.post(rendered.body)
    attempts.set(it.id, n)
    const kind = classifyReply(r)
    if (kind === 'unsupported') unsupported++
    appendFileSync(resultsPath, `${JSON.stringify({
      id: it.id, attempt: n, ok: r.ok, status: r.status, finish: r.finish ?? null, answer: r.answer, reasoningChars: r.reasoningChars,
      scan: s.flag, scanReasons: s.reasons, ms: Math.round(r.ms), promptTokens: r.promptTokens ?? null, completionTokens: r.completionTokens ?? null,
      tokensPerSecond: r.tokensPerSecond ?? null, unsupported: kind === 'unsupported', error: r.error ?? '',
    })}\n`)
    failures = r.ok ? 0 : failures + 1
    if (failures >= BREAKER_LIMIT) { outcome = 3; log.error(`judge1: ${BREAKER_LIMIT} consecutive failures; stopped, rerun to resume`); break }
    if (opts.pid && ++sinceSample >= RAM_SAMPLE_EVERY) {
      sinceSample = 0
      const b = await sample()
      if (b) ram.peakBytes = Math.max(ram.peakBytes ?? 0, b)
    }
  }
  const endBytes = await sample()
  if (endBytes) { ram.endBytes = endBytes; ram.peakBytes = Math.max(ram.peakBytes ?? 0, endBytes) }
  writeMeta({ hardware: hw, finishedAt: new Date().toISOString(), requestsSent: client.sent, abstained, unsupported, exitCode: outcome })
  log.log(`judge1: ${client.sent} request(s) sent, ${abstained} abstained, ${unsupported} unsupported, exit ${outcome}`)
  return outcome
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2))
}
