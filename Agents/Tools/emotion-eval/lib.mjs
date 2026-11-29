// Shared pieces of the emotion-classifier harness: endpoint client, the three methods, the decision-model leg
// (key-gated) and the statistics. Plain Node ESM; nothing here imports from src/. The C2 prompt, its parse and the
// C1 scoring are copies of the code in src/ts/process/index.svelte.ts (the post-reply emotion branch); if that
// branch changes, re-read it before trusting new numbers.

import { performance } from 'node:perf_hooks'

// Hosts this harness never talks to (MC network rule: no probes of RisuAI/Realm services).
const FORBIDDEN_HOST = /(^|\.)risuai\.(xyz|net|com)$|(^|\.)realm\./i

export function assertAllowedUrl(url) {
  const host = new URL(url).hostname
  if (FORBIDDEN_HOST.test(host)) throw new Error(`refusing to contact ${host}`)
  return url
}

function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function hashSeed(s) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** The key is read from the named environment variable at request time only; it is never printed or stored. */
function authHeaders(cfg) {
  const key = cfg.keyEnv ? process.env[cfg.keyEnv] : ''
  return { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }
}

/** Removes the bearer secret (and the word Bearer) from text that may come from a provider's error body. */
function scrub(text, headers) {
  const secret = (headers.authorization ?? '').replace(/^Bearer /, '')
  let out = text
  if (secret) out = out.split(secret).join('[key]')
  return out.replace(/Bearer\s+\S+/gi, 'Bearer [key]')
}

async function post(url, headers, body, timeoutMs) {
  const t0 = performance.now()
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
    const text = await res.text()
    const ms = performance.now() - t0
    let json = null
    try { json = JSON.parse(text) } catch { /* non-JSON error body */ }
    return { ok: res.ok, status: res.status, json, ms, errText: res.ok ? '' : scrub(text, headers).slice(0, 200) }
  } catch (e) {
    return { ok: false, status: 0, json: null, ms: performance.now() - t0, errText: scrub(String(e?.message ?? e), headers).slice(0, 200) }
  }
}

export async function chat(cfg, body) {
  const r = await post(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, authHeaders(cfg), { model: cfg.model, ...body }, cfg.timeoutMs)
  const text = r.json?.choices?.[0]?.message?.content ?? ''
  const u = r.json?.usage
  return { ...r, text: typeof text === 'string' ? text : '', inTok: u?.prompt_tokens ?? null, outTok: u?.completion_tokens ?? null }
}

export async function embed(cfg, inputs) {
  const r = await post(`${cfg.embedUrl.replace(/\/$/, '')}/embeddings`, authHeaders({ keyEnv: cfg.embedKeyEnv ?? cfg.keyEnv }), { model: cfg.embedModel, input: inputs }, cfg.timeoutMs)
  const vectors = r.json?.data?.map((d) => d.embedding) ?? null
  return { ...r, vectors, inTok: r.json?.usage?.prompt_tokens ?? null }
}

// ---------- C2: current `submodel` classifier ----------

const DEFAULT_EMO_PROMPT = "From the list below, choose a word that best represents a character's outfit description, action, or emotion in their dialogue. Prioritize selecting words related to outfit first, then action, and lastly emotion. Print out the chosen word."

/** Copy of the app's output handling: exact match, then first label contained in the output, then 'neutral', else no change. */
export function c2Parse(raw, labels) {
  const emotion = raw.replace(/ |\n/g, '').trim().toLocaleLowerCase()
  for (const l of labels) if (l === emotion) return l
  for (const l of labels) if (emotion.includes(l)) return l
  return labels.includes('neutral') ? 'neutral' : null
}

export async function c2(cfg, item, labels) {
  const rnd = mulberry32(hashSeed(item.id))
  const shuffled = [...labels]
  for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]] }
  const messages = [
    { role: 'system', content: `${DEFAULT_EMO_PROMPT}\n\n list: ${shuffled.join(', ')} \noutput only one word.` },
    { role: 'user', content: '"Good morning, Master! Is there anything I can do for you today?"' },
    { role: 'assistant', content: 'happy' },
    { role: 'user', content: item.reply },
  ]
  // The app also sends a logit_bias built from the model's tokenizer; that needs per-model token ids and is not
  // reproduced here, so C2 numbers are for the prompt alone (see README, limitations).
  const r = await chat(cfg, { messages, max_tokens: 30, ...(cfg.temperature != null ? { temperature: cfg.temperature } : {}) })
  return { pred: r.ok ? c2Parse(r.text, labels) : null, raw: r.text, ms: r.ms, inTok: r.inTok, outTok: r.outTok, error: r.ok ? '' : `${r.status} ${r.errText}` }
}

// ---------- C1: current `embedding` classifier ----------

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1)
}

const labelVectorCache = new Map()

/** Label embeddings are computed once per label set; `labelInTok` is reported so the per-turn cost can be read both ways. */
export async function c1(cfg, item, labels, state) {
  const key = `${cfg.embedModel}|${labels.join(',')}`
  let lv = labelVectorCache.get(key)
  if (!lv) {
    const r = await embed(cfg, labels.map((l) => `${cfg.embedDocPrefix ?? ''}emotion:${l}`))
    if (!r.vectors) return { pred: null, raw: '', ms: r.ms, inTok: null, outTok: 0, error: `${r.status} ${r.errText}` }
    lv = { vectors: r.vectors, inTok: r.inTok }
    labelVectorCache.set(key, lv)
  }
  const r = await embed(cfg, [`${cfg.embedQueryPrefix ?? ''}${item.reply}`])
  if (!r.vectors) return { pred: null, raw: '', ms: r.ms, inTok: null, outTok: 0, error: `${r.status} ${r.errText}` }
  const scored = labels.map((l, i) => [l, cosine(r.vectors[0], lv.vectors[i])])
  // The app's recency penalty over the last five picks of the same character; only with --history.
  if (state?.history) {
    const hist = state.history.get(item.stream) ?? []
    // The app trims its history to 4 entries before scoring, then weights entry i by (5 - (len - (i + 1))) / 200.
    hist.slice(-4).forEach((emo, i, arr) => {
      const idx = scored.findIndex((s) => s[0] === emo)
      if (idx !== -1) scored[idx][1] -= (5 - (arr.length - (i + 1))) / 200
    })
  }
  scored.sort((a, b) => b[1] - a[1])
  const pred = scored[0][0]
  if (state?.history) { const h = state.history.get(item.stream) ?? []; h.push(pred); state.history.set(item.stream, h) }
  return { pred, raw: scored.slice(0, 3).map((s) => `${s[0]}:${s[1].toFixed(3)}`).join(' '), ms: r.ms, inTok: r.inTok, outTok: 0, labelInTok: lv.inTok, error: '' }
}

// ---------- cheap constrained call ----------

export function lastSentences(text, n) {
  // Segments keep their own trailing whitespace, so rejoining with '' leaves CJK text unspaced.
  const seg = [...new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)].map((s) => s.segment).filter((s) => s.trim())
  return seg.slice(-n).join('').trim()
}

export async function constrained(cfg, item, labels, n) {
  const tail = lastSentences(item.reply, n)
  const system = `Choose the label that matches the character's state at the END of the text. Labels: ${labels.join(', ')}.`
  const schema = { name: 'emotion', strict: true, schema: { type: 'object', properties: { emotion: { type: 'string', enum: labels } }, required: ['emotion'], additionalProperties: false } }
  const body = { messages: [{ role: 'system', content: system }, { role: 'user', content: tail }], max_tokens: cfg.constrainedMaxTokens ?? 24, ...(cfg.temperature != null ? { temperature: cfg.temperature } : {}) }
  if (cfg.constrainedMode === 'schema') body.response_format = { type: 'json_schema', json_schema: schema }
  const r = await chat(cfg, body)
  let pred = null
  if (r.ok) {
    try { pred = JSON.parse(r.text).emotion } catch { pred = c2Parse(r.text, labels.filter((l) => l !== 'neutral')) ?? null }
    if (!labels.includes(pred)) pred = null
  }
  return { pred, raw: r.text, ms: r.ms, inTok: r.inTok, outTok: r.outTok, error: r.ok ? '' : `${r.status} ${r.errText}`, unsupported: !r.ok && r.status === 400 }
}

// ---------- decision-model leg (OpenRouter Decisions API; needs a maintainer-supplied key) ----------

/**
 * POST https://openrouter.ai/api/alpha/decisions, shape verified 2026-11-29 from OpenRouter's Decisions guide
 * (openrouter.ai/docs/guides/features/decisions): { model, state, questions: { <key>: { type: 'choice', instructions,
 * criteria: { <option>: <definition> } } } } -> { answers: { <key>: { type: 'choice', choice, probabilities,
 * confidence } }, usage: { input_tokens, output_tokens, cost } }. A 'refusal' or missing answer counts as no pick.
 * The key is read from process.env.OPENROUTER_API_KEY only, at request time; it is never printed or stored.
 */
export const DECISION_URL = 'https://openrouter.ai/api/alpha/decisions'
export const DECISION_KEY_ENV = 'OPENROUTER_API_KEY'
export const DECISION_MODELS = ['microsoft/microsoft-decision-1.1', 'typesafe/jev-1.14']

/** The paid key is sent only to OpenRouter over https, or to a loopback server (the offline mock). */
export function assertDecisionUrl(url) {
  assertAllowedUrl(url)
  const u = new URL(url)
  const loopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]'
  if (!(u.protocol === 'https:' && u.hostname === 'openrouter.ai') && !(u.protocol === 'http:' && loopback)) throw new Error(`refusing to send the decision key to ${u.origin}`)
  return url
}

export async function decision(cfg, item, labels, n, model) {
  const criteria = Object.fromEntries(labels.map((l) => [l, `The character's state at the end of the text is: ${l}.`]))
  const body = { model, state: lastSentences(item.reply, n), questions: { emotion: { type: 'choice', instructions: "Choose the label that matches the character's state at the END of the text.", criteria } } }
  const r = await post(assertDecisionUrl(cfg.decisionUrl ?? DECISION_URL), authHeaders({ keyEnv: DECISION_KEY_ENV }), body, cfg.timeoutMs)
  const ans = r.json?.answers?.emotion
  const pred = ans?.type === 'choice' && labels.includes(ans.choice) ? ans.choice : null
  const u = r.json?.usage
  return { pred, raw: ans ? JSON.stringify(ans).slice(0, 120) : '', ms: r.ms, inTok: u?.input_tokens ?? null, outTok: u?.output_tokens ?? null, costUsd: typeof u?.cost === 'number' ? u.cost : null, error: r.ok ? '' : `${r.status} ${r.errText}` }
}

/** Worst-case plan printed before any paid call: request count and a price-based cost bound (input only; output is 0). */
export function decisionPlan({ items, models, lastN, labelSets, pricePerMTok = 0.042 }) {
  const requests = items * models.length * lastN.length
  const avgChars = 160 + 28 * Math.max(...labelSets.map((l) => l.length))
  const tokens = requests * Math.ceil(avgChars / 3) // chars/3: deliberately high for CJK
  return { requests, estTokens: tokens, estUsdUpperBound: +((tokens * pricePerMTok) / 1e6).toFixed(4) }
}

// ---------- statistics ----------

export function percentile(sorted, p) {
  if (!sorted.length) return null
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]
}

/** rows: [{ item, res }]. Prices are USD per 1M tokens. A missing token count falls back to chars/4 and is flagged. */
export function summarize(rows, price) {
  const n = rows.length
  const ok = rows.filter((r) => !r.res.error)
  const correct = rows.filter((r) => r.res.pred === r.item.gold).length
  const ms = ok.map((r) => r.res.ms).sort((a, b) => a - b)
  const est = ok.some((r) => r.res.inTok == null)
  const inTok = ok.map((r) => r.res.inTok ?? Math.ceil(r.item.reply.length / 4))
  const outTok = ok.map((r) => r.res.outTok ?? 0)
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
  const by = (key) => {
    const g = {}
    for (const r of rows) { const k = r.item[key]; (g[k] ??= { n: 0, c: 0 }).n++; if (r.res.pred === r.item.gold) g[k].c++ }
    return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, +(v.c / v.n).toFixed(3)]))
  }
  const mi = mean(inTok), mo = mean(outTok)
  return {
    n, errors: n - ok.length, noPick: ok.filter((r) => r.res.pred == null).length,
    accuracy: n ? +(correct / n).toFixed(3) : null, byKind: by('kind'), byLang: by('lang'),
    p50ms: ms.length ? Math.round(percentile(ms, 50)) : null, p95ms: ms.length ? Math.round(percentile(ms, 95)) : null,
    meanInTok: +mi.toFixed(1), meanOutTok: +mo.toFixed(1), tokensEstimated: est,
    usdPerTurn: price ? +((mi * price.in + mo * price.out) / 1e6).toFixed(8) : null,
    reportedUsdPerTurn: ok.some((r) => r.res.costUsd != null) ? +(mean(ok.map((r) => r.res.costUsd ?? 0))).toFixed(8) : null,
  }
}
