// Offline checks for config, probe, probe CLI and client, against an in-process mock of the llama.cpp router.
// Run: node --test Agents/Tools/local-model/selftest.mjs   (not collected by `pnpm test`; the name has no .test.)
// LOCAL_MODEL_LIB_DIR points the imports at a mutant copy of the four modules (red-before-green proof).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const dir = process.env.LOCAL_MODEL_LIB_DIR ? resolve(process.env.LOCAL_MODEL_LIB_DIR) : fileURLToPath(new URL('.', import.meta.url))
const load = (f) => import(pathToFileURL(resolve(dir, f)).href)
const { resolveConfig, normalizeBase, probe, ConfigError, ProbeError, DEFAULT_BASE_URL } = await load('config.mjs')
const { createClient, readMessage, stripInlineThink } = await load('client.mjs')
const { main } = await load('probe.mjs')
const { startRelay } = await load('relay.mjs')

const MODEL = { id: 'm-1', aliases: ['alias-1'], status: { value: 'loaded' }, meta: { n_ctx: 4096 } }

function mock(handlers) {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const h = handlers[req.url]
      if (!h) { res.writeHead(404); return res.end('{}') }
      const out = h(body ? JSON.parse(body) : null, req)
      res.writeHead(out.status ?? 200, { 'content-type': 'application/json' })
      res.end(typeof out.body === 'string' ? out.body : JSON.stringify(out.body))
    })
  })
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((c) => server.close(c)) })))
}
const upHandlers = (extra = {}) => ({ '/health': () => ({ body: { status: 'ok' } }), '/v1/models': () => ({ body: { data: [MODEL] } }), ...extra })
const cfgFor = (url, extra = {}) => ({ baseUrl: url, model: '', timeoutMs: 5000, maxRequests: 5, ...extra })

test('config: defaults, overrides and loopback-only', () => {
  assert.equal(resolveConfig({}).baseUrl, DEFAULT_BASE_URL)
  assert.equal(resolveConfig({ LOCAL_MODEL_URL: 'http://localhost:1234/v1/' }).baseUrl, 'http://localhost:1234')
  assert.equal(resolveConfig({ LOCAL_MODEL_NAME: 'x', LOCAL_MODEL_MAX_REQUESTS: '7' }).maxRequests, 7)
  for (const bad of ['https://127.0.0.1:9931', 'http://example.com', 'http://192.168.0.5:9931', 'http://api.risuai.xyz', 'http://u:p@127.0.0.1:9931', 'nonsense'])
    assert.throws(() => normalizeBase(bad), ConfigError, bad)
  assert.throws(() => resolveConfig({ LOCAL_MODEL_MAX_REQUESTS: '0' }), ConfigError)
  assert.throws(() => resolveConfig({ LOCAL_MODEL_TIMEOUT_MS: 'abc' }), ConfigError)
})

test('probe: reports the loaded model and context', async () => {
  const s = await mock(upHandlers())
  try {
    const info = await probe(cfgFor(s.url))
    assert.equal(info.model, 'm-1'); assert.equal(info.loaded, true); assert.equal(info.contextLength, 4096)
    assert.equal((await probe(cfgFor(s.url, { model: 'alias-1' }))).model, 'm-1')
  } finally { await s.close() }
})

test('probe: unhealthy, empty list and unknown model are ProbeErrors with a kind', async () => {
  const cases = [
    [upHandlers({ '/health': () => ({ body: { status: 'loading' } }) }), {}, (e) => e instanceof ProbeError && e.kind === 'unhealthy'],
    [upHandlers({ '/health': () => ({ status: 503, body: { error: 'x' } }) }), {}, (e) => e.kind === 'status'],
    [upHandlers({ '/v1/models': () => ({ body: { data: [] } }) }), {}, (e) => e.kind === 'noModel'],
    [upHandlers(), { model: 'other' }, (e) => e.kind === 'noModel' && /m-1/.test(e.message)],
  ]
  for (const [handlers, extra, check] of cases) {
    const s = await mock(handlers)
    try { await assert.rejects(probe(cfgFor(s.url, extra)), check) } finally { await s.close() }
  }
})

test('probe CLI: server down exits 1 with a clear message; bad config exits 2; up exits 0', async () => {
  const s = await mock(upHandlers()); const url = s.url; await s.close()
  const lines = []
  const log = { log: (m) => lines.push(['out', m]), error: (m) => lines.push(['err', m]) }
  assert.equal(await main({ LOCAL_MODEL_URL: url }, fetch, log), 1)
  assert.match(lines.at(-1)[1], /not reachable.*LOCAL_MODEL_URL/)
  assert.equal(await main({ LOCAL_MODEL_URL: 'http://example.com' }, fetch, log), 2)
  assert.match(lines.at(-1)[1], /loopback/)
  const up = await mock(upHandlers())
  try { assert.equal(await main({ LOCAL_MODEL_URL: up.url }, fetch, log), 0); assert.equal(JSON.parse(lines.at(-1)[1]).model, 'm-1') } finally { await up.close() }
})

test('client: reasoning_content never becomes the answer; usage and cap are honoured', async () => {
  let seen
  const s = await mock({
    '/v1/chat/completions': (b) => {
      seen = b
      return { body: { choices: [{ message: { content: b.messages[0].content === 'cut' ? '' : '<think>x</think> PONG ', reasoning_content: 'thinking' }, finish_reason: b.messages[0].content === 'cut' ? 'length' : 'stop' }], usage: { prompt_tokens: 11, completion_tokens: 3 }, timings: { predicted_per_second: 42 } } }
    },
  })
  try {
    const c = createClient(cfgFor(s.url, { maxRequests: 2 }), 'm-1')
    const r = await c.post({ messages: [{ role: 'user', content: 'hi' }] })
    assert.equal(r.ok, true); assert.equal(r.answer, 'PONG'); assert.equal(r.reasoningChars, 8)
    assert.equal(r.promptTokens, 11); assert.equal(r.completionTokens, 3); assert.equal(r.tokensPerSecond, 42)
    assert.equal(seen.model, 'm-1'); assert.equal(seen.stream, false)
    const cut = await c.post({ messages: [{ role: 'user', content: 'cut' }] })
    assert.equal(cut.answer, ''); assert.equal(cut.finish, 'length'); assert.ok(cut.reasoningChars > 0)
    await assert.rejects(c.post({ messages: [] }), /request cap 2/)
  } finally { await s.close() }
})

test('client: HTTP error and non-loopback base are not sent', async () => {
  const s = await mock({ '/v1/chat/completions': () => ({ status: 500, body: 'boom' }) })
  try {
    const r = await createClient(cfgFor(s.url), 'm').post({ messages: [] })
    assert.equal(r.ok, false); assert.equal(r.status, 500)
  } finally { await s.close() }
  assert.throws(() => createClient(cfgFor('http://example.com'), 'm'), ConfigError)
})

test('helpers', () => {
  assert.deepEqual(readMessage({ content: 'a', reasoning_content: 'b' }), { content: 'a', reasoning: 'b' })
  assert.deepEqual(readMessage(undefined), { content: '', reasoning: '' })
  assert.equal(stripInlineThink('<think>a\nb</think>\n\nok'), 'ok')
  assert.equal(stripInlineThink('no think'), 'no think')
})

test('relay: a probe through the relay port reaches the target; closed target fails cleanly', async () => {
  const s = await mock(upHandlers())
  const target = Number(new URL(s.url).port)
  const relay = await startRelay({ listenPort: 0, targetPort: target })
  try {
    const info = await probe(cfgFor('http://127.0.0.1:' + relay.port))
    assert.equal(info.model, 'm-1')
  } finally { await relay.close(); await s.close() }
  const dead = await startRelay({ listenPort: 0, targetPort: target })
  try {
    await assert.rejects(probe(cfgFor('http://127.0.0.1:' + dead.port)), (e) => e instanceof ProbeError)
  } finally { await dead.close() }
})