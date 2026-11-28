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

async function post(url, headers, body, timeoutMs) {
  const t0 = performance.now()
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
    const text = await res.text()
    const ms = performance.now() - t0
    let json = null
    try { json = JSON.parse(text) } catch { /* non-JSON error body */ }
    return { ok: res.ok, status: res.status, json, ms, errText: res.ok ? '' : text.slice(0, 200) }
  } catch (e) {
    return { ok: false, status: 0, json: null, ms: performance.now() - t0, errText: String(e?.message ?? e).slice(0, 200) }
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

// ---------- decision-model leg (needs a maintainer-supplied key) ----------

/**
 * Microsoft Decision-1 and TypeSafe Jev via OpenRouter's dedicated decisions call. The request shape below is NOT
 * verified: it was written without a key and without reading the provider's page, so it must be checked against the
 * provider's documentation by whoever supplies the key before any number from this leg is trusted.
 */
export function decisionLegReady(cfg) {
  return Boolean(cfg.decisionUrl && cfg.decisionKeyEnv && process.env[cfg.decisionKeyEnv])
}

export async function decision(cfg, item, labels, n) {
  const r = await post(assertAllowedUrl(cfg.decisionUrl), authHeaders({ keyEnv: cfg.decisionKeyEnv }), { model: cfg.decisionModel, input: lastSentences(item.reply, n), choices: labels }, cfg.timeoutMs)
  const pred = r.json?.choice ?? r.json?.decision ?? null
  return { pred: labels.includes(pred) ? pred : null, raw: JSON.stringify(r.json ?? '').slice(0, 120), ms: r.ms, inTok: r.json?.usage?.prompt_tokens ?? null, outTok: r.json?.usage?.completion_tokens ?? null, error: r.ok ? '' : `${r.status} ${r.errText}` }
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
  }
}
