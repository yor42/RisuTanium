/** Offline checks of the measurement against a local mock server: `node selftest.mjs`. Sends nothing outside this PC. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MODELS, requestBody, run } from './run.mjs'
import { atFloor, percentile, roundUp, summarize } from './score.mjs'
import { ask } from './terminal.mjs'
import { SETS } from './texts.mjs'

const KEY = 'pa-SYNTHETIC-0123456789'
const servers = []
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close() }))

async function mock(handler) {
    const seen = []
    const server = createServer((req, res) => {
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', () => {
            seen.push({ url: req.url, method: req.method, auth: req.headers.authorization, body: JSON.parse(body) })
            handler(req, res, seen)
        })
    })
    servers.push(server)
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    return { url: `http://127.0.0.1:${server.address().port}/v1/contextualizedembeddings`, seen }
}

/** Row i points along axis i, tilted a little, so related pairs score high and unrelated pairs low. */
function good(req, res, seen) {
    const { inputs, model } = seen.at(-1).body
    const width = model === 'voyage-context-3' ? 1024 : 2048
    const vector = (i) => Array.from({ length: width }, (_, k) => (k === i ? 1 : 0.01))
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ data: inputs.map((_, i) => ({ data: [{ embedding: vector(i) }] })), usage: { total_tokens: 100 } }))
}
const status = (code) => (req, res) => {
    res.statusCode = code
    res.end(JSON.stringify({ detail: `bad key ${req.headers.authorization}` }))
}

async function go(url, { yes = 'yes', key = KEY } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'lore-floor-'))
    const lines = [], asked = []
    const out = join(dir, 'result.json')
    const code = await run({
        url, out, retryMs: 5, say: (l) => lines.push(l),
        readLine: async (q) => { asked.push(q); return yes },
        readHidden: async (q) => { asked.push(q); return key },
    })
    const text = lines.join('\n')
    assert.ok(!text.includes('SYNTHETIC'), 'the key is never printed')
    return { code, text, asked, out, files: readdirSync(dir) }
}

test('a good run sends the app requests and writes numbers only', async () => {
    const m = await mock(good)
    const r = await go(m.url)
    assert.equal(r.code, 0)
    assert.equal(m.seen.length, 8)
    assert.ok(m.seen.every((s) => s.auth === `Bearer ${KEY}` && s.method === 'POST' && s.url === '/v1/contextualizedembeddings'))
    assert.deepEqual(m.seen[0].body, { model: 'voyage-context-3', inputs: SETS.en.map((x) => [x.doc]), input_type: 'document' })
    assert.deepEqual(m.seen[7].body, { model: 'voyage-context-4', inputs: SETS.ko.map((x) => [x.query]), input_type: 'query', output_dimension: 2048, output_dtype: 'float' })
    assert.deepEqual(r.files, ['result.json'])
    const raw = readFileSync(r.out, 'utf8')
    assert.ok(!raw.includes('SYNTHETIC') && !raw.includes('Maren') && !raw.includes('마렌'))
    const result = JSON.parse(raw)
    const leaves = (v) => (v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : [v])
    assert.ok(leaves(result).every((v) => typeof v === 'number' && Number.isFinite(v)))
    assert.equal(result.tokens, 800)
    assert.equal(result.models.voyageContext4.matrices.ko.length, 40)
    assert.equal(result.models.voyageContext4.languages.ko.atFloor.relatedFound, 40)
    assert.match(r.text, /160 made-up texts.*8 requests, about \d+ tokens/)
})

test('anything but yes sends nothing and never asks for the key', async () => {
    const m = await mock(good)
    for (const yes of ['', 'n', 'yess', 'no']) {
        const r = await go(m.url, { yes })
        assert.equal(r.code, 1)
        assert.equal(r.asked.length, 1)
        assert.deepEqual(r.files, [])
    }
    assert.equal(m.seen.length, 0)
})

test('an empty key or one with an impossible character sends nothing', async () => {
    const m = await mock(good)
    for (const key of ['', '   ', 'pa-SYNTHETIC\u0000x', 'pa-SYNTHETIC 1', 'pa-SYNTHETIC한']) assert.equal((await go(m.url, { key })).code, 1)
    assert.equal(m.seen.length, 0)
})

test('a wrong key, a server error and a lasting rate limit stop with a clean message and no file', async () => {
    for (const [code, words, requests] of [[401, /refused the key \(HTTP 401\)/, 1], [403, /refused the key/, 1], [500, /error \(HTTP 500\)/, 1], [429, /too many requests/, 4]]) {
        const m = await mock(status(code))
        const r = await go(m.url)
        assert.equal(r.code, 1)
        assert.match(r.text, words)
        assert.deepEqual(r.files, [])
        assert.equal(m.seen.length, requests)
    }
})

test('a short rate limit is waited out', async () => {
    let first = true
    const m = await mock((req, res, seen) => (first ? ((first = false), status(429)(req, res)) : good(req, res, seen)))
    assert.equal((await go(m.url)).code, 0)
    assert.equal(m.seen.length, 9)
})

test('a refused, a dropped and a half-sent connection stop with a clean message and no file', async () => {
    const dropped = await mock((req, res) => res.destroy())
    const half = await mock((req, res) => { res.writeHead(200, { 'content-length': '999' }); res.write('{"data":['); setTimeout(() => res.destroy(), 20) })
    const closed = await mock(good)
    await new Promise((r) => servers.pop().close(r))
    for (const [url, words] of [[closed.url, /failed \(ECONNREFUSED\)/], [dropped.url, /connection to Voyage failed/], [half.url, /connection to Voyage failed/]]) {
        const r = await go(url)
        assert.equal(r.code, 1)
        assert.match(r.text, words)
        assert.deepEqual(r.files, [])
    }
})

test('a redirect is not followed, so the key reaches no other address', async () => {
    const other = await mock(good)
    const m = await mock((req, res) => { res.writeHead(307, { location: other.url }); res.end() })
    assert.equal((await go(m.url)).code, 1)
    assert.equal(other.seen.length, 0)
})

test('a reply that is not JSON or has the wrong shape is refused', async () => {
    const bodies = ['<html>SYNTHETIC', '{}', '{"data":[]}', JSON.stringify({ data: SETS.en.map(() => ({ data: [{ embedding: [1, 2] }] })) })]
    for (const body of bodies) {
        const m = await mock((req, res) => res.end(body))
        const r = await go(m.url)
        assert.equal(r.code, 1)
        assert.deepEqual(r.files, [])
    }
})

function terminal() {
    const input = Object.assign(new EventEmitter(), { raw: false, setEncoding() {}, resume() {}, pause() {}, setRawMode(on) { this.raw = on } })
    const written = []
    return { input, written, output: { write: (s) => written.push(s) } }
}

test('hidden input echoes nothing, takes a paste and backspace, and leaves raw mode', async () => {
    const t = terminal()
    const answer = ask(t.input, t.output, 'Key: ', true)
    assert.equal(t.input.raw, true)
    t.input.emit('data', '\x1b[200~pa-SYN\x1b[201~')
    t.input.emit('data', 'xy\x7f\r')
    assert.equal(await answer, 'pa-SYNx')
    assert.deepEqual(t.written, ['Key: ', '\n'])
    assert.equal(t.input.raw, false)
    assert.equal(t.input.listenerCount('data'), 0)
})

test('Ctrl+C gives null; a visible question echoes', async () => {
    const a = terminal()
    const stopped = ask(a.input, a.output, 'Key: ', true)
    a.input.emit('data', 'pa\x03')
    assert.equal(await stopped, null)
    const b = terminal()
    const line = ask(b.input, b.output, '? ', false)
    b.input.emit('data', 'yes\r')
    assert.equal(await line, 'yes')
    assert.equal(b.written.join(''), '? yes\n')
})

test('the command refuses arguments and a pipe', () => {
    const script = fileURLToPath(new URL('./measure.mjs', import.meta.url))
    const withArgument = spawnSync(process.execPath, [script, KEY], { encoding: 'utf8' })
    assert.equal(withArgument.status, 1)
    assert.match(withArgument.stdout, /takes no arguments/)
    assert.ok(!`${withArgument.stdout}${withArgument.stderr}`.includes('SYNTHETIC'))
    const piped = spawnSync(process.execPath, [script], { input: `yes\n${KEY}\n`, encoding: 'utf8' })
    assert.equal(piped.status, 1)
    assert.match(piped.stdout, /normal terminal window/)
})

test('the command names the Voyage address as fixed text', () => {
    const source = readFileSync(new URL('./measure.mjs', import.meta.url), 'utf8')
    assert.match(source, /^    url: 'https:\/\/api\.voyageai\.com\/v1\/contextualizedembeddings',$/m)
})

test('the texts are 40 complete, distinct rows per language', () => {
    for (const rows of Object.values(SETS)) {
        assert.equal(rows.length, 40)
        assert.equal(new Set(rows.flatMap((r) => [r.doc, r.query])).size, 80)
        assert.ok(rows.every((r) => r.doc.length > 20 && r.query.length > 10))
    }
})

test('scores: nearest-rank percentile, rounding up, the higher language, the floor itself counts', () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1)
    assert.equal(percentile(hundred, 0.99), 99)
    assert.equal(percentile(hundred, 0.5), 50)
    assert.equal(roundUp(0.381), 0.39)
    assert.equal(roundUp(0.39), 0.39)
    const s = summarize({ en: [[0.9, 0.2], [0.1, 0.8]], ko: [[0.35, 0.305], [0.1, 0.31]] })
    assert.equal(s.floor, 0.31)
    // 110 unrelated pairs, 0.001 to 0.110: the p99 is the 109th, the p95 the 105th, the highest the 110th.
    let n = 0
    const eleven = Array.from({ length: 11 }, (_, q) => Array.from({ length: 11 }, (_, d) => (q === d ? 0.9 : ++n / 1000)))
    assert.equal(summarize({ en: eleven }).languages.en.unrelatedP99, 0.109)
    assert.deepEqual(s.languages.ko.atFloor, { relatedFound: 2, relatedPairs: 2, unrelatedLetThrough: 0, unrelatedPairs: 2 })
    assert.deepEqual(atFloor([[0.5, 0.5], [0, 0.4]], 0.5), { relatedFound: 1, relatedPairs: 2, unrelatedLetThrough: 1, unrelatedPairs: 2 })
    assert.deepEqual(Object.keys(requestBody('voyageContext3', 'query', ['a'])), ['model', 'inputs', 'input_type'])
    assert.equal(MODELS.voyageContext4.dimension, 2048)
})
