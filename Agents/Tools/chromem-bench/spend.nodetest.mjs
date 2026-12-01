// Offline tests of spend.mjs against a loopback mock server: no key, no paid host, no network beyond 127.0.0.1.
// Run: node --test Agents/Tools/chromem-bench/spend.nodetest.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, before, describe, it } from 'node:test'
import { KEY_ENV, SpendGuard, buildRequest, judge } from './judge.mjs'
import { CapError, MODELS, StepBudget, StopError, assertOutDir, chatCall, chatReserve, checkLedger, checkUrl, embedCall, estimateTokens, resolveWork } from './spend.mjs'

const FAKE_KEY = `sk-or-v1-${'a1b2c3d4'.repeat(8)}`
const COST = 0.01
const quiet = () => {}

let server
let base
let seen = []
let handler = null
let savedKey
const dirs = []

const scratch = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'spend-test-'))
  dirs.push(d)
  return d
}

const jsonReply = (res, status, obj, delay = 15) => setTimeout(() => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(obj))
}, delay)

// Default behaviour per path; `handler` overrides it for one test. Every reply echoes the Authorization header the request
// carried, so a leak into a stored file would show.
const defaultReply = (req, body, res, n) => {
  const echo = req.headers.authorization ?? ''
  if (req.url.endsWith('/decisions')) {
    const q = Object.keys(JSON.parse(body).questions)
    const answers = Object.fromEntries(q.map((k) => [k, { type: 'score', score: 2 }]))
    return jsonReply(res, 200, { answers, usage: { input_tokens: 100, output_tokens: 5, cost: COST }, echo })
  }
  if (req.url.endsWith('/embeddings')) {
    const inputs = JSON.parse(body).input
    return jsonReply(res, 200, { data: inputs.map((_, index) => ({ index, embedding: [0.1, 0.2] })), usage: { prompt_tokens: 3, cost: 1e-7 }, echo })
  }
  return jsonReply(res, 200, { choices: [{ message: { content: `ok ${n}` } }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: COST }, echo })
}

before(async () => {
  savedKey = process.env[KEY_ENV]
  process.env[KEY_ENV] = FAKE_KEY
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body })
      const n = seen.length
      if (handler) return handler(req, body, res, n)
      return defaultReply(req, body, res, n)
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  if (savedKey === undefined) delete process.env[KEY_ENV]
  else process.env[KEY_ENV] = savedKey
  await new Promise((r) => server.close(r))
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
})
afterEach(() => { seen = []; handler = null })

// `ceilings: false` lets these tests use their own step names and caps; `init` lets a fresh directory start its ledger (S0's job).
const makeBudget = (dir, steps, extra = {}) => new StepBudget({ dir, overallUsd: extra.overallUsd ?? 10, steps, base, allowFree: true, log: quiet, init: true, ceilings: false, ...extra })
// A budget on the real origin whose transport is `fetchFn`: the only way to see the headers a paid request carries.
const paidBudget = (dir, steps, fetchFn) => new StepBudget({ dir, overallUsd: 10, steps, fetchFn, log: quiet, init: true, ceilings: false })
const ledgerOf = (dir) => fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !r.header)
const okChat = (extra = {}) => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 1e-6 }, ...extra }), { status: 200 })
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
const texts30 = Array.from({ length: 30 }, (_, i) => `passage ${i}`)
const judgeCfg = (budget, step) => ({ url: budget.urls.decide, model: 'typesafe/jev-1.14', timeoutMs: 5000, fetchImpl: budget.fetchImpl(step) })

describe('spend guard', () => {
  it('stops at the cap with 8 concurrent requests and never reports more than the cap', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S3: { usd: 0.05, requests: 1000 } })
    budget.setDecisionReserve(30, COST)
    const guard = new SpendGuard({ spendOk: true, maxRequests: 1000 })
    const cfg = judgeCfg(budget, 'S3')
    const results = []
    for (let wave = 0; wave < 3; wave++) {
      const part = await Promise.all(Array.from({ length: 8 }, (_, i) => judge(cfg, guard, `query ${wave}-${i}`, texts30)))
      results.push(...part)
    }
    const ok = results.filter((r) => r.scores).length
    assert.equal(ok, 5)
    assert.equal(seen.length, 5)
    const total = ledgerOf(dir).reduce((t, r) => t + r.cost, 0)
    assert.ok(total <= 0.05 + 1e-9, `ledger total ${total}`)
    assert.ok(results.filter((r) => !r.scores).every((r) => /cap/.test(r.reason)))
  })

  it('a second instance refuses a step that is already at its cap', async () => {
    const dir = scratch()
    const first = makeBudget(dir, { S3: { usd: 0.02, requests: 100 } })
    first.setDecisionReserve(30, COST)
    const cfg = judgeCfg(first, 'S3')
    const guard = new SpendGuard({ spendOk: true, maxRequests: 100 })
    await judge(cfg, guard, 'q1', texts30)
    await judge(cfg, guard, 'q2', texts30)
    const before = seen.length
    const second = makeBudget(dir, { S3: { usd: 0.02, requests: 100 } })
    assert.throws(() => second.begin('S3'), CapError)
    await assert.rejects(() => chatCall(second, 'S3', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'x' }], maxTokens: 5 }), CapError)
    assert.equal(seen.length, before)
  })

  it('refuses the overall cap across steps', async () => {
    const dir = scratch()
    const b = makeBudget(dir, { A: { usd: 1, requests: 10 }, B: { usd: 1, requests: 10 } }, { overallUsd: 0.01 })
    b.setDecisionReserve(30, COST)
    const cfg = judgeCfg(b, 'A')
    await judge(cfg, new SpendGuard({ spendOk: true, maxRequests: 9 }), 'q', texts30)
    assert.throws(() => makeBudget(dir, { A: { usd: 1, requests: 10 } }, { overallUsd: 0.01 }).begin('A'), CapError)
  })

  it('sends the key to a paid host only and never to a loopback host', async () => {
    const dir = scratch()
    const loop = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    await chatCall(loop, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'loop' }], maxTokens: 20 })
    assert.equal(seen.length, 1)
    assert.equal(seen[0].auth, undefined, 'the key reached a loopback host')
    const sent = []
    const paid = paidBudget(scratch(), { S1: { usd: 5, requests: 50 } }, async (url, init) => { sent.push({ url, auth: init.headers.authorization, redirect: init.redirect }); return okChat() })
    await chatCall(paid, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'paid' }], maxTokens: 20 })
    assert.equal(sent.length, 1)
    assert.equal(sent[0].url, 'https://openrouter.ai/api/v1/chat/completions')
    assert.equal(sent[0].auth, `Bearer ${FAKE_KEY}`)
    assert.equal(sent[0].redirect, 'error')
  })

  it('stores no key text, sk-or- token or Authorization header in the ledger or cache', async () => {
    const dir = scratch()
    const sent = []
    // The injected transport echoes the Authorization header it received into every reply, so a leak into a stored file would show.
    const echo = async (url, init) => {
      const auth = init.headers.authorization
      sent.push(auth)
      if (/other/.test(init.body)) return new Response(JSON.stringify({ error: { message: `bad key ${auth}` } }), { status: 400 })
      if (url.endsWith('/embeddings')) return new Response(JSON.stringify({ data: [{ index: 0, embedding: [0.1] }, { index: 1, embedding: [0.2] }], usage: { prompt_tokens: 2, cost: 1e-7 }, echo: auth }), { status: 200 })
      return okChat({ echo: auth })
    }
    const budget = paidBudget(dir, { S1: { usd: 5, requests: 50 } }, echo)
    await chatCall(budget, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'hi' }], maxTokens: 20 })
    await embedCall(budget, 'S1', { model: 'openai/text-embedding-3-small', input: ['a', 'b'] })
    await assert.rejects(() => chatCall(budget, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'other' }], maxTokens: 20 }), (e) => {
      assert.ok(!e.message.includes(FAKE_KEY) && !/sk-or-/.test(e.message))
      return true
    })
    assert.ok(sent.length === 3 && sent.every((a) => a === `Bearer ${FAKE_KEY}`))
    const files = walk(dir)
    assert.ok(files.length >= 3)
    for (const f of files) {
      const t = fs.readFileSync(f, 'utf8')
      assert.ok(!t.includes(FAKE_KEY), f)
      assert.ok(!/sk-or-/.test(t), f)
      assert.ok(!/authorization/i.test(t), f)
    }
    for (const row of ledgerOf(dir)) assert.deepEqual(Object.keys(row), ['step', 'model', 'status', 'inTok', 'outTok', 'cost', 'flagged', 'ms'])
  })

  it('refuses the overall cap in the middle of a run, across steps, with 8 concurrent requests', async () => {
    const dir = scratch()
    // Each step could pay two holds (0.02) and both together four (0.04); the overall cap of 0.035 allows three.
    const budget = makeBudget(dir, { A: { usd: 0.02, requests: 100 }, B: { usd: 0.02, requests: 100 } }, { overallUsd: 0.035 })
    budget.setDecisionReserve(30, COST)
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => budget.send(i % 2 ? 'A' : 'B', budget.urls.decide, buildRequest(MODELS.judge, `query ${i}`, texts30))))
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3)
    assert.equal(seen.length, 3)
    const refused = results.filter((r) => r.status === 'rejected')
    assert.equal(refused.length, 5)
    assert.ok(refused.every((r) => r.reason instanceof CapError))
    assert.ok(refused.some((r) => /overall cap/.test(r.reason.message)))
    assert.ok(ledgerOf(dir).reduce((t, r) => t + r.cost, 0) <= 0.035 + 1e-9)
  })

  it('refuses the request cap with 8 concurrent requests and a cap of 3', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 3 } })
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => chatCall(budget, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: `c${i}` }], maxTokens: 20 })))
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3)
    assert.equal(seen.length, 3)
    assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason instanceof CapError && /request cap/.test(r.reason.message)))
    assert.equal(ledgerOf(dir).length, 3)
  })

  it('never follows a redirect: the target is not requested and the failed call is charged', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    handler = (req, body, res) => { res.writeHead(302, { location: `${base}/api/v1/chat/completions` }); res.end() }
    await assert.rejects(() => chatCall(budget, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'redirect me' }], maxTokens: 20 }), /chat http 0|chat http 302/)
    assert.equal(seen.length, 1)
    assert.equal(ledgerOf(dir).length, 1)
  })

  it('refuses a step cap or an overall cap above the plan ceilings', () => {
    const dir = scratch()
    const mk = (steps, overallUsd = 8.5) => new StepBudget({ dir, overallUsd, steps, base, allowFree: true, log: quiet, init: true })
    for (const [step, over] of [['S0', 0.11], ['SC', 0.11], ['S1', 1.01], ['S2', 0.11], ['S3', 2.51], ['S4', 4.51], ['S4g', 0.81]]) {
      assert.throws(() => mk({ [step]: { usd: over, requests: 5 } }), /above the plan/, step)
    }
    assert.throws(() => mk({ S3: { usd: 1, requests: 5 } }, 8.51), /overall cap/)
    assert.throws(() => mk({ NOTPLAN: { usd: 0.01, requests: 5 } }), /not a plan step/)
    assert.doesNotThrow(() => mk({ S0: { usd: 0.1, requests: 5 }, SC: { usd: 0.1, requests: 5 }, S1: { usd: 1, requests: 5 }, S2: { usd: 0.1, requests: 5 }, S3: { usd: 2.5, requests: 5 }, S4: { usd: 4.5, requests: 5 }, S4g: { usd: 0.8, requests: 5 } }))
  })

  it('shares one ledger: the header is written once, a missing ledger or another overall cap is refused', () => {
    const dir = scratch()
    const steps = { S1: { usd: 1, requests: 5 } }
    const open = (extra) => new StepBudget({ dir, steps, base, allowFree: true, log: quiet, ...extra })
    assert.throws(() => open({ overallUsd: 8.5 }), /no ledger/)
    assert.equal(fs.existsSync(path.join(dir, 'spend.jsonl')), false, 'a refused step must not create a ledger')
    const s0 = open({ overallUsd: 8.5, init: true })
    assert.equal(s0.overallUsd, 8.5)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8').split('\n')[0]), { header: true, overall_cap_usd: 8.5 })
    assert.equal(open({}).overallUsd, 8.5, 'a later step reads the cap from the header')
    assert.equal(open({ overallUsd: 8.5 }).overallUsd, 8.5)
    assert.throws(() => open({ overallUsd: 5 }), /differs from the ledger header/)
    assert.throws(() => open({ overallUsd: 7, init: true }), /differs from the ledger header/)
    fs.writeFileSync(path.join(dir, 'spend.jsonl'), '{"step":"S1","cost":0.1}\n')
    assert.throws(() => open({ overallUsd: 8.5 }), /no header/)
    assert.throws(() => checkLedger(scratch(), 8.5), /no ledger/)
  })

  it('names one work directory: an alias, a vector directory or a second directory that differs is refused', () => {
    const work = scratch()
    const other = scratch()
    assert.equal(resolveWork({ work, aliases: [work, undefined, ''], vec: path.join(work, 'vec') }), path.resolve(work))
    assert.throws(() => resolveWork({ work, aliases: [other] }), /must equal the work directory/)
    assert.throws(() => resolveWork({ work, vec: path.join(other, 'vec') }), /inside the work directory/)
    assert.throws(() => resolveWork({}), /--work/)
    assert.throws(() => resolveWork({ work: 'relative/dir' }))
  })

  it('a replay answers from the cache and refuses a miss before any request or ledger row', async () => {
    const dir = scratch()
    const live = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    await chatCall(live, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'cached' }], maxTokens: 20 })
    const rows = ledgerOf(dir).length
    const before = seen.length
    const replay = makeBudget(dir, { S1: { usd: 5, requests: 50 } }, { replay: true })
    assert.equal((await chatCall(replay, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'cached' }], maxTokens: 20 })).cached, true)
    await assert.rejects(() => chatCall(replay, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'never asked' }], maxTokens: 20 }), /replay/)
    assert.equal(seen.length, before)
    assert.equal(ledgerOf(dir).length, rows)
    assert.equal(replay.sentThisRun, 0)
  })

  it('refuses risuai, realm, plain http, other hosts, other paths and loopback without allowFree', () => {
    for (const u of ['https://risuai.xyz/api/v1/chat/completions', 'https://realm.risuai.net/api/v1/chat/completions', 'https://sv.risuai.xyz/api/alpha/decisions', 'https://api.realm.example/api/v1/embeddings', 'http://openrouter.ai/api/v1/chat/completions', 'https://evil.example/api/v1/chat/completions', 'https://openrouter.ai/api/v1/models', 'https://openrouter.ai/api/v1/chat/completions?x=1', 'https://user:pw@openrouter.ai/api/v1/chat/completions', 'https://openrouter.ai:8443/api/v1/chat/completions']) {
      assert.throws(() => checkUrl(u, true), undefined, u)
    }
    assert.throws(() => checkUrl('http://127.0.0.1:9/api/v1/chat/completions', false))
    assert.doesNotThrow(() => checkUrl('https://openrouter.ai/api/alpha/decisions'))
    assert.doesNotThrow(() => checkUrl('http://127.0.0.1:9/api/v1/chat/completions', true))
  })

  it('a refused host or path never reaches the mock', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    await assert.rejects(() => budget.send('S1', 'https://risuai.xyz/api/v1/chat/completions', { model: 'x' }))
    await assert.rejects(() => budget.send('S1', `${base}/api/v1/models`, { model: 'x' }))
    assert.equal(seen.length, 0)
  })

  it('a cache hit makes no request and no ledger row', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    const args = { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'same' }], maxTokens: 20 }
    const a = await chatCall(budget, 'S1', args)
    const b = await chatCall(makeBudget(dir, { S1: { usd: 5, requests: 50 } }), 'S1', args)
    assert.equal(a.cached, false)
    assert.equal(b.cached, true)
    assert.equal(a.text, b.text)
    assert.equal(seen.length, 1)
    assert.equal(ledgerOf(dir).length, 1)
  })

  it('the first 429 stops the run', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    const mk = (c) => ({ model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: c }], maxTokens: 20 })
    await chatCall(budget, 'S1', mk('one'))
    handler = (req, body, res) => jsonReply(res, 429, { error: { message: 'slow down' } })
    await assert.rejects(() => chatCall(budget, 'S1', mk('two')), /429/)
    const count = seen.length
    handler = null
    await assert.rejects(() => chatCall(budget, 'S1', mk('three')), StopError)
    assert.equal(seen.length, count)
    assert.equal((await chatCall(budget, 'S1', mk('one'))).cached, true)
  })

  it('keeps the reserve as the charge and flags the row when no cost is reported', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    handler = (req, body, res) => jsonReply(res, 200, { choices: [{ message: { content: 'x' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
    const body = { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'abc' }], max_tokens: 100, usage: { include: true } }
    await budget.send('S1', budget.urls.chat, body)
    const [row] = ledgerOf(dir)
    assert.equal(row.flagged, true)
    assert.ok(Math.abs(row.cost - chatReserve(body, budget.prices)) < 1e-12)
  })

  it('enforces the request cap', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 2 } })
    const mk = (c) => ({ model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: c }], maxTokens: 20 })
    await Promise.all([chatCall(budget, 'S1', mk('a')), chatCall(budget, 'S1', mk('b'))])
    await assert.rejects(() => chatCall(budget, 'S1', mk('c')), CapError)
    assert.equal(seen.length, 2)
  })

  it('refuses an output directory inside the repository or a relative one', () => {
    assert.throws(() => assertOutDir(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'out')))
    assert.throws(() => assertOutDir('relative/dir'))
    assert.doesNotThrow(() => assertOutDir(scratch()))
  })

  it('estimates CJK at 1 token per character and other text at 1/3', () => {
    assert.equal(estimateTokens('가나다'), 3)
    assert.equal(estimateTokens('ひらがな'), 4)
    assert.equal(estimateTokens('漢字'), 2)
    assert.equal(estimateTokens('abcdef'), 2)
    assert.equal(estimateTokens(''), 0)
  })
})
