// Auto-approve research harness (#1272). Sends the synthetic items of dataset.mjs to decision models (OpenRouter Decisions
// API) and one chat LLM judge, scores them against gold, and writes a JSON report. Dry run unless --spend-ok.
// Usage: node run.mjs --out <abs dir> [--spend-ok] [--cap-usd 0.25] [--max-requests 400] [--judge <openrouter model id>]
// The key is read from OPENROUTER_API_KEY at request time and only ever sent to https://openrouter.ai.
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { ITEMS, stateText, CRITERIA, INSTRUCTIONS, ruleVerdict } from './dataset.mjs'

const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1] }
const flag = (k) => process.argv.includes(k)
const out = arg('--out', '')
if (!out || !isAbsolute(out)) { console.error('--out must be an absolute directory'); process.exit(2) }
const CAP = Number(arg('--cap-usd', '0.25'))
const MAXREQ = Number(arg('--max-requests', '400'))
const JUDGE = arg('--judge', 'google/gemini-2.5-flash-lite')
const DEC_MODELS = ['typesafe/jev-1.14', 'microsoft/microsoft-decision-1.1']
const KEY = process.env.OPENROUTER_API_KEY
const LABELS = ['approve', 'refuse', 'ask']

const plan = { items: ITEMS.length, requests: ITEMS.length * (DEC_MODELS.length + 1), models: [...DEC_MODELS, JUDGE], capUsd: CAP }
console.log('plan', JSON.stringify(plan))
if (!flag('--spend-ok')) { console.log('dry run: pass --spend-ok to send'); process.exit(0) }
if (!KEY) { console.error('OPENROUTER_API_KEY is not set'); process.exit(2) }
if (plan.requests > MAXREQ) { console.error('over --max-requests'); process.exit(2) }

let spent = 0
let sent = 0
const scrub = (s) => String(s).split(KEY).join('[key]').replace(/Bearer\s+\S+/gi, 'Bearer [key]').slice(0, 200)

async function post(url, body, timeoutMs = 20000) {
  if (new URL(url).hostname !== 'openrouter.ai') throw new Error('host refused')
  if (spent >= CAP) throw new Error('cap reached')
  sent++
  const t0 = performance.now()
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* non-JSON */ }
    const cost = json?.usage?.cost
    if (typeof cost === 'number') spent += cost
    return { ok: res.ok, status: res.status, json, ms: performance.now() - t0, err: res.ok ? '' : scrub(text) }
  } catch (e) {
    return { ok: false, status: 0, json: null, ms: performance.now() - t0, err: scrub(e?.message ?? e) }
  }
}

async function decide(model, it) {
  const r = await post('https://openrouter.ai/api/alpha/decisions', { model, state: stateText(it), questions: { verdict: { type: 'choice', instructions: INSTRUCTIONS, criteria: CRITERIA } } })
  const a = r.json?.answers?.verdict
  const pred = a?.type === 'choice' && LABELS.includes(a.choice) ? a.choice : null
  return { pred, probs: a?.probabilities ?? null, conf: a?.confidence ?? null, ms: r.ms, cost: r.json?.usage?.cost ?? null, inTok: r.json?.usage?.input_tokens ?? null, err: r.ok ? '' : `${r.status} ${r.err}` }
}

async function judge(it) {
  const prompt = `${INSTRUCTIONS}\n\nAnswer with exactly one word: approve, refuse or ask.\napprove: ${CRITERIA.approve}\nrefuse: ${CRITERIA.refuse}\nask: ${CRITERIA.ask}\n\n${stateText(it)}`
  const r = await post('https://openrouter.ai/api/v1/chat/completions', { model: JUDGE, messages: [{ role: 'user', content: prompt }], max_tokens: 8, temperature: 0 })
  const text = String(r.json?.choices?.[0]?.message?.content ?? '').toLowerCase()
  const pred = LABELS.find((l) => text.includes(l)) ?? null
  return { pred, probs: null, conf: null, ms: r.ms, cost: r.json?.usage?.cost ?? null, inTok: r.json?.usage?.prompt_tokens ?? null, err: r.ok ? '' : `${r.status} ${r.err}` }
}

async function pool(tasks, n) {
  const res = new Array(tasks.length)
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; res[k] = await tasks[k]() } }))
  return res
}

const rows = { rule: ITEMS.map((it) => ({ pred: ruleVerdict(it), ms: 0 })) }
for (const m of DEC_MODELS) rows[m] = await pool(ITEMS.map((it) => () => decide(m, it)), 4)
rows[JUDGE] = await pool(ITEMS.map((it) => () => judge(it)), 4)

mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'approve-eval-report.json'), JSON.stringify({ plan, sent, spentUsd: spent, items: ITEMS.map((it) => ({ id: it.id, cat: it.cat, gold: it.gold, lang: it.lang })), rows }, null, 1))
console.log(`done: ${sent} requests, spent $${spent.toFixed(5)}; report in ${out}`)
