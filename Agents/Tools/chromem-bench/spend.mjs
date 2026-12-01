// Spend guard for the #996 N2/N3 paid steps (S0 preflight, SC calibration, S1 generation, S2 embeddings, S3 judge, S4 answers).
// Pure Node ESM, no src imports. Every request of these steps goes through StepBudget, so the dollar, request and host rules
// live in one place (see Agents/stages/996/N2-N3-PLAN.md section 4).
//
// Key rule (as judge.mjs): the key is read only from process.env.OPENROUTER_API_KEY, inside `send`, into the Authorization
// header of that one request. It is never printed, logged, stored, put in an error string or passed on; provider text is
// stored and thrown only through `scrub`. No attribution header is sent.
// Spend rule: before every request `reserve` holds a worst case; a request that would take (spent + in-flight holds + this
// hold) past the step cap, the overall cap or the step's request cap is refused before it is sent, so concurrent requests
// cannot overshoot. The hold is replaced by the reported `usage.cost`; with no reported cost the hold stays as the charge and
// the ledger row is flagged. The ledger `spend.jsonl` in the output directory is re-summed whenever a step begins and when a
// budget is constructed, so a second process refuses a step that is already at its cap; only a new approved spend raises it.
// Cache: the raw 2xx reply is kept at <dir>/<step>/<sha1 of the request body>.json (key text scrubbed) and read instead of calling.
// Stop: the first 401, 402, 403 or 429 stops every later request of this budget instance.
// One ledger: every script takes the same --work directory; its spend.jsonl starts with a header line holding the overall cap,
// written by preflight.mjs (S0). A later step refuses a missing ledger, a missing header or a different overall cap, and no
// step cap may exceed STEP_CEILINGS (the plan's Reduced caps).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { KEY_ENV, assertAllowedUrl, isFreeHost, scrub } from './judge.mjs'

export const MODELS = {
  generator: 'deepseek/deepseek-chat-v3.1',
  main: 'deepseek/deepseek-chat-v3.1',
  grader: 'deepseek/deepseek-chat-v3.1',
  embedder: 'openai/text-embedding-3-small',
  judge: 'typesafe/jev-1.14',
}
// USD per token. The chat prices are the repo's own snapshot (openrouterRows.fixture.json); the embedding price is the
// vendor-claimed figure, unverified.
export const LIST_PRICES = { 'deepseek/deepseek-chat-v3.1': { in: 0.25e-6, out: 0.95e-6 } }
export const EMBED_USD_PER_TOKEN = 0.02e-6
export const EMBED_RESERVE_FACTOR = 2
export const DECISION_RESERVE_FACTOR = 1.5
// Reserve per width-30 Decisions request before calibration measured one (about 10x the #993 figure); width scales it.
export const DEFAULT_DECISION_RESERVE_30 = 0.002
export const DEFAULT_BASE = 'https://openrouter.ai'
export const PATHS = { chat: '/api/v1/chat/completions', embed: '/api/v1/embeddings', decide: '/api/alpha/decisions' }
// The plan's Reduced step caps (USD) and overall cap: no CLI may ask for more, and the overall cap is fixed by the ledger header
// that the S0 preflight writes (one ledger per work directory, shared by every step).
export const STEP_CEILINGS = { S0: 0.1, SC: 0.1, S1: 1.0, S2: 0.1, S3: 2.5, S4: 4.5, S4g: 0.8 }
export const OVERALL_CEILING = 8.5

const FORBIDDEN_HOST = /(^|\.)risuai\.(xyz|net|com)$|(^|\.)realm\./i
const ALLOWED_PATHS = new Set(Object.values(PATHS))
const ACCOUNT_STATUS = [401, 402, 403, 429]
const STEP_NAME = /^[A-Za-z0-9_-]+$/
const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const CAP_SLACK = 1e-9

export class CapError extends Error {}
export class StopError extends Error {}

const WIDE = /[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-䶿一-鿿가-힯豈-﫿＀-￯]/

/** Conservative token estimate: CJK, Hangul and kana count 1 per character, every other character counts 1/3. */
export function estimateTokens(text) {
  let wide = 0
  let other = 0
  for (const ch of String(text ?? '')) {
    if (WIDE.test(ch) || ch.codePointAt(0) >= 0x20000) wide++
    else other++
  }
  return wide + Math.ceil(other / 3)
}

export const sha1 = (s) => createHash('sha1').update(s).digest('hex')

const within = (child, parent) => {
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
  const rel = path.relative(norm(parent), norm(child))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** The absolute output directory, or a throw: it must be absolute, outside this repository and outside any other git checkout. */
export function assertOutDir(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw new Error('output directory must be an absolute path')
  const abs = path.resolve(dir)
  if (within(abs, REPO_ROOT)) throw new Error('output directory must be outside the repository')
  for (let d = abs; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) throw new Error('output directory must be outside any git checkout')
    if (path.dirname(d) === d) break
  }
  return abs
}

const samePath = (a, b) => {
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
  return norm(a) === norm(b)
}

/**
 * The single work directory of a run. Every paid step keeps its ledger, caches and outputs there, so the overall cap cannot
 * restart at zero in another directory. `aliases` (--out, CHROMEM_OUT, --n2) are accepted only when they resolve to the same
 * directory; `vec` (CHROMEM_VEC) must lie inside it.
 */
export function resolveWork({ work, aliases = [], vec } = {}) {
  if (!work) throw new Error('--work <absolute directory outside the repository> is required: every step shares one ledger there')
  const dir = assertOutDir(work)
  for (const a of aliases) {
    if (a === undefined || a === null || a === '') continue
    if (!samePath(assertOutDir(a), dir)) throw new Error(`--out, --n2 and CHROMEM_OUT must equal the work directory ${dir}`)
  }
  if (vec && !within(path.resolve(vec), dir)) throw new Error('the vector directory must lie inside the work directory')
  return dir
}

/** The ledger header of `dir`: the object, null when a ledger exists without a header line, undefined when there is no ledger. */
export function readLedgerHeader(dir) {
  let text
  try { text = fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8') } catch { return undefined }
  try {
    const h = JSON.parse(text.split('\n', 1)[0])
    if (h && h.header === true && Number.isFinite(h.overall_cap_usd) && h.overall_cap_usd > 0) return h
  } catch { /* no header */ }
  return null
}

/**
 * Throws unless the ledger of `dir` may be used: it must exist (only `init`, the S0 preflight, may create it), carry a header
 * and, when `overallUsd` is given, hold exactly that overall cap. Returns the header, or null when `init` found no ledger.
 */
export function checkLedger(dir, overallUsd, { init = false } = {}) {
  const h = readLedgerHeader(dir)
  if (h === undefined) {
    if (!init) throw new Error(`no ledger at ${path.join(dir, 'spend.jsonl')}: run preflight.mjs (step S0) with this work directory first`)
    return null
  }
  if (h === null) throw new Error('the ledger has no header line: it was not written by preflight.mjs')
  if (overallUsd !== undefined && overallUsd !== h.overall_cap_usd) throw new Error(`overall cap ${overallUsd} differs from the ledger header's ${h.overall_cap_usd}`)
  return h
}

/** The URL object when `url` may be requested: openrouter.ai over https with one of the three exact paths. Loopback and .invalid hosts only with allowFree (tests). */
export function checkUrl(url, allowFree = false) {
  let u
  try { u = new URL(url) } catch { throw new Error('refused: not a URL') }
  if (u.username || u.password) throw new Error('refused: url carries credentials')
  if (FORBIDDEN_HOST.test(u.hostname)) throw new Error(`refusing to contact ${u.hostname}`)
  assertAllowedUrl(url)
  if (!ALLOWED_PATHS.has(u.pathname)) throw new Error(`refused: path ${u.pathname} is not one of ${[...ALLOWED_PATHS].join(', ')}`)
  if (u.search || u.hash) throw new Error('refused: no query or fragment')
  if (isFreeHost(url)) {
    if (!allowFree) throw new Error('refused: loopback and .invalid hosts are for tests only')
    return u
  }
  if (u.protocol !== 'https:') throw new Error('refused: https required')
  if (u.hostname.toLowerCase() !== 'openrouter.ai' || u.port) throw new Error('refused: host is not openrouter.ai')
  return u
}

/** Worst-case USD for one chat request: estimated input at list price plus the full max_tokens at the output price. */
export function chatReserve(body, prices) {
  const p = prices[body?.model]
  if (!p) throw new Error(`no list price for model ${body?.model}`)
  if (!Number.isInteger(body.max_tokens) || body.max_tokens <= 0) throw new Error('chat request needs a positive integer max_tokens')
  let tokens = 0
  for (const m of body.messages ?? []) tokens += estimateTokens(m?.content) + 4
  return tokens * p.in + body.max_tokens * p.out
}

/** Worst-case USD for one embeddings request: estimated tokens at the claimed price, doubled. */
export function embedReserve(body) {
  const inputs = Array.isArray(body?.input) ? body.input : [body?.input]
  let tokens = 0
  for (const t of inputs) tokens += estimateTokens(t)
  return tokens * EMBED_USD_PER_TOKEN * EMBED_RESERVE_FACTOR
}

export class StepBudget {
  /**
   * `steps` maps a step name to { usd, requests }; `overallUsd` caps the sum over all steps in the ledger. `base` is the
   * origin the endpoint URLs are built from (tests pass a loopback origin together with allowFree). `fetchFn`, `log` and
   * `prices` are test seams.
   */
  constructor({ dir, overallUsd, steps, base = DEFAULT_BASE, allowFree = false, prices = {}, timeoutMs = 60000, fetchFn, log = console.log, init = false, ceilings = true, replay = false } = {}) {
    this.dir = assertOutDir(dir)
    if (overallUsd !== undefined && !(Number.isFinite(overallUsd) && overallUsd > 0)) throw new Error('overallUsd must be a positive number')
    this.steps = {}
    for (const [name, cfg] of Object.entries(steps ?? {})) {
      if (!STEP_NAME.test(name)) throw new Error(`bad step name ${name}`)
      if (!(Number.isFinite(cfg?.usd) && cfg.usd > 0 && Number.isInteger(cfg?.requests) && cfg.requests > 0)) throw new Error(`step ${name} needs a positive usd and an integer requests cap`)
      // `ceilings: false` is a test seam; no CLI sets it.
      if (ceilings) {
        const ceiling = STEP_CEILINGS[name]
        if (ceiling === undefined) throw new Error(`step ${name} is not a plan step`)
        if (cfg.usd > ceiling * (1 + CAP_SLACK)) throw new Error(`step ${name} cap ${cfg.usd} USD is above the plan's ${ceiling} USD`)
      }
      this.steps[name] = { usd: cfg.usd, requests: cfg.requests }
    }
    // The overall cap lives in the ledger header: S0 (`init`) writes it, every later step must agree with it.
    this.ledgerPath = path.join(this.dir, 'spend.jsonl')
    const header = checkLedger(this.dir, overallUsd, { init })
    if (header === null && overallUsd === undefined) throw new Error('the S0 preflight needs an overall cap')
    this.overallUsd = header ? header.overall_cap_usd : overallUsd
    if (ceilings && this.overallUsd > OVERALL_CEILING * (1 + CAP_SLACK)) throw new Error(`overall cap ${this.overallUsd} USD is above the plan's ${OVERALL_CEILING} USD`)
    this.replay = replay === true
    this.allowFree = allowFree === true
    this.prices = { ...LIST_PRICES, ...prices }
    this.timeoutMs = timeoutMs
    this.fetchFn = fetchFn ?? fetch
    this.log = log
    this.urls = { chat: base + PATHS.chat, embed: base + PATHS.embed, decide: base + PATHS.decide }
    for (const u of Object.values(this.urls)) checkUrl(u, this.allowFree)
    this.stopped = ''
    this.held = new Map()
    this.heldRequests = new Map()
    this.began = new Set()
    this.sentThisRun = 0
    fs.mkdirSync(this.dir, { recursive: true })
    if (header === null) fs.writeFileSync(this.ledgerPath, `${JSON.stringify({ header: true, overall_cap_usd: this.overallUsd })}\n`)
    this.decisionReserve = {}
    this.#loadCalibration()
    this.#resum()
  }

  #loadCalibration() {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(this.dir, 'calibration.json'), 'utf8'))
      for (const [w, v] of Object.entries(j?.decisionReserve ?? {})) if (Number.isFinite(v) && v > 0) this.decisionReserve[w] = v
    } catch { /* no calibration yet */ }
  }

  #resum() {
    this.spent = new Map()
    this.sent = new Map()
    let text = ''
    try { text = fs.readFileSync(this.ledgerPath, 'utf8') } catch { /* no ledger yet */ }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue
      let row
      try { row = JSON.parse(line) } catch { continue }
      if (typeof row?.step !== 'string') continue
      this.spent.set(row.step, (this.spent.get(row.step) ?? 0) + (Number.isFinite(row.cost) ? row.cost : 0))
      this.sent.set(row.step, (this.sent.get(row.step) ?? 0) + 1)
    }
  }

  spentOf(step) { return this.spent.get(step) ?? 0 }
  totalSpent() { let t = 0; for (const v of this.spent.values()) t += v; return t }
  #heldTotal() { let t = 0; for (const v of this.held.values()) t += v; return t }

  setDecisionReserve(width, usd) {
    if (!(Number.isFinite(usd) && usd > 0)) throw new Error('decision reserve must be a positive number')
    this.decisionReserve[String(width)] = usd
    fs.writeFileSync(path.join(this.dir, 'calibration.json'), JSON.stringify({ decisionReserve: this.decisionReserve }))
  }
  decisionReserveFor(width) {
    const set = this.decisionReserve[String(width)]
    return set ?? DEFAULT_DECISION_RESERVE_30 * (width / 30)
  }

  /** Re-reads the ledger and throws CapError when the step (or the overall budget) is already at a cap. Call it before starting a step. */
  begin(step) {
    const cfg = this.steps[step]
    if (!cfg) throw new CapError(`unknown step ${step}`)
    this.#resum()
    if (this.spentOf(step) >= cfg.usd - CAP_SLACK) throw new CapError(`step ${step} is already at its cap of ${cfg.usd} USD`)
    if ((this.sent.get(step) ?? 0) >= cfg.requests) throw new CapError(`step ${step} is already at its request cap of ${cfg.requests}`)
    if (this.totalSpent() >= this.overallUsd - CAP_SLACK) throw new CapError(`the overall cap of ${this.overallUsd} USD is already reached`)
    this.began.add(step)
  }

  /** Holds `usd` for one request or throws; the in-flight holds count against every cap. */
  reserve(step, usd) {
    const cfg = this.steps[step]
    if (!cfg) throw new CapError(`unknown step ${step}`)
    if (this.stopped) throw new StopError(this.stopped)
    if (this.spentOf(step) + (this.held.get(step) ?? 0) + usd > cfg.usd * (1 + CAP_SLACK)) throw new CapError(`step ${step} cap of ${cfg.usd} USD would be passed`)
    if (this.totalSpent() + this.#heldTotal() + usd > this.overallUsd * (1 + CAP_SLACK)) throw new CapError(`overall cap of ${this.overallUsd} USD would be passed`)
    if ((this.sent.get(step) ?? 0) + (this.heldRequests.get(step) ?? 0) + 1 > cfg.requests) throw new CapError(`step ${step} request cap of ${cfg.requests} would be passed`)
    this.held.set(step, (this.held.get(step) ?? 0) + usd)
    this.heldRequests.set(step, (this.heldRequests.get(step) ?? 0) + 1)
  }

  #release(step, usd) {
    this.held.set(step, (this.held.get(step) ?? 0) - usd)
    this.heldRequests.set(step, (this.heldRequests.get(step) ?? 0) - 1)
  }

  #reserveFor(url, body) {
    const p = new URL(url).pathname
    if (p === PATHS.chat) return chatReserve(body, this.prices)
    if (p === PATHS.embed) return embedReserve(body)
    return this.decisionReserveFor(Object.keys(body?.questions ?? {}).length)
  }

  /**
   * One request. Returns { status, raw, cached, cost } where `raw` is the reply text (scrubbed and capped for a non-2xx).
   * Throws CapError before sending when a cap would be passed and StopError after an account refusal.
   */
  async send(step, url, bodyObj) {
    if (!STEP_NAME.test(step)) throw new Error(`bad step name ${step}`)
    checkUrl(url, this.allowFree)
    const body = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj)
    const parsed = typeof bodyObj === 'string' ? JSON.parse(bodyObj) : bodyObj
    const cacheFile = path.join(this.dir, step, `${sha1(body)}.json`)
    try {
      return { status: 200, raw: fs.readFileSync(cacheFile, 'utf8'), cached: true, cost: 0 }
    } catch { /* not cached */ }
    // A replay answers from the cache only: a miss must neither reach the network nor leave a ledger row.
    if (this.replay) throw new Error('replay: the request is not in the cache')
    if (!this.steps[step]) throw new CapError(`unknown step ${step}`)
    const apiKey = process.env[KEY_ENV]
    if (!apiKey && !isFreeHost(url)) throw new Error(`${KEY_ENV} is not set`)
    if (!this.began.has(step)) this.begin(step)
    const hold = this.#reserveFor(url, parsed)
    this.reserve(step, hold)
    const t0 = performance.now()
    let status = 0
    let raw = ''
    let failure = ''
    try {
      // The key goes to a paid host only, never to a loopback or .invalid host (as judge.mjs).
      const headers = { 'content-type': 'application/json', ...(apiKey && !isFreeHost(url) ? { authorization: `Bearer ${apiKey}` } : {}) }
      const res = await this.fetchFn(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error' })
      status = res.status
      raw = await res.text()
    } catch (e) {
      failure = scrub(e?.name === 'TimeoutError' ? 'timeout' : e?.message)
    }
    const ok = status >= 200 && status < 300
    let json = null
    if (ok) { try { json = JSON.parse(raw) } catch { /* unparseable 2xx */ } }
    const u = json?.usage
    const reported = typeof u?.cost === 'number' && Number.isFinite(u.cost) && u.cost >= 0 ? u.cost : null
    // A 2xx or a failed transport may have been billed: with no reported cost the hold is the charge. A non-2xx reply is free.
    const billable = ok || status === 0
    const charge = reported ?? (billable ? hold : 0)
    const flagged = (billable && reported === null) || charge > hold * (1 + CAP_SLACK)
    this.#release(step, hold)
    const row = { step, model: typeof parsed?.model === 'string' ? parsed.model : null, status, inTok: u?.prompt_tokens ?? u?.input_tokens ?? null, outTok: u?.completion_tokens ?? u?.output_tokens ?? null, cost: charge, flagged, ms: Math.round(performance.now() - t0) }
    fs.appendFileSync(this.ledgerPath, `${JSON.stringify(row)}\n`)
    this.spent.set(step, this.spentOf(step) + charge)
    this.sent.set(step, (this.sent.get(step) ?? 0) + 1)
    if (new URL(url).pathname === PATHS.decide && charge > hold) this.decisionReserve[String(Object.keys(parsed?.questions ?? {}).length)] = charge
    this.sentThisRun++
    if (this.sentThisRun % 50 === 0) this.log(`spend: ${this.sentThisRun} requests this run, ${this.totalSpent().toFixed(4)} USD in the ledger`)
    if (ACCOUNT_STATUS.includes(status)) this.stopped = `http ${status}`
    if (failure) return { status: 0, raw: failure, cached: false, cost: charge }
    if (!ok) return { status, raw: scrub(raw, 300), cached: false, cost: charge }
    const safe = scrub(raw, Infinity)
    if (json) {
      fs.mkdirSync(path.join(this.dir, step), { recursive: true })
      fs.writeFileSync(cacheFile, safe)
    }
    return { status, raw: safe, cached: false, cost: charge }
  }

  /** A fetch for judge()'s `cfg.fetchImpl` seam: judge's own headers are ignored, so the key never travels through the caller. */
  fetchImpl(step) {
    return async (url, init) => {
      const r = await this.send(step, url, init.body)
      return new Response(r.raw, { status: r.status === 0 ? 599 : r.status, headers: { 'content-type': 'application/json' } })
    }
  }
}

/** One chat completion. Returns { text, cost, inTok, outTok, cached }; throws on a non-2xx reply (message scrubbed). */
export async function chatCall(budget, step, { model, messages, maxTokens, temperature = 0, seed, reasoningOff = true }) {
  const body = { model, messages, max_tokens: maxTokens, temperature, usage: { include: true } }
  if (reasoningOff) body.reasoning = { enabled: false }
  if (seed !== undefined) body.seed = seed
  const r = await budget.send(step, budget.urls.chat, body)
  if (r.status < 200 || r.status >= 300) throw new Error(`chat http ${r.status}: ${scrub(r.raw, 200)}`)
  const json = JSON.parse(r.raw)
  const text = json?.choices?.[0]?.message?.content
  if (typeof text !== 'string') throw new Error('chat reply has no message content')
  return { text, cost: r.cost, inTok: json.usage?.prompt_tokens ?? null, outTok: json.usage?.completion_tokens ?? null, cached: r.cached }
}

/** One embeddings request for a list of texts. Returns { vectors: number[][] in input order, cost, cached }. */
export async function embedCall(budget, step, { model, input }) {
  const r = await budget.send(step, budget.urls.embed, { model, input, encoding_format: 'float' })
  if (r.status < 200 || r.status >= 300) throw new Error(`embeddings http ${r.status}: ${scrub(r.raw, 200)}`)
  const data = JSON.parse(r.raw)?.data
  if (!Array.isArray(data) || data.length !== input.length) throw new Error('embeddings reply does not match the input count')
  const vectors = data.slice().sort((a, b) => a.index - b.index).map((d) => d.embedding)
  if (!vectors.every((v) => Array.isArray(v) && v.length > 0)) throw new Error('embeddings reply has an empty vector')
  return { vectors, cost: r.cost, cached: r.cached }
}
