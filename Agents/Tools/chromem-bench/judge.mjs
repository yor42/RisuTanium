// Judge spike client (#986): a 0-3 relevance judge over the top candidates of a ChroMemory ranking. Pure Node ESM, no src
// imports. Everything that can spend money or touch the key lives here so it can be reviewed in one place.
//
// Key rule: the API key is read only from process.env.OPENROUTER_API_KEY, at request time, into the Authorization header
// of that one request. It is never printed, logged, stored in a report, put in an error string or passed on.
// Spend rule: a request to any host other than loopback or *.invalid needs `spendOk` and a positive request cap, and the
// cap is enforced before every request by SpendGuard, not by the caller.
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

/** The request body for one judge call: the newest message and the passages as state, one score question per passage. */
export function buildRequest(model, query, texts) {
  const q = Array.from(query).slice(-1200).join('')
  const passages = texts.map((t, i) => `[${i + 1}] ${Array.from(t).slice(0, CANDIDATE_CHARS).join('')}`).join('\n')
  const questions = {}
  texts.forEach((_, i) => {
    questions[questionKey(i)] = { type: 'score', instructions: `How useful is passage [${i + 1}] for continuing the chat after the newest message?`, criteria: SCALE }
  })
  return { model, state: `Newest chat message:\n${q}\n\nEarlier chat passages:\n${passages}`, questions }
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

function scrub(text) {
  const key = process.env[KEY_ENV]
  const t = String(text ?? '')
  return (key ? t.split(key).join('[key]') : t).slice(0, 200)
}

/**
 * One judge call. Never throws and never leaves a request open past `timeoutMs`: every failure (guard refusal, network,
 * timeout, HTTP error, unparseable or wrong-length reply) returns { scores: null, reason } and the caller keeps the
 * baseline order. `ms` is the wall time the caller waited, including a timeout wait.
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
    const body = buildRequest(cfg.model, query, texts)
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs), redirect: 'error' })
    const raw = await res.text()
    if (!res.ok) return done(null, `http ${res.status}: ${scrub(raw)}`)
    let json = null
    try { json = JSON.parse(raw) } catch { return done(null, 'non-JSON response') }
    const scores = parseAnswers(json, texts.length)
    const u = json?.usage
    const cost = typeof u?.cost === 'number' && Number.isFinite(u.cost) ? u.cost : null
    return done(scores, scores ? 'ok' : 'unparseable', { inTok: u?.input_tokens ?? null, outTok: u?.output_tokens ?? null, cost })
  } catch (e) {
    return done(null, `error: ${scrub(e?.name === 'TimeoutError' ? 'timeout' : e?.message)}`)
  }
}

/**
 * Applies scores to the first `scores.length` units of an order. `rerank` stable-sorts them by score, best first;
 * `filter` additionally keeps only those with score >= minScore for injection. Units beyond the candidates keep their
 * place after them. With scores === null (fallback) both return the baseline order untouched and the same array.
 */
export function applyScores(order, scores, mode, minScore = 2) {
  if (!scores) return { order, inject: order }
  const n = scores.length
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b)
  const cand = idx.map((i) => order[i])
  const full = cand.concat(order.slice(n))
  if (mode === 'rerank') return { order: full, inject: full }
  const kept = idx.filter((i) => scores[i] >= minScore).map((i) => order[i])
  return { order: full, inject: kept }
}
