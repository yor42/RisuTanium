// Judge spike client (#986): a 0-3 relevance judge over the top candidates of a ChroMemory ranking. Pure Node ESM, no src
// imports. Everything that can spend money or touch the key lives here so it can be reviewed in one place.
//
// Key rule: the API key is read only from process.env.OPENROUTER_API_KEY, at request time, into the Authorization header
// of that one request. It is never printed, logged, stored in a report, put in an error string or passed on. Every string
// that came from the provider (an error body, a header, a key name) is stored only through `scrub`.
// Spend rule: a request to any host other than loopback or *.invalid needs `spendOk` and a positive request cap, and the
// cap is enforced before every request by SpendGuard, not by the caller. `validateLeg` bounds a whole leg (caps, widths,
// steps, url) and runs in both the launcher and the harness, so a direct harness run cannot skip a ceiling.
import { performance } from 'node:perf_hooks'

export const KEY_ENV = 'OPENROUTER_API_KEY'
export const CANDIDATES = 30
export const CANDIDATE_CHARS = 500

// Hosts this harness never talks to (no probes of RisuAI/Realm services).
const FORBIDDEN_HOST = /(^|\.)risuai\.(xyz|net|com)$|(^|\.)realm\./i
// Hosts that cost nothing and leave the machine nowhere: the offline mock and the reserved .invalid TLD.
const FREE_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|(?:.+\.)?invalid)$/i

export function hostOf(url) {
  return new URL(url).hostname
}
export function isFreeHost(url) {
  return FREE_HOST.test(hostOf(url))
}
export function assertAllowedUrl(url) {
  const host = hostOf(url)
  if (FORBIDDEN_HOST.test(host)) throw new Error(`refusing to contact ${host}`)
  return url
}

export class SpendGuard {
  constructor({ spendOk = false, maxRequests = 0 } = {}) {
    this.spendOk = spendOk === true
    this.maxRequests = Number.isInteger(maxRequests) && maxRequests > 0 ? maxRequests : 0
    this.used = 0
  }
  /** Throws unless this request to `url` may be sent; counts it when it is a paid one. */
  take(url) {
    assertAllowedUrl(url)
    if (isFreeHost(url)) return
    if (new URL(url).protocol !== 'https:') throw new Error('paid request refused: https required')
    if (!/^openrouter\.ai$/i.test(hostOf(url))) throw new Error('paid request refused: host is not openrouter.ai')
    if (new URL(url).pathname !== PAID_PATH) throw new Error(`paid request refused: path is not ${PAID_PATH}`)
    if (!this.spendOk) throw new Error('paid request refused: --spend-ok not given')
    if (this.maxRequests <= 0) throw new Error('paid request refused: no --max-requests cap')
    if (this.used >= this.maxRequests) throw new Error('paid request refused: request cap reached')
    if (!process.env[KEY_ENV]) throw new Error(`paid request refused: ${KEY_ENV} is not set`)
    this.used++
  }
}

// The Decisions API (verified shape, as in Agents/Tools/emotion-eval/lib.mjs and the provider's Decisions guide): one
// POST with `state` (text) and `questions`, a map of keyed typed questions. Relevance is posed as one `score` question per
// candidate (keys p1..pN, a 4-level ordered scale), all sharing one state that holds the newest message and the numbered
// passages. The answer for a `score` question is a continuous 0..3 value interpolated from the bucket probabilities.
export const DECISION_URL = 'https://openrouter.ai/api/alpha/decisions'
export const DECISION_MODELS = ['microsoft/microsoft-decision-1.1', 'typesafe/jev-1.14']
const PAID_PATH = '/api/alpha/decisions'
const SCALE = [
  'Unrelated to what the newest message needs',
  'Same people or topic, but not what the newest message needs',
  'Closely related detail of the fact the newest message asks about',
  'Holds the fact the newest message asks about or needs',
]

export function questionKey(i) {
  return `p${i + 1}`
}

const lastChars = (s, n) => Array.from(String(s)).slice(-n).join('')

/**
 * The request body for one judge call: the newest message and the passages as state, one score question per passage.
 * `context` is an optional list of earlier turns { role: 'user' | 'assistant', text }, oldest first; empty gives exactly the
 * request without it.
 */
export function buildRequest(model, query, texts, context = []) {
  const q = lastChars(query, 1200)
  const passages = texts.map((t, i) => `[${i + 1}] ${Array.from(t).slice(0, CANDIDATE_CHARS).join('')}`).join('\n')
  const recent = context.length
    ? `Recent chat (oldest first):\n${context.map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${lastChars(m.text, 1200)}`).join('\n')}\n\n`
    : ''
  const questions = {}
  texts.forEach((_, i) => {
    questions[questionKey(i)] = { type: 'score', instructions: `How useful is passage [${i + 1}] for continuing the chat after the newest message?`, criteria: SCALE }
  })
  return { model, state: `${recent}Newest chat message:\n${q}\n\nEarlier chat passages:\n${passages}`, questions }
}

/** The n scores (floats 0..3) when every question answered as a finite in-range `score`, else null (the caller falls back).
 * A refusal, a missing answer or any other type fails the whole call closed rather than scoring that passage 0. */
export function parseAnswers(json, n) {
  const answers = json?.answers
  if (!answers || typeof answers !== 'object') return null
  const out = []
  for (let i = 0; i < n; i++) {
    const a = answers[questionKey(i)]
    if (!a || a.type !== 'score' || typeof a.score !== 'number' || !Number.isFinite(a.score) || a.score < 0 || a.score > 3) return null
    out.push(a.score)
  }
  return out
}

/** How the n questions were answered: valid (a finite in-range score), refusal, missing, other (any other type or value). */
export function answerShape(json, n) {
  const shape = { valid: 0, refusal: 0, missing: 0, other: 0 }
  const answers = json?.answers && typeof json.answers === 'object' ? json.answers : {}
  for (let i = 0; i < n; i++) {
    const a = answers[questionKey(i)]
    if (!a) shape.missing++
    else if (a.type === 'refusal') shape.refusal++
    else if (a.type === 'score' && typeof a.score === 'number' && Number.isFinite(a.score) && a.score >= 0 && a.score <= 3) shape.valid++
    else shape.other++
  }
  return shape
}

export const REDACTED = '[redacted]'

/**
 * Makes provider-controlled text safe to store. The order is the rule: replace on the FULL text first (the key, every
 * `sk-or-...` token, the key's head and tail), and only then cap, so a key straddling the cap is never cut into a
 * surviving fragment. The marker never contains `sk-or-`, so a scan for it finds nothing in a stored file.
 */
export function scrub(text, max = 200) {
  const key = process.env[KEY_ENV]
  let t = String(text ?? '')
  if (key) t = t.split(key).join(REDACTED)
  t = t.replace(/sk-or-[A-Za-z0-9_-]{6,}/g, REDACTED)
  if (key && key.length >= 24) for (const part of [key.slice(0, 12), key.slice(-16)]) t = t.split(part).join(REDACTED)
  return t.slice(0, max)
}

/** JSON key paths of an error body, depth 2, at most 20 names and 400 characters, each name scrubbed; [] when the body is not a JSON object. */
function errKeyPaths(raw) {
  let json = null
  try { json = JSON.parse(raw) } catch { return [] }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return []
  const out = []
  let total = 0
  const add = (name) => {
    if (out.length >= 20) return
    const s = scrub(name, 40)
    if (total + s.length > 400) return
    out.push(s)
    total += s.length
  }
  for (const k of Object.keys(json)) {
    add(k)
    const v = json[k]
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const sub of Object.keys(v)) add(`${k}.${sub}`)
  }
  return out
}

/**
 * One judge call. Never throws and never leaves a request open past `timeoutMs`: every failure (guard refusal, network,
 * timeout, HTTP error, unparseable or wrong-length reply) returns { scores: null, reason } and the caller keeps the
 * baseline order. `ms` is the wall time the caller waited, including a timeout wait. An HTTP reply also carries `status`;
 * a non-2xx one carries `retryAfter`, `errBody` and `errKeys`, a 2xx one `answers` (see answerShape), all scrubbed.
 * `cfg.fetchImpl` is a test seam (default: global fetch); `cfg.context` the optional earlier turns of buildRequest.
 */
export async function judge(cfg, guard, query, texts) {
  const url = cfg.url
  const t0 = performance.now()
  const done = (scores, reason, extra = {}) => ({ scores, reason, ms: performance.now() - t0, ...extra })
  try {
    guard.take(url)
  } catch (e) {
    return done(null, `guard: ${scrub(e?.message)}`)
  }
  try {
    const key = process.env[KEY_ENV]
    const headers = { 'content-type': 'application/json', ...(isFreeHost(url) || !key ? {} : { authorization: `Bearer ${key}` }), ...(cfg.extraHeaders ?? {}) }
    const body = buildRequest(cfg.model, query, texts, cfg.context ?? [])
    const send = cfg.fetchImpl ?? fetch
    const res = await send(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs), redirect: 'error' })
    const raw = await res.text()
    const status = res.status
    if (!res.ok) return done(null, `http ${status}: ${scrub(raw)}`, { status, retryAfter: scrub(res.headers?.get?.('retry-after') ?? '', 40), errBody: scrub(raw, 300), errKeys: errKeyPaths(raw) })
    let json = null
    try { json = JSON.parse(raw) } catch { return done(null, 'non-JSON response', { status }) }
    const scores = parseAnswers(json, texts.length)
    const u = json?.usage
    const cost = typeof u?.cost === 'number' && Number.isFinite(u.cost) ? u.cost : null
    return done(scores, scores ? 'ok' : 'unparseable', { status, answers: answerShape(json, texts.length), inTok: u?.input_tokens ?? null, outTok: u?.output_tokens ?? null, cost })
  } catch (e) {
    return done(null, `error: ${scrub(e?.name === 'TimeoutError' ? 'timeout' : e?.message)}`)
  }
}

/**
 * Applies scores to the first `scores.length` units of an order. `rerank` stable-sorts them by score, best first;
 * `filter` additionally keeps only those with score >= minScore for injection; `top` keeps only the first `topK` of the
 * sorted candidates. Units beyond the candidates keep their place after them in `order`. With scores === null (fallback)
 * every mode returns the baseline order untouched and the same array.
 */
export function applyScores(order, scores, mode, minScore = 2, topK = Infinity) {
  if (!scores) return { order, inject: order }
  const n = scores.length
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b)
  const cand = idx.map((i) => order[i])
  const full = cand.concat(order.slice(n))
  if (mode === 'rerank') return { order: full, inject: full }
  if (mode === 'top') return { order: full, inject: cand.slice(0, topK) }
  const kept = idx.filter((i) => scores[i] >= minScore).map((i) => order[i])
  return { order: full, inject: kept }
}

// Leg bounds. No single paid leg may exceed MAX_LEG_USD, and every loop stops at its request cap before sending.
export const MAX_LEG_USD = 1
export const PROBE_CAP = 16
export const BURST_CAP = 60
export const FULL_CAP = 1000
export const MAX_CONCURRENCY = 16
export const MAX_WIDTH = 90
export const DEFAULT_PROBE_WIDTHS = [30, 45, 60, 90]
export const DEFAULT_BURST_STEPS = '1x4,2x3,4x3,8x2,16x1'
export const CONTEXT_CONDITIONS = ['none', 'neutral', 'lead1']
const ACCOUNT_STATUS = [401, 402, 403, 429]
const UNREPORTED_CHARGE = 0.001

/** "1x4,2x3" -> [[1, 4], [2, 3]]; a malformed item becomes [NaN, NaN] so validateLeg refuses it. */
export function parseSteps(text) {
  return String(text).split(',').map((item) => {
    const parts = item.trim().split('x')
    return parts.length === 2 && parts[0] !== '' && parts[1] !== '' ? [Number(parts[0]), Number(parts[1])] : [NaN, NaN]
  })
}

/** Seconds to wait from a Retry-After header: a plain 0..30 integer only. A date, a negative, a larger number or text is null (no follow-up). */
export function parseRetryAfter(s) {
  if (typeof s !== 'string' || !/^\d{1,2}$/.test(s.trim())) return null
  const n = Number(s.trim())
  return n >= 0 && n <= 30 ? n : null
}

/** The USD to count for one call: the reported cost, else a flat charge for a 2xx that reported none, else 0. */
export function chargeOf(res) {
  if (typeof res?.cost === 'number' && Number.isFinite(res.cost)) return res.cost
  return typeof res?.status === 'number' && res.status >= 200 && res.status < 300 ? UNREPORTED_CHARGE : 0
}

/**
 * Accounts a wave of results (state.usd grows by every result's charge first) and says why the leg must stop, or ''.
 * An account or quota status (401, 402, 403, 429) repeats on every call, and a reached dollar cap ends the leg.
 */
export function stopReason(state, ...results) {
  for (const r of results) state.usd += chargeOf(r)
  const refused = results.find((r) => ACCOUNT_STATUS.includes(r?.status))
  if (refused) return `http ${refused.status}`
  if (state.usd >= state.maxUsd) return `--max-usd ${state.maxUsd} reached`
  return ''
}
export function legStop(state, ...results) {
  return stopReason(state, ...results) !== ''
}

const isCount = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi

/**
 * The reasons a leg must not start, [] when it may. Shared by the launcher and the harness. `cap` is the request cap and
 * `usd` the dollar cap (both required for a live leg); `width` one candidate width, `widths` the probe widths with `perWidth`
 * requests each, `steps` the burst steps [[concurrency, waves], ...], `topks` the keep-top-k values.
 */
export function validateLeg({ mode = 'full', live = false, cap, usd, width, widths, perWidth, steps, topks, context, url, mockMode } = {}) {
  const p = []
  if (!['full', 'probe', 'burst'].includes(mode)) p.push(`mode ${mode} is not full, probe or burst`)
  if (live) {
    if (!(Number.isInteger(cap) && cap > 0)) p.push('--max-requests N (positive integer) missing')
    if (!(Number.isFinite(usd) && usd > 0 && usd <= MAX_LEG_USD)) p.push(`--max-usd must be above 0 and at most ${MAX_LEG_USD}`)
    if (mockMode) p.push('--mock-mode is for dry runs only')
  }
  if (Number.isInteger(cap) && cap > 0) {
    const ceiling = mode === 'probe' ? PROBE_CAP : mode === 'burst' ? BURST_CAP : FULL_CAP
    if (cap > ceiling) p.push(`--max-requests ${cap} is above the ${mode} ceiling ${ceiling}`)
  }
  if (width !== undefined && !isCount(width, 1, MAX_WIDTH)) p.push(`--width must be an integer 1..${MAX_WIDTH}`)
  if (widths !== undefined) {
    if (!widths.length || !widths.every((w) => isCount(w, 1, MAX_WIDTH))) p.push(`--probe-widths must be integers 1..${MAX_WIDTH}`)
    if (perWidth !== undefined && !isCount(perWidth, 1, 100)) p.push('--probe-per-width must be an integer 1..100')
    if (Number.isInteger(cap) && widths.length && Number.isInteger(perWidth) && widths.length * perWidth > cap) p.push(`probe needs ${widths.length * perWidth} requests, above the cap ${cap}`)
  }
  if (steps !== undefined) {
    if (!steps.length || !steps.every((s) => Array.isArray(s) && isCount(s[0], 1, MAX_CONCURRENCY) && isCount(s[1], 1, BURST_CAP))) p.push(`--burst-steps must be CxW items with concurrency 1..${MAX_CONCURRENCY} and waves of at least 1`)
    else if (Number.isInteger(cap) && steps.reduce((t, s) => t + s[0] * s[1], 0) > cap) p.push(`burst steps need ${steps.reduce((t, s) => t + s[0] * s[1], 0)} requests, above the cap ${cap}`)
  }
  if (topks !== undefined && !topks.every((k) => isCount(k, 1, MAX_WIDTH))) p.push(`--topk must be integers 1..${MAX_WIDTH}`)
  if (context !== undefined && !CONTEXT_CONDITIONS.includes(context)) p.push(`--context must be one of ${CONTEXT_CONDITIONS.join(', ')}`)
  if (url !== undefined) {
    let u = null
    try { u = new URL(url) } catch { p.push('--url is not a URL') }
    if (u) {
      if (u.username || u.password) p.push('--url must not carry credentials')
      if (!isFreeHost(url) && u.protocol !== 'https:') p.push('a paid --url needs https')
    }
  }
  return p
}

/** A sender for burst and probe: every call, including a follow-up, goes through `judge` with this one shared guard. */
export function judgeSender(cfg, guard, query, texts) {
  return () => judge(cfg, guard, query, texts)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Sends the burst steps, each [concurrency, waves], as waves of concurrent requests. `sent` is counted before each send
 * and no wave starts at or past `cap`; a wave is cut to the cap. After a whole wave has completed, `stop(results)` decides.
 * When a wave stopped on a 429 and `followUp` is set and its Retry-After is a plain 0..30 seconds, it waits that long and
 * sends exactly one more through `send` (so the shared guard still counts and may refuse it).
 * Returns { rows: [{ step, conc, wave, idx, followUp, res }], sent }.
 */
export async function burst(steps, cap, send, stop, { followUp = false } = {}) {
  const rows = []
  let sent = 0
  outer: for (let step = 0; step < steps.length; step++) {
    const [conc, waves] = steps[step]
    for (let wave = 0; wave < waves; wave++) {
      if (sent >= cap) break outer
      const size = Math.min(conc, cap - sent)
      const pending = []
      for (let idx = 0; idx < size; idx++) {
        sent++
        pending.push(send({ step, conc, wave, idx, followUp: false }).then((res) => ({ step, conc, wave, idx, followUp: false, res })))
      }
      const finished = await Promise.all(pending)
      rows.push(...finished)
      if (stop(finished.map((r) => r.res))) {
        const limited = followUp ? finished.find((r) => r.res?.status === 429) : undefined
        const wait = limited ? parseRetryAfter(limited.res.retryAfter) : null
        if (wait !== null) {
          await sleep(wait * 1000)
          const info = { step, conc, wave, idx: size, followUp: true }
          rows.push({ ...info, res: await send(info) })
        }
        break outer
      }
    }
  }
  return { rows, sent }
}

/** One request per item, in order, stopping as soon as `stop([res])` says so. Returns [{ item, res }]. */
export async function probe(items, send, stop) {
  const rows = []
  for (const item of items) {
    const res = await send(item)
    rows.push({ item, res })
    if (stop([res])) break
  }
  return rows
}

/**
 * How many saved calls cannot be replayed at `width`: keys with no call, plus calls whose width (the stored `width`, else
 * the length of their scores) differs. A call with neither is a failed call and is not counted as a width mismatch.
 */
export function replayUnmatched(calls, keys, width) {
  const byKey = new Map(calls.map((c) => [`${c.chat}|${c.qid}|${c.engine}`, c]))
  let bad = keys.filter((k) => !byKey.has(k)).length
  for (const c of calls) {
    const w = c.width ?? c.scores?.length
    if (w !== undefined && w !== width) bad++
  }
  return bad
}
