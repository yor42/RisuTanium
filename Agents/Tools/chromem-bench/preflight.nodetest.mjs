// Offline tests of preflight.mjs (step S0) and of the shared ledger the other scripts require, against a loopback mock: no key,
// no paid host, no network beyond 127.0.0.1. The key variable holds a fake value; the key never goes to a loopback host.
// Run: node --test Agents/Tools/chromem-bench/preflight.nodetest.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const FAKE_KEY = `sk-or-v1-${'0a1b2c3d'.repeat(8)}`
const CHAT_PRICE = (p, c) => p * 0.25e-6 + c * 0.95e-6

let server
let base
let seen = []
// Per test: a multiplier on the plan price, whether to leave out the cost, the endpoint that answers 404, or a status for every call.
let mode = {}
const dirs = []
const scratch = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-test-')); dirs.push(d); return d }

const reply = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)) }
before(async () => {
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body })
      if (mode.status) return reply(res, mode.status, { error: { message: 'refused' } })
      const k = mode.price ?? 1
      const cost = (v) => (mode.noCost ? {} : { cost: v * k })
      if (req.url.endsWith('/decisions')) {
        if (mode.missing === 'decide') return reply(res, 404, { error: { message: 'no such model' } })
        return reply(res, 200, { answers: { p1: { type: 'score', score: 2 } }, usage: { input_tokens: 100, output_tokens: 3, ...(mode.noCost ? {} : { cost: 1e-5 }) } })
      }
      if (req.url.endsWith('/embeddings')) {
        if (mode.missing === 'embed') return reply(res, 404, { error: { message: 'no such model' } })
        return reply(res, 200, { data: [{ index: 0, embedding: [0.1, 0.2] }], usage: { prompt_tokens: 3, ...cost(3 * 0.02e-6) } })
      }
      if (mode.missing === 'chat') return reply(res, 404, { error: { message: 'no such model' } })
      return reply(res, 200, { choices: [{ message: { content: 'ok' } }], usage: { prompt_tokens: 12, completion_tokens: 2, ...cost(CHAT_PRICE(12, 2)) } })
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  await new Promise((r) => server.close(r))
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
})
afterEach(() => { seen = []; mode = {} })

// Asynchronous on purpose: the mock server lives in this process, so a blocking spawn would starve it.
const node = (script, args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join('Agents/Tools/chromem-bench', script), ...args], { cwd: REPO, env: { ...process.env, OPENROUTER_API_KEY: FAKE_KEY }, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  c.stdout.on('data', (d) => { stdout += d })
  c.stderr.on('data', (d) => { stderr += d })
  const timer = setTimeout(() => c.kill(), 60000)
  c.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr, out: stdout + stderr }) })
})
const preflight = (work, extra = []) => node('preflight.mjs', ['--work', work, '--spend-ok', '--base', base, ...extra])
const ledger = (dir) => fs.readFileSync(path.join(dir, 'spend.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))

describe('S0 preflight', () => {
  it('passes against a mock that prices at the plan figure, writes the ledger header and three ledger rows', async () => {
    const work = scratch()
    const r = await preflight(work)
    assert.equal(r.status, 0, r.out)
    assert.equal(seen.length, 3)
    assert.deepEqual(seen.map((s) => s.url.split('/').pop()).sort(), ['completions', 'decisions', 'embeddings'])
    assert.ok(seen.every((s) => s.auth === undefined), 'the key reached a loopback host')
    const rows = ledger(work)
    assert.deepEqual(rows[0], { header: true, overall_cap_usd: 8.5 })
    assert.equal(rows.length, 4)
    assert.ok(rows.slice(1).every((x) => x.step === 'S0' && x.flagged === false))
    assert.match(r.stdout, /ratio 1\.00/)
    const chatBody = JSON.parse(seen.find((s) => s.url.endsWith('completions')).body)
    assert.equal(chatBody.max_tokens, 5)
    assert.equal(chatBody.model, 'deepseek/deepseek-chat-v3.1')
    assert.deepEqual(JSON.parse(seen.find((s) => s.url.endsWith('embeddings')).body).input, ['hello world'])
    assert.equal(Object.keys(JSON.parse(seen.find((s) => s.url.endsWith('decisions')).body).questions).length, 1)
    for (const f of fs.readdirSync(work, { recursive: true })) {
      const p = path.join(work, f)
      if (fs.statSync(p).isFile()) assert.ok(!/sk-or-|authorization|bearer/i.test(fs.readFileSync(p, 'utf8')), `${f} holds key material`)
    }
  })

  it('stops and asks (exit 4) when the observed price is above 1.5x the plan figure', async () => {
    mode = { price: 2 }
    const r = await preflight(scratch())
    assert.equal(r.status, 4, r.out)
    assert.match(r.stdout, /2\.00x the plan figure/)
  })

  it('accepts a price at 1.4x the plan figure', async () => {
    mode = { price: 1.4 }
    assert.equal((await preflight(scratch())).status, 0)
  })

  it('stops and asks (exit 4) when usage.cost is missing, and keeps the hold as the charge', async () => {
    mode = { noCost: true }
    const work = scratch()
    const r = await preflight(work)
    assert.equal(r.status, 4, r.out)
    assert.match(r.stdout, /usage\.cost missing/)
    assert.ok(ledger(work).filter((x) => x.step === 'S0').every((x) => x.flagged === true))
  })

  it('stops and asks (exit 4) when a model id is not found, and still tests the other ids', async () => {
    for (const missing of ['chat', 'embed', 'decide']) {
      mode = { missing }
      seen = []
      const r = await preflight(scratch())
      assert.equal(r.status, 4, `${missing}: ${r.out}`)
      assert.match(r.stdout, /id not found or refused \(http 404\)/)
      assert.equal(seen.length, 3, `${missing}: the other ids were not tested`)
    }
  })

  it('stops (exit 3) at the first account refusal and sends nothing more', async () => {
    mode = { status: 429 }
    const r = await preflight(scratch())
    assert.equal(r.status, 3, r.out)
    assert.equal(seen.length, 1)
  })

  it('refuses without --spend-ok, even against a loopback mock, and makes no request', async () => {
    const work = scratch()
    const r = await node('preflight.mjs', ['--work', work, '--base', base])
    assert.equal(r.status, 2, r.out)
    assert.match(r.stdout, /--spend-ok missing/)
    assert.equal(seen.length, 0)
    assert.equal(fs.existsSync(path.join(work, 'spend.jsonl')), false)
  })

  it('refuses an overall cap above the plan and a work directory inside the repository', async () => {
    assert.equal((await preflight(scratch(), ['--overall-cap-usd', '9'])).status, 2)
    const inside = await node('preflight.mjs', ['--work', path.join(REPO, 'preflight-scratch'), '--spend-ok', '--base', base])
    assert.equal(inside.status, 2, inside.out)
    assert.equal(fs.existsSync(path.join(REPO, 'preflight-scratch')), false)
    assert.equal(seen.length, 0)
  })

  it('--dry prints the calls and makes no request and no ledger', async () => {
    const work = scratch()
    const r = await node('preflight.mjs', ['--work', work, '--dry', '--base', base])
    assert.equal(r.status, 0, r.out)
    for (const m of ['deepseek/deepseek-chat-v3.1', 'openai/text-embedding-3-small', 'typesafe/jev-1.14']) assert.match(r.stdout, new RegExp(m))
    assert.equal(seen.length, 0)
    assert.equal(fs.existsSync(path.join(work, 'spend.jsonl')), false)
  })
})

describe('one shared ledger', () => {
  const corpus = scratch()
  const corpusArgs = (extra) => ['--corpus', corpus, '--step-cap-usd', '0.1', '--max-requests', '5', '--spend-ok', '--base', base, ...extra]
  it('a second script with another directory, an unequal --out, another overall cap or a cap above the plan refuses and sends nothing', async () => {
    const work = scratch()
    assert.equal((await preflight(work)).status, 0)
    seen = []
    const elsewhere = scratch()
    const other = await node('embed-real.mjs', corpusArgs(['--work', elsewhere]))
    assert.equal(other.status, 2, other.out)
    assert.match(other.stdout, /no ledger/)
    assert.equal(fs.existsSync(path.join(elsewhere, 'spend.jsonl')), false)
    const alias = await node('embed-real.mjs', corpusArgs(['--work', work, '--out', elsewhere]))
    assert.equal(alias.status, 2, alias.out)
    assert.match(alias.stdout, /must equal the work directory/)
    const overall = await node('embed-real.mjs', corpusArgs(['--work', work, '--overall-cap-usd', '5']))
    assert.equal(overall.status, 2, overall.out)
    assert.match(overall.stdout, /differs from the ledger header/)
    const high = await node('embed-real.mjs', ['--corpus', corpus, '--work', work, '--step-cap-usd', '0.11', '--max-requests', '5', '--spend-ok', '--base', base])
    assert.equal(high.status, 2, high.out)
    assert.match(high.stdout, /above the plan/)
    const noWork = await node('calibrate.mjs', ['--corpus', corpus, '--spend-ok', '--base', base])
    assert.equal(noWork.status, 2, noWork.out)
    assert.match(noWork.stdout, /--work missing/)
    const gen = await node('gen-corpus.mjs', ['--work', elsewhere, '--step-cap-usd', '0.5', '--max-requests', '5', '--spend-ok', '--base', base])
    assert.equal(gen.status, 2, gen.out)
    assert.match(gen.stdout, /no ledger/)
    assert.equal(seen.length, 0)
  })

  it('n3-answers refuses to start when a language row has fewer than 60% of its queries judged, with no bypass flag', async () => {
    const work = scratch()
    assert.equal((await preflight(work)).status, 0)
    seen = []
    fs.writeFileSync(path.join(work, 'n3-blocks.jsonl'), '')
    const results = (judged) => JSON.stringify({ tables: { coverage: [{ row: 'en', engine: 'hybrid', arm: 'jev30', queries: 10, judged: 10 }, { row: 'ko', engine: 'hybrid', arm: 'jev30', queries: 10, judged }] } })
    const args = ['--work', work, '--answers-cap-usd', '1', '--grading-cap-usd', '0.5', '--max-requests', '10', '--base', base]
    fs.writeFileSync(path.join(work, 'n2-results.json'), results(5))
    const low = await node('n3-answers.mjs', args)
    assert.equal(low.status, 2, low.out)
    assert.match(low.stdout, /row ko has 5 of 10 queries judged/)
    const bypass = await node('n3-answers.mjs', [...args, '--allow-low-judged'])
    assert.equal(bypass.status, 2, bypass.out)
    assert.match(bypass.stdout, /bad flag --allow-low-judged/)
    fs.writeFileSync(path.join(work, 'n2-results.json'), results(6))
    const edge = await node('n3-answers.mjs', args)
    assert.equal(edge.status, 0, edge.out)
    fs.writeFileSync(path.join(work, 'n2-results.json'), JSON.stringify({ tables: {} }))
    const none = await node('n3-answers.mjs', args)
    assert.equal(none.status, 2, none.out)
    assert.equal(seen.length, 0)
  })
})
