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
    if (!this.spendOk) throw new Error('paid request refused: --spend-ok not given')
    if (this.maxRequests <= 0) throw new Error('paid request refused: no --max-requests cap')
    if (this.used >= this.maxRequests) throw new Error('paid request refused: request cap reached')
    if (!process.env[KEY_ENV]) throw new Error(`paid request refused: ${KEY_ENV} is not set`)
    this.used++
  }
}

const SYSTEM = 'You rate how useful each earlier chat passage is for continuing a roleplay chat. For every numbered passage return an integer 0-3: 3 = holds the fact the newest message asks about or needs, 2 = closely related detail of that same fact, 1 = same people or topic but not what is needed, 0 = unrelated. Return only JSON.'

export function buildMessages(query, texts) {
  const q = Array.from(query).slice(-1200).join('')
  const body = texts.map((t, i) => `[${i + 1}] ${Array.from(t).slice(0, CANDIDATE_CHARS).join('')}`).join('\n')
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Newest message:\n${q}\n\nPassages:\n${body}\n\nReturn {"scores":[...]} with exactly ${texts.length} integers, one per passage in order.` },
  ]
}

export function responseFormat(n) {
  return {
    type: 'json_schema',
    json_schema: { name: 'relevance', strict: true, schema: { type: 'object', properties: { scores: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 3 }, minItems: n, maxItems: n } }, required: ['scores'], additionalProperties: false } },
  }
}

/** The scores array when the reply is exactly n integers 0-3, else null (the caller falls back). */
export function parseScores(text, n) {
  let s = String(text ?? '').trim()
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(s)
  if (fence) s = fence[1]
  let j
  try { j = JSON.parse(s) } catch { return null }
  const a = Array.isArray(j) ? j : j?.scores
  if (!Array.isArray(a) || a.length !== n) return null
  return a.every((x) => Number.isInteger(x) && x >= 0 && x <= 3) ? a : null
}

function scrub(text) {
  const key = process.env[KEY_ENV]
  const t = String(text ?? '').slice(0, 200)
  return key ? t.split(key).join('[key]') : t
}

/**
 * One judge call. Never throws and never leaves a request open past `timeoutMs`: every failure (guard refusal, network,
 * timeout, HTTP error, unparseable or wrong-length reply) returns { scores: null, reason } and the caller keeps the
 * baseline order. `ms` is the wall time the caller waited, including a timeout wait.
 */
export async function judge(cfg, guard, query, texts) {
  const url = `${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`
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
    const body = { model: cfg.model, messages: buildMessages(query, texts), temperature: 0, max_tokens: 6 * texts.length + 20, response_format: responseFormat(texts.length) }
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs), redirect: 'error' })
    const raw = await res.text()
    if (!res.ok) return done(null, `http ${res.status}: ${scrub(raw)}`)
    let json = null
    try { json = JSON.parse(raw) } catch { return done(null, 'non-JSON response') }
    const scores = parseScores(json?.choices?.[0]?.message?.content, texts.length)
    const u = json?.usage
    return done(scores, scores ? 'ok' : 'unparseable', { inTok: u?.prompt_tokens ?? null, outTok: u?.completion_tokens ?? null })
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
