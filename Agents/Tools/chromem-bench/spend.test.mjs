// Offline tests of spend.mjs against a loopback mock server: no key, no paid host, no network beyond 127.0.0.1.
// Run: node --test Agents/Tools/chromem-bench/spend.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, before, describe, it } from 'node:test'
import { KEY_ENV, SpendGuard, judge } from './judge.mjs'
import { CapError, StepBudget, StopError, assertOutDir, chatCall, chatReserve, checkUrl, embedCall, estimateTokens } from './spend.mjs'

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

const makeBudget = (dir, steps, extra = {}) => new StepBudget({ dir, overallUsd: extra.overallUsd ?? 10, steps, base, allowFree: true, log: quiet, ...extra })
const ledgerOf = (dir) => fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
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

  it('stores no key text, sk-or- token or Authorization header in the ledger or cache', async () => {
    const dir = scratch()
    const budget = makeBudget(dir, { S1: { usd: 5, requests: 50 } })
    await chatCall(budget, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'hi' }], maxTokens: 20 })
    await embedCall(budget, 'S1', { model: 'openai/text-embedding-3-small', input: ['a', 'b'] })
    handler = (req, body, res) => jsonReply(res, 400, { error: { message: `bad key ${req.headers.authorization}` } })
    await assert.rejects(() => chatCall(budget, 'S1', { model: 'deepseek/deepseek-chat-v3.1', messages: [{ role: 'user', content: 'other' }], maxTokens: 20 }), (e) => {
      assert.ok(!e.message.includes(FAKE_KEY) && !/sk-or-/.test(e.message))
      return true
    })
    assert.ok(seen.every((r) => r.auth === `Bearer ${FAKE_KEY}`))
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
