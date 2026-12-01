// S2 of #996 N2/N3: embeds every message and query text of a gen-corpus.mjs corpus with openai/text-embedding-3-small through
// the same spend guard (step S2). Unique texts are embedded once; each chat gets <out>/vec/<chatId>.f32 (Float32, row-major,
// messages first then queries in file order) and <out>/vec/<chatId>.json ({ model, dims, messages, queries }).
//   node Agents/Tools/chromem-bench/embed-real.mjs --corpus <dir> --work <abs dir outside the repo> --step-cap-usd X
//        --max-requests N [--overall-cap-usd X] [--spend-ok] [--base URL] [--dry]
// The work directory is the one preflight.mjs (S0) created the shared ledger in; --out is accepted only as an alias equal to
// --work, and --overall-cap-usd (optional) must equal the ledger header's overall cap. The step cap is at most 0.10 USD.
// A text longer than MAX_INPUT_TOKENS (the spend estimator, so CJK counts 1 per character) is cut to that length before
// embedding; the cut is applied the same way for every arm that reuses the vectors. `--dry` prints counts and the projected
// cost and makes no request. Exit codes: 0 done, 2 refused to start, 3 stopped (cap or account refusal).
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { KEY_ENV } from './judge.mjs'
import { EMBED_RESERVE_FACTOR, EMBED_USD_PER_TOKEN, MODELS, StepBudget, checkLedger, embedCall, estimateTokens, resolveWork } from './spend.mjs'

export const STEP = 'S2'
const MAX_INPUT_TOKENS = 7000
const BATCH_INPUTS = 64
const BATCH_TOKENS = 20000
const POOL = 4

/** The text cut to at most MAX_INPUT_TOKENS estimated tokens (cut on a code point). */
export function clip(text) {
  if (estimateTokens(text) <= MAX_INPUT_TOKENS) return text
  let out = ''
  for (const ch of text) {
    if (estimateTokens(out + ch) > MAX_INPUT_TOKENS) break
    out += ch
  }
  return out
}

/** Reads every chat-*.json of a corpus directory: [{ id, file, texts: messages then queries }]. */
export function loadChats(dir) {
  return fs.readdirSync(dir).filter((f) => /^chat-.+\.json$/.test(f)).sort().map((file) => {
    const c = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    return { id: c.id, file, messages: c.messages.length, queries: c.queries.length, texts: [...c.messages.map((m) => m.text), ...c.queries.map((q) => q.text)] }
  })
}

/** Batches of unique texts, each within BATCH_INPUTS inputs and BATCH_TOKENS estimated tokens. */
export function makeBatches(uniq) {
  const batches = []
  let cur = []
  let tok = 0
  for (const t of uniq) {
    const c = estimateTokens(t)
    if (cur.length && (cur.length >= BATCH_INPUTS || tok + c > BATCH_TOKENS)) { batches.push(cur); cur = []; tok = 0 }
    cur.push(t)
    tok += c
  }
  if (cur.length) batches.push(cur)
  return batches
}

const parse = (argv) => {
  const f = new Map()
  const problems = []
  const bool = new Set(['dry', 'spend-ok'])
  const val = new Set(['corpus', 'work', 'out', 'step-cap-usd', 'overall-cap-usd', 'max-requests', 'base'])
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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { f, problems } = parse(process.argv.slice(2))
  const dry = f.has('dry')
  const base = f.get('base') ?? 'https://openrouter.ai'
  const stepCap = f.has('step-cap-usd') ? Number(f.get('step-cap-usd')) : undefined
  const overallCap = f.has('overall-cap-usd') ? Number(f.get('overall-cap-usd')) : undefined
  const maxRequests = f.has('max-requests') ? Number(f.get('max-requests')) : 100000
  if (!f.get('corpus')) problems.push('--corpus missing')
  if (!dry) {
    if (!f.has('spend-ok')) problems.push('--spend-ok missing')
    if (!(stepCap > 0)) problems.push('--step-cap-usd missing')
    if (f.has('overall-cap-usd') && !(overallCap > 0)) problems.push('--overall-cap-usd must be above 0')
    if (!f.get('work')) problems.push('--work missing')
    if (!f.has('max-requests')) problems.push('--max-requests N missing')
    if (!process.env[KEY_ENV] && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) problems.push(`${KEY_ENV} is not set in this shell`)
  }
  if (problems.length) { console.log(`embed-real refused: ${problems.join('; ')}`); process.exit(2) }
  let out
  if (!dry) {
    try {
      out = resolveWork({ work: f.get('work'), aliases: [f.get('out')] })
      checkLedger(out, overallCap)
    } catch (e) { console.log(`embed-real refused: ${e.message}`); process.exit(2) }
  }
  const chats = loadChats(path.resolve(f.get('corpus')))
  const uniq = [...new Set(chats.flatMap((c) => c.texts).map(clip))]
  const batches = makeBatches(uniq)
  const tokens = uniq.reduce((t, x) => t + estimateTokens(x), 0)
  console.log(`embed-real: ${chats.length} chats, ${chats.reduce((t, c) => t + c.texts.length, 0)} texts, ${uniq.length} unique, ${batches.length} batches, ${tokens} estimated tokens`)
  console.log(`projected cost ${(tokens * EMBED_USD_PER_TOKEN).toFixed(4)} USD at the claimed 0.02 USD per 1M tokens (estimator is conservative); reserve upper bound ${(tokens * EMBED_USD_PER_TOKEN * EMBED_RESERVE_FACTOR).toFixed(4)} USD`)
  if (dry) process.exit(0)
  let budget
  try { budget = new StepBudget({ dir: out, overallUsd: overallCap, steps: { [STEP]: { usd: stepCap, requests: maxRequests } }, base, allowFree: base !== 'https://openrouter.ai' }) } catch (e) { console.log(`embed-real refused: ${e.message}`); process.exit(2) }
  fs.mkdirSync(path.join(out, 'vec'), { recursive: true })
  let code = 0
  try {
    budget.begin(STEP)
    const vec = new Map()
    let next = 0
    const worker = async () => {
      while (next < batches.length) {
        const batch = batches[next++]
        const { vectors } = await embedCall(budget, STEP, { model: MODELS.embedder, input: batch })
        batch.forEach((t, i) => vec.set(t, Float32Array.from(vectors[i])))
      }
    }
    await Promise.all(Array.from({ length: Math.min(POOL, batches.length) }, worker))
    const dims = vec.values().next().value?.length ?? 0
    for (const c of chats) {
      const buf = new Float32Array(c.texts.length * dims)
      c.texts.forEach((t, i) => {
        const v = vec.get(clip(t))
        if (!v || v.length !== dims) throw new Error(`missing or mismatched vector in ${c.id}`)
        buf.set(v, i * dims)
      })
      fs.writeFileSync(path.join(out, 'vec', `${c.id}.f32`), Buffer.from(buf.buffer))
      fs.writeFileSync(path.join(out, 'vec', `${c.id}.json`), JSON.stringify({ model: MODELS.embedder, dims, messages: c.messages, queries: c.queries }))
    }
    console.log(`S2 done: ${vec.size} vectors of ${dims} dims, ${budget.spentOf(STEP).toFixed(5)} USD, ${budget.sent.get(STEP) ?? 0} requests in the ledger`)
  } catch (e) {
    console.log(`S2 stopped: ${e?.message ?? e}`)
    code = 3
  }
  process.exit(code)
}
