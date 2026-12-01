// Offline end-to-end test of the #996 N2/N3 pipeline against a loopback mock: a tiny hand-made chat in the gen-corpus.mjs file
// format (two facts, one with the marker buried past the first 500 characters of a long record) goes through embed-real.mjs
// (the real producer of the vector cache), n2.harness.ts (vitest, real-engine and judge()), and n3-answers.mjs. No key, no paid
// host: the key variable holds a fake value and every request goes to 127.0.0.1.
// Run: node --test Agents/Tools/chromem-bench/n2n3.nodetest.mjs   (a few minutes: vitest starts five times)
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../../..')
const FAKE_KEY = `sk-or-v1-${'f9e8d7c6'.repeat(8)}`
const FILL = ['walked along the quiet river', 'sorted the wool baskets', 'argued about the weather', 'mended the old fence', 'carried water to the barn', 'counted the evening stars']
const NAMES = ['Mira', 'Tolo', 'Wren']
const filler = (i) => `${NAMES[i % 3]} ${FILL[i % 6]} near mill ${i} and then waited for supper.`

const M1 = 'Mira hid the Zephyrwort token at Orrin Vale'
const M2 = 'Tolo buried the Quillmark coin at Brisk Haven'

const fixture = () => {
  const messages = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', text: filler(i) }))
  messages[10].text = `${M1} and told nobody.`
  messages[11].text = 'Later Mira smiled about the hiding.'
  const a = Array.from({ length: 28 }, (_, i) => filler(100 + i)).join(' ').slice(0, 1500)
  const b = Array.from({ length: 20 }, (_, i) => filler(200 + i)).join(' ').slice(0, 900)
  messages[30].text = `${a} ${M2}. ${b}`
  const off2 = messages[30].text.indexOf(M2)
  assert.ok(off2 > 500 && messages[30].text.length > 2000)
  const facts = [
    { id: 'f1', actor: 'Mira', answerValue: 'Orrin Vale', itemToken: 'Zephyrwort', marker: M1, recordIdx: [10, 11], markerIdx: 10, markerOffset: 0, markerInFirst500: true, profile: 'short', buried: false },
    { id: 'f2', actor: 'Tolo', answerValue: 'Brisk Haven', itemToken: 'Quillmark', marker: M2, recordIdx: [30], markerIdx: 30, markerOffset: off2, markerInFirst500: false, profile: 'long', buried: true },
  ]
  const queries = [
    { id: 't1-f1-direct', kind: 'direct', factId: 'f1', text: 'Where did Mira hide the Zephyrwort token?', prevIdx: [40, 41] },
    { id: 't1-f1-pronoun', kind: 'pronoun', factId: 'f1', text: 'And what did she say about it?', prevIdx: [10, 11] },
    { id: 't1-f2-direct', kind: 'direct', factId: 'f2', text: 'Where did Tolo bury the Quillmark coin?', prevIdx: [42, 43] },
    { id: 't1-f2-pronoun', kind: 'pronoun', factId: 'f2', text: 'Where is it now?', prevIdx: [30, 31] },
    { id: 't1-n1', kind: 'negative', factId: null, text: 'Good morning!', prevIdx: [40, 41] },
    { id: 't1-n2', kind: 'negative', factId: null, text: 'Let us keep walking.', prevIdx: [42, 43] },
  ]
  return { id: 't1', row: 'en', lang: 'en', seed: 1, cast: ['Mira', 'Tolo', 'Wren', 'Ode', 'Pim'], messages, facts, queries, distractors: { instruction: [{ idx: 20 }], nearDup: [] }, stats: { dropped: 0, regenerated: 0 } }
}

// ---- loopback mock of the three endpoints -------------------------------------------------------------------------------
let server
let base
const seen = { embed: 0, decide: 0, chat: 0 }
const dirs = []
const scratch = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'n2n3-test-')); dirs.push(d); return d }

const vecOf = (text) => {
  const v = new Array(32).fill(0.001)
  for (const w of String(text).toLowerCase().match(/[a-z]+/g) ?? []) { let h = 0; for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0; v[h % 32] += 1 }
  return v
}
const reply = (res, obj, status = 200) => setTimeout(() => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)) }, 10)
// The Decisions endpoint answers 429 from the (limit + 1)th request on; Infinity switches it off.
const gate = { limit: Infinity, count: 0 }

const handle = (req, body, res) => {
  const j = JSON.parse(body)
  if (req.url.endsWith('/embeddings')) {
    seen.embed++
    return reply(res, { data: j.input.map((t, index) => ({ index, embedding: vecOf(t) })), usage: { prompt_tokens: 5, cost: 1e-7 } })
  }
  if (req.url.endsWith('/decisions')) {
    seen.decide++
    if (++gate.count > gate.limit) return reply(res, { error: { message: 'slow down' } }, 429)
    const query = /Newest chat message:\n([\s\S]*?)\n\nEarlier chat passages:/.exec(j.state)?.[1] ?? ''
    const words = (query.match(/[A-Za-z]{6,}/g) ?? []).map((w) => w.toLowerCase())
    const passages = Object.keys(j.questions).map((k) => new RegExp(`\\[${Number(k.slice(1))}\\] (.*)`).exec(j.state)?.[1] ?? '')
    const answers = Object.fromEntries(Object.keys(j.questions).map((k, i) => [k, { type: 'score', score: words.some((w) => passages[i].toLowerCase().includes(w)) ? 3 : 0 }]))
    return reply(res, { answers, usage: { input_tokens: 400, output_tokens: 5, cost: 0.0002 } })
  }
  seen.chat++
  const system = j.messages[0].content
  let text
  if (system.startsWith('You grade answers')) text = j.messages[1].content.includes('harbour') ? 'CORRECT' : 'INCORRECT'
  else if (system.includes('Orrin Vale')) text = 'It is at Orrin Vale.'
  else if (system.includes('Brisk Haven')) text = 'Near the Brisk harbour, I think.'
  else text = 'I do not know.'
  // The cost is the plan's price for these tokens, so the S0 preflight sees a ratio of 1.
  return reply(res, { choices: [{ message: { content: text } }], usage: { prompt_tokens: 300, completion_tokens: 8, cost: 300 * 0.25e-6 + 8 * 0.95e-6 } })
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => handle(req, body, res))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  await new Promise((r) => server.close(r))
  // N2N3_KEEP=1 keeps the scratch directories for inspection.
  if (process.env.N2N3_KEEP !== '1') for (const d of dirs) fs.rmSync(d, { recursive: true, force: true })
})

const childEnv = (extra) => ({ ...process.env, OPENROUTER_API_KEY: FAKE_KEY, ...extra })
// Asynchronous on purpose: the mock server lives in this process, so a blocking spawn would starve it.
const run = (args, extra, timeoutMs) => new Promise((resolve) => {
  const c = spawn(process.execPath, args, { cwd: REPO, env: childEnv(extra), stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  c.stdout.on('data', (d) => { stdout += d })
  c.stderr.on('data', (d) => { stderr += d })
  const timer = setTimeout(() => c.kill(), timeoutMs)
  c.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }) })
})
const node = (args, extra = {}) => run(args, extra, 600000)
const harness = async (extra) => {
  const r = await run(['node_modules/vitest/vitest.mjs', 'run', '--config', 'Agents/Tools/chromem-bench/vitest.chromem.config.ts', 'Agents/Tools/chromem-bench/n2.harness.ts'], extra, 900000)
  assert.equal(r.status, 0, `harness failed:
${r.stdout}
${r.stderr}`)
}
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const ledgerTotal = (out, step) => fs.readFileSync(path.join(out, 'spend.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !step || r.step === step).reduce((t, r) => t + r.cost, 0)
const allFiles = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(path.join(d, e.name)) : [path.join(d, e.name)]))

describe('N2 and N3 end to end against a loopback mock', () => {
  const root = { corpus: '', out: '' }
  const common = () => ({ CHROMEM_CORPUS: root.corpus, CHROMEM_WORK: root.out, CHROMEM_BASE: base, CHROMEM_OVERALL_CAP_USD: '8.5', CHROMEM_MAX_REQUESTS: '200', CHROMEM_BOOT: '300' })

  it('runs S0, embeds with the real producer, then the dry run counts the calls without a request', async () => {
    root.corpus = scratch()
    root.out = scratch()
    fs.writeFileSync(path.join(root.corpus, 'chat-t1.json'), JSON.stringify(fixture()))
    const s0 = await node(['Agents/Tools/chromem-bench/preflight.mjs', '--work', root.out, '--spend-ok', '--base', base])
    assert.equal(s0.status, 0, s0.stdout + s0.stderr)
    const e = await node(['Agents/Tools/chromem-bench/embed-real.mjs', '--corpus', root.corpus, '--work', root.out, '--step-cap-usd', '0.1', '--overall-cap-usd', '8.5', '--max-requests', '50', '--spend-ok', '--base', base])
    // embed-real.mjs ends with process.exit, which can abort a Windows Node with a closing-handle assertion after the work is done: judge by its output and files.
    assert.match(e.stdout, /S2 done: \d+ vectors/, e.stdout + e.stderr)
    assert.ok(fs.existsSync(path.join(root.out, 'vec', 't1.f32')))
    const before = { ...seen }
    await harness({ ...common(), CHROMEM_DRY: '1' })
    assert.deepEqual(seen, before, 'a dry run made a request')
    const dry = fs.readFileSync(path.join(root.out, 'n2-dry.md'), 'utf8')
    assert.match(dry, /requests in total: 24/)
  })

  it('a capped run stops at the cap and a later run resumes from the saved calls', async () => {
    // Two width-30 reserves fit under 0.005, the third does not: the run stops after at most a few calls and says so.
    await harness({ ...common(), CHROMEM_STEP_CAP_USD: '0.005' })
    const state = readJson(path.join(root.out, 'n2-state.json'))
    assert.ok(state.stoppedBy, 'the capped run did not stop')
    assert.ok(ledgerTotal(root.out, 'S3') <= 0.005 + 1e-9, `S3 spent ${ledgerTotal(root.out, 'S3')}`)
    const partial = fs.readFileSync(path.join(root.out, 'n2-calls.jsonl'), 'utf8').split('\n').filter(Boolean).length
    assert.ok(partial < 24, `partial ${partial}`)
    await harness({ ...common(), CHROMEM_STEP_CAP_USD: '2.5' })
    assert.equal(readJson(path.join(root.out, 'n2-state.json')).stoppedBy, null)
    const calls = fs.readFileSync(path.join(root.out, 'n2-calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    assert.equal(calls.length, 24)
    assert.equal(new Set(calls.map((c) => `${c.qid}|${c.engine}|${c.arm}`)).size, 24)
    assert.ok(seen.decide >= 24)
    assert.ok(ledgerTotal(root.out, 'S3') <= 2.5 + 1e-9)
  })

  it('writes the N2 tables per row with fact-level intervals and the N3 blocks', async () => {
    const j = readJson(path.join(root.out, 'n2-results.json'))
    const primary = j.tables.pack.find((r) => r.primary)
    assert.ok(primary, 'no primary row')
    assert.equal(primary.row, 'en')
    assert.equal(primary.engine, 'hybrid')
    assert.equal(primary.budget, 600)
    assert.equal(primary.nFacts, 2)
    assert.equal(primary.n, 4)
    assert.equal(primary.dPackRecall.nUnits, 2)
    for (const g of ['all', 'kind:direct', 'kind:pronoun', 'pos:inside', 'pos:outside', 'profile:short', 'profile:long']) assert.ok(j.tables.rank.some((r) => r.group === g), `no group ${g}`)
    const arms = new Set(j.tables.rank.filter((r) => r.group === 'all').map((r) => `${r.engine}|${r.arm}`))
    for (const a of ['hybrid|base', 'hybrid|kw3', 'hybrid|jev30', 'hybrid|jev60', 'hybrid|jev30@kw3', 'lexical|base', 'lexical|jev30']) assert.ok(arms.has(a), `no arm ${a}`)
    const neg = j.tables.negatives.find((r) => r.arm === 'jev30' && r.engine === 'hybrid')
    assert.equal(neg.n, 2)
    assert.equal(neg.chats, 1)
    assert.ok(j.tables.judgeOps.every((r) => r.calls === 6))
    const blocks = fs.readFileSync(path.join(root.out, 'n3-blocks.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    assert.equal(blocks.length, 4)
    assert.ok(blocks.every((b) => b.blocks['oracle|600'].includes(b.answerValue)))
    assert.ok(blocks.every((b) => b.blocks['none|600'] === ''))
  })

  it('replays the N2 tables offline with no request and identical numbers', async () => {
    const md = fs.readFileSync(path.join(root.out, 'n2-results.md'), 'utf8')
    const j = readJson(path.join(root.out, 'n2-results.json'))
    const blocks = fs.readFileSync(path.join(root.out, 'n3-blocks.jsonl'), 'utf8')
    const before = { ...seen }
    await harness({ ...common(), CHROMEM_REPLAY: '1', OPENROUTER_API_KEY: '' })
    assert.deepEqual(seen, before, 'the replay made a request')
    assert.equal(fs.readFileSync(path.join(root.out, 'n2-results.md'), 'utf8'), md)
    assert.deepEqual(readJson(path.join(root.out, 'n2-results.json')).tables, j.tables)
    assert.equal(fs.readFileSync(path.join(root.out, 'n3-blocks.jsonl'), 'utf8'), blocks)
  })

  it('N3: dry counts the requests, a run grades with the code check then the grader, a replay is identical', async () => {
    const dry = await node(['Agents/Tools/chromem-bench/n3-answers.mjs', '--work', root.out, '--dry'])
    assert.equal(dry.status, 0, dry.stdout + dry.stderr)
    assert.match(dry.stdout, /unique answer requests/)
    const args = ['Agents/Tools/chromem-bench/n3-answers.mjs', '--work', root.out, '--answers-cap-usd', '1', '--grading-cap-usd', '0.5', '--overall-cap-usd', '8.5', '--max-requests', '200', '--base', base, '--boot', '300']
    const chatBefore = seen.chat
    const decideBefore = seen.decide
    const done = await node(args)
    assert.equal(done.status, 0, done.stdout + done.stderr)
    assert.equal(seen.decide, decideBefore, 'N3 called the judge')
    assert.ok(seen.chat > chatBefore)
    const j = readJson(path.join(root.out, 'n3-results.json'))
    const cell = (arm, group = 'all', budget = 600) => j.tables.find((r) => r.row === 'en' && r.arm === arm && r.group === group && r.budget === budget)
    assert.equal(cell('oracle').accuracy, 1)
    assert.equal(cell('none').accuracy, 0)
    assert.ok(cell('oracle').rescued > 0, 'the grader rescued nothing')
    assert.ok(cell('jev30').primary)
    assert.equal(cell('jev30').dAccuracy.nUnits <= 2, true)
    assert.ok(j.tables.some((r) => r.group === 'pos:outside'))
    const md = fs.readFileSync(path.join(root.out, 'n3-results.md'), 'utf8')
    const sent = seen.chat
    const rows = fs.readFileSync(path.join(root.out, 'spend.jsonl'), 'utf8')
    const rep = await node([...args, '--replay'])
    assert.equal(rep.status, 0, rep.stdout + rep.stderr)
    assert.equal(seen.chat, sent, 'the replay made a request')
    assert.equal(fs.readFileSync(path.join(root.out, 'spend.jsonl'), 'utf8'), rows, 'the replay wrote a ledger row')
    assert.equal(fs.readFileSync(path.join(root.out, 'n3-results.md'), 'utf8'), md)
    assert.deepEqual(readJson(path.join(root.out, 'n3-results.json')).tables, j.tables)
  })

  it('stores no key text in any file of the output directory', async () => {
    const files = allFiles(root.out)
    assert.ok(files.length > 20)
    for (const f of files) {
      const t = fs.readFileSync(f, 'latin1')
      assert.ok(!t.includes(FAKE_KEY) && !/sk-or-/i.test(t) && !/authorization|bearer/i.test(t), `${f} holds key material`)
    }
  })
})

describe('an account refusal is not a result', () => {
  it('a 429 after five Decisions calls is never saved as a call, and a resume retries those queries', async () => {
    const corpus = scratch()
    const work = scratch()
    fs.writeFileSync(path.join(corpus, 'chat-t1.json'), JSON.stringify(fixture()))
    const env = { CHROMEM_CORPUS: corpus, CHROMEM_WORK: work, CHROMEM_BASE: base, CHROMEM_MAX_REQUESTS: '200', CHROMEM_BOOT: '300', CHROMEM_STEP_CAP_USD: '2.5' }
    assert.equal((await node(['Agents/Tools/chromem-bench/preflight.mjs', '--work', work, '--spend-ok', '--base', base])).status, 0)
    const e = await node(['Agents/Tools/chromem-bench/embed-real.mjs', '--corpus', corpus, '--work', work, '--step-cap-usd', '0.1', '--max-requests', '50', '--spend-ok', '--base', base])
    assert.match(e.stdout, /S2 done/, e.stdout + e.stderr)
    const callsOf = () => fs.readFileSync(path.join(work, 'n2-calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    gate.count = 0
    gate.limit = 5
    try {
      await harness(env)
    } finally { gate.limit = Infinity }
    const state = readJson(path.join(work, 'n2-state.json'))
    assert.match(state.stoppedBy, /429/, 'the run did not stop on the 429')
    const partial = callsOf()
    assert.ok(partial.length >= 1 && partial.length <= 5, `partial ${partial.length}`)
    assert.ok(partial.every((c) => c.scores !== null && !/429/.test(c.reason) && c.status === 200), 'a refusal was saved as a call')
    const refusals = fs.readFileSync(path.join(work, 'spend.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.status === 429)
    assert.ok(refusals.length >= 1 && refusals.every((r) => r.cost === 0), 'a 429 reply must be free in the ledger')
    gate.count = 0
    await harness(env)
    const all = callsOf()
    assert.equal(all.length, 24)
    assert.equal(new Set(all.map((c) => `${c.qid}|${c.engine}|${c.arm}`)).size, 24)
    assert.ok(all.every((c) => c.scores !== null && c.status === 200), 'a resumed run kept a refusal or fallback')
    assert.equal(readJson(path.join(work, 'n2-state.json')).stoppedBy, null)
  })
})
