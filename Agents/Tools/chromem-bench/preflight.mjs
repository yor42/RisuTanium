// Step S0 of #996 N2/N3 (plan sections 4, 5 and 7): one tiny request per endpoint and model id before any other paid step.
// It creates the shared ledger (<work>/spend.jsonl, header line with the overall cap) that every later step refuses to start
// without, checks that each model id answers, reads the real `usage.cost` and compares the observed per-token price with the
// plan's figure (chat 0.25 / 0.95 USD per 1M tokens, embeddings 0.02 USD per 1M tokens).
//   node Agents/Tools/chromem-bench/preflight.mjs --work <abs dir outside the repo> --spend-ok [--overall-cap-usd 8.5]
//        [--base URL] [--dry]
// Calls (all through StepBudget, step S0: cap 0.10 USD, request cap 6): chat deepseek/deepseek-chat-v3.1 (max_tokens 5),
// embeddings openai/text-embedding-3-small (one short input), decisions typesafe/jev-1.14 (one `score` question).
// Refuses without --spend-ok (also against a loopback mock). `--dry` prints the calls and makes no request.
// Exit codes: 0 every check passed, 2 refused to start, 3 stopped (cap, account refusal or transport failure),
// 4 stop and ask the maintainer (an id was not found, a cost was not reported, or an observed per-token price is above
// 1.5x the plan figure).
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { KEY_ENV, buildRequest } from './judge.mjs'
import { EMBED_USD_PER_TOKEN, LIST_PRICES, MODELS, OVERALL_CEILING, StepBudget, resolveWork } from './spend.mjs'

export const STEP = 'S0'
export const STEP_USD = 0.1
export const REQUEST_CAP = 6
export const PRICE_LIMIT = 1.5

/** The three S0 requests: endpoint kind, model id and body. */
export function plannedCalls() {
  return [
    { kind: 'chat', model: MODELS.main, body: { model: MODELS.main, messages: [{ role: 'user', content: 'Reply with the single word ok.' }], max_tokens: 5, temperature: 0, usage: { include: true }, reasoning: { enabled: false } } },
    { kind: 'embed', model: MODELS.embedder, body: { model: MODELS.embedder, input: ['hello world'], encoding_format: 'float' } },
    { kind: 'decide', model: MODELS.judge, body: buildRequest(MODELS.judge, 'Where is the key?', ['The key is under the mat.']) },
  ]
}

/** The reply's cost and the plan price for the same tokens: { cost, expected, ratio } with null for anything the reply did not carry. */
export function observe(kind, json) {
  const u = json?.usage
  const cost = typeof u?.cost === 'number' && Number.isFinite(u.cost) && u.cost >= 0 ? u.cost : null
  let expected = null
  if (kind === 'chat' && Number.isFinite(u?.prompt_tokens) && Number.isFinite(u?.completion_tokens)) {
    const p = LIST_PRICES[MODELS.main]
    expected = u.prompt_tokens * p.in + u.completion_tokens * p.out
  } else if (kind === 'embed' && Number.isFinite(u?.prompt_tokens)) {
    expected = u.prompt_tokens * EMBED_USD_PER_TOKEN
  }
  const ratio = cost !== null && expected !== null && expected > 0 ? cost / expected : null
  return { cost, expected, ratio }
}

/** The verdict of one call: { ok, issues[] }. A decisions call has no plan price, so only its cost is required. */
export function assess(kind, status, json) {
  const o = observe(kind, json)
  const issues = []
  if (!(status >= 200 && status < 300)) issues.push(`id not found or refused (http ${status})`)
  else {
    if (o.cost === null) issues.push('usage.cost missing')
    if (kind !== 'decide') {
      if (o.cost !== null && o.ratio === null) issues.push('token counts missing, price not checkable')
      if (o.ratio !== null && o.ratio > PRICE_LIMIT) issues.push(`observed price is ${o.ratio.toFixed(2)}x the plan figure (limit ${PRICE_LIMIT}x)`)
    }
  }
  return { ...o, ok: issues.length === 0, issues }
}

const parse = (argv) => {
  const f = new Map()
  const problems = []
  const bool = new Set(['dry', 'spend-ok'])
  const val = new Set(['work', 'out', 'overall-cap-usd', 'base'])
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const n = a.slice(2)
    if (!a.startsWith('--')) problems.push(`unexpected argument ${a}`)
    else if (bool.has(n)) f.set(n, true)
    else if (val.has(n) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) f.set(n, argv[++i])
    else problems.push(`bad flag ${a}`)
  }
  return { f, problems }
}

async function main() {
  const { f, problems } = parse(process.argv.slice(2))
  const base = f.get('base') ?? 'https://openrouter.ai'
  const loopback = /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)
  const overall = f.has('overall-cap-usd') ? Number(f.get('overall-cap-usd')) : OVERALL_CEILING
  const calls = plannedCalls()
  if (f.has('dry')) {
    if (problems.length) { console.log(`preflight refused: ${problems.join('; ')}`); return 2 }
    console.log(`preflight dry: ${calls.length} calls, step ${STEP} cap ${STEP_USD} USD, request cap ${REQUEST_CAP}, overall cap ${overall} USD; no request is made`)
    for (const c of calls) console.log(`  ${c.kind.padEnd(6)} ${c.model}  ${JSON.stringify(c.body).slice(0, 110)}`)
    return 0
  }
  if (!f.has('spend-ok')) problems.push('--spend-ok missing')
  if (!(overall > 0 && overall <= OVERALL_CEILING)) problems.push(`--overall-cap-usd must be above 0 and at most ${OVERALL_CEILING}`)
  if (!process.env[KEY_ENV] && !loopback) problems.push(`${KEY_ENV} is not set in this shell`)
  let work
  try { work = resolveWork({ work: f.get('work'), aliases: [f.get('out')] }) } catch (e) { problems.push(e.message) }
  if (problems.length) { console.log(`preflight refused: ${problems.join('; ')}`); return 2 }
  let budget
  try {
    budget = new StepBudget({ dir: work, overallUsd: overall, steps: { [STEP]: { usd: STEP_USD, requests: REQUEST_CAP } }, base, allowFree: base !== 'https://openrouter.ai', timeoutMs: 30000, init: true })
    budget.begin(STEP)
  } catch (e) { console.log(`preflight refused: ${e.message}`); return 2 }
  const results = []
  let stopped = ''
  for (const c of calls) {
    try {
      const r = await budget.send(STEP, budget.urls[c.kind], c.body)
      let json = null
      try { json = JSON.parse(r.raw) } catch { /* not JSON */ }
      results.push({ kind: c.kind, model: c.model, status: r.status, ...assess(c.kind, r.status, json) })
      if (budget.stopped) { stopped = budget.stopped; break }
    } catch (e) {
      stopped = String(e?.message ?? e).slice(0, 100)
      break
    }
  }
  for (const r of results) {
    console.log(`${r.kind.padEnd(6)} ${r.model}  http ${r.status}  cost ${r.cost ?? 'missing'}  plan ${r.expected === null ? 'n/a' : r.expected.toExponential(2)}  ratio ${r.ratio === null ? 'n/a' : r.ratio.toFixed(2)}  ${r.ok ? 'ok' : `STOP AND ASK: ${r.issues.join('; ')}`}`)
  }
  fs.writeFileSync(path.join(work, 's0-report.json'), JSON.stringify({ stopped, results, spentUsd: budget.spentOf(STEP) }, null, 1))
  console.log(`S0 spend ${budget.spentOf(STEP).toFixed(7)} USD in ${budget.sent.get(STEP) ?? 0} requests; overall cap ${budget.overallUsd} USD written to the ledger header`)
  if (stopped) { console.log(`S0 stopped: ${stopped}`); return 3 }
  return results.some((r) => !r.ok) ? 4 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code }, (e) => { console.log(`preflight failed: ${String(e?.message ?? e).slice(0, 200)}`); process.exitCode = 3 })
}
