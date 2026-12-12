// node Agents/Tools/device/tests/mock-openai.selftest.mjs [--server <path to mock-openai.mjs>]
// Self-test of the mock endpoint: starts it on ephemeral ports and asserts its replies and its log. Needs no device and no network
// beyond 127.0.0.1. Plain asserts; exit code 0 only if every assert holds. --server points the test at another copy of the
// server (used to prove that a broken copy fails these tests).
// The SSE parser below is a copy of the data-line rule in getTranStream (src/ts/process/request/openAI/requests.ts); the real app
// remains the authority against drift.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const serverIndex = args.indexOf('--server')
const serverPath = serverIndex >= 0 ? args[serverIndex + 1] : join(here, '..', 'mock-openai.mjs')
const work = mkdtempSync(join(tmpdir(), 'mock-openai-test-'))
let failures = 0
const children = []

function assert(condition, message) {
  if (condition) console.log('PASS ' + message)
  else { console.log('FAIL ' + message); failures++ }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function startServer(name, extraArgs = []) {
  return new Promise((resolve, reject) => {
    const logPath = join(work, name + '.log')
    const pidPath = join(work, name + '.pid')
    const child = spawn(process.execPath, [serverPath, '--port', '0', '--log', logPath, '--pid-file', pidPath, ...extraArgs], { stdio: ['ignore', 'pipe', 'pipe'] })
    children.push(child)
    let out = ''
    let err = ''
    const timer = setTimeout(() => reject(new Error('server ' + name + ' did not start: ' + out + err)), 5000)
    child.stderr.on('data', (d) => { err += d })
    child.stdout.on('data', (d) => {
      out += d
      const m = /listening 127\.0\.0\.1:(\d+) pid (\d+)/.exec(out)
      if (m) { clearTimeout(timer); resolve({ child, port: Number(m[1]), pid: Number(m[2]), logPath, pidPath }) }
    })
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error('server ' + name + ' exited ' + code + ': ' + err)) })
  })
}

function stopServer(server) {
  return new Promise((resolve) => {
    if (server.child.exitCode !== null) { resolve(); return }
    server.child.removeAllListeners('exit')
    server.child.on('exit', () => resolve())
    server.child.kill()
    setTimeout(resolve, 2000)
  })
}

// Resolves with the status, headers, each received body chunk and the whole body. Chunks follow the server's write boundaries
// because the response is chunk-framed.
function send(port, method, path, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const text = body === null ? null : (typeof body === 'string' ? body : JSON.stringify(body))
    const h = { ...headers }
    if (text !== null) { h['Content-Type'] = 'application/json'; h['Content-Length'] = Buffer.byteLength(text) }
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers: h, agent: false }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c.toString('utf8')))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, chunks, body: chunks.join('') }))
      // A body cut short by the server surfaces as an aborted response, not as an end.
      res.on('error', reject)
      res.on('close', () => { if (!res.complete) reject(new Error('response aborted before its end')) })
    })
    req.on('error', reject)
    if (text !== null) req.write(text)
    req.end()
  })
}

function readLog(server) {
  if (!existsSync(server.logPath)) return []
  return readFileSync(server.logPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}
async function waitForLog(server, predicate, ms = 3000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const lines = readLog(server)
    if (predicate(lines)) return lines
    await sleep(25)
  }
  return readLog(server)
}

// Copy of the app's rule: split on newline, keep lines that start with "data: ", stop at [DONE], ignore a line that does not parse
// yet (it is still incomplete), and append content fragments the way appendStreamingFragment does.
function parseLikeApp(text) {
  let current = ''
  let done = false
  for (const line of text.split('\n')) {
    if (!line.startsWith('data: ')) continue
    const raw = line.replace('data: ', '')
    if (raw === '[DONE]') { done = true; break }
    let choices
    try { choices = JSON.parse(raw).choices } catch { continue }
    for (const choice of choices) {
      const piece = choice.delta.content ?? choice.text
      if (piece) current = (piece.length > current.length && piece.startsWith(current)) ? piece : current + piece
    }
  }
  return { text: current, done }
}

function dataEvents(text) {
  return text.split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)))
}

try {
  const server = await startServer('main')

  // pid file and ping
  assert(existsSync(server.pidPath) && readFileSync(server.pidPath, 'utf8').trim() === String(server.pid), 'pid file: holds the server pid')
  const ping = await send(server.port, 'GET', '/__ping')
  assert(ping.status === 200 && JSON.parse(ping.body).ok === true, 'ping: GET /__ping answers 200 ok')
  const models = await send(server.port, 'GET', '/v1/models')
  assert(models.status === 200 && JSON.parse(models.body).data[0].id === 'mock-model', 'models: GET /v1/models lists one model')
  const nope = await send(server.port, 'GET', '/v1/other')
  const wrongMethod = await send(server.port, 'GET', '/v1/chat/completions')
  assert(nope.status === 404 && wrongMethod.status === 404, 'routing: an unknown path and a wrong method answer 404')

  // non-streaming JSON shape
  const plain = await send(server.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: [{ role: 'user', content: 'hi' }] } })
  const plainJson = JSON.parse(plain.body)
  assert(plain.status === 200 && /^application\/json/.test(plain.headers['content-type']), 'json: stream:false answers 200 application/json, not an event stream')
  assert(plainJson.choices[0].message.role === 'assistant' && plainJson.choices[0].message.content.includes('[mock-reply]') && plainJson.choices[0].finish_reason === 'stop', 'json: choices[0].message carries the assistant role, the reply marker and a stop reason')
  assert(/^[\x20-\x7e]+$/.test(plainJson.choices[0].message.content), 'json: the canned reply is printable ASCII')
  assert(plain.headers['access-control-allow-origin'] === '*' && plain.headers['access-control-allow-headers'] === '*' && /POST/.test(plain.headers['access-control-allow-methods']), 'cors: a normal response carries the allow origin, headers and methods')

  // streaming
  const sse = await send(server.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: [{ role: 'user', content: 'hi' }] } })
  assert(sse.status === 200 && /^text\/event-stream/.test(sse.headers['content-type']), 'sse: stream:true answers 200 text/event-stream')
  const events = dataEvents(sse.body)
  assert(events.length > 3 && sse.chunks.length > 1, 'sse: the events arrive in more than one write')
  assert(events[0].choices[0].delta.role === 'assistant' && events[0].choices[0].delta.content === undefined, 'sse: the first chunk is role-only, without content')
  const parsed = parseLikeApp(sse.body)
  assert(parsed.done && parsed.text.startsWith('[mock-reply] ') && parsed.text.length > 30 && !parsed.text.includes('undefined'), 'sse: the app rule reads the concatenated text and reaches [DONE]')
  assert(parsed.text === events.map((e) => e.choices[0].delta.content ?? '').join(''), 'sse: the concatenated text equals the joined delta contents')
  assert(sse.body.endsWith('data: [DONE]\n\n'), 'sse: the stream ends with the [DONE] event')
  const noNewline = parseLikeApp(sse.body.replace(/\s+$/, ''))
  assert(noNewline.done && noNewline.text === parsed.text, 'sse: the app rule still reaches [DONE] when the trailing newline is missing')
  // A line split across writes: some received chunk ends inside a data line, and reading chunk by chunk (as the app does) never loses text.
  let seen = ''
  let midLine = 0
  let rolling = ''
  for (const c of sse.chunks) {
    seen += c
    if (!seen.endsWith('\n')) midLine++
    rolling = parseLikeApp(seen).text
  }
  assert(midLine > 0, 'sse: at least one data line is split across two writes')
  assert(rolling === parsed.text, 'sse: reading write by write with the app rule gives the same text as reading it whole')

  // preflight and the request after it
  const pre = await send(server.port, 'OPTIONS', '/v1/chat/completions', { headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type' } })
  const allowed = String(pre.headers['access-control-allow-headers']).toLowerCase().split(',').map((s) => s.trim())
  assert(pre.status === 204 && allowed.includes('authorization') && allowed.includes('content-type'), 'preflight: 204 and both requested headers are allowed')
  assert(pre.headers['access-control-allow-origin'] === '*' && /POST/.test(pre.headers['access-control-allow-methods']), 'preflight: allow origin and methods are present')
  const bare = await send(server.port, 'OPTIONS', '/v1/chat/completions')
  assert(/authorization/.test(String(bare.headers['access-control-allow-headers'])) && /content-type/.test(String(bare.headers['access-control-allow-headers'])), 'preflight: without a requested header list it falls back to authorization and content-type')
  await send(server.port, 'POST', '/v1/chat/completions', { headers: { Authorization: 'Bearer mock-key' }, body: { messages: [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }] } })
  await send(server.port, 'POST', '/v1/chat/completions', { body: { stream: true, messages: [] } })

  // log shape
  const lines1 = await waitForLog(server, (l) => l.filter((x) => x.event === 'request').length >= 10)
  const reqs = lines1.filter((x) => x.event === 'request')
  const authed = reqs.find((r) => r.messages === 2)
  assert(authed && authed.auth === true && authed.method === 'POST' && authed.path === '/v1/chat/completions' && authed.status === 200 && authed.stream === false && authed.bodyBytes > 0, 'log: a request line holds method, path, stream flag, auth present, body length, message count and status')
  assert(reqs.filter((r) => r.auth === false).length === reqs.length - 1, 'log: auth is true only for the request that carried Authorization')
  const streamed = reqs.find((r) => r.stream === true && r.messages === 0)
  assert(streamed && streamed.status === 200, 'log: the stream flag is recorded for a streaming request')
  assert(reqs.some((r) => r.status === 404) && reqs.some((r) => r.status === 204), 'log: 404 and preflight responses are logged')
  assert(lines1.filter((x) => x.event === 'connect').length >= 1, 'log: each accepted socket gets a connect line')

  // garbage bytes
  const before = readLog(server)
  const garbage = await new Promise((resolve) => {
    const s = connect(server.port, '127.0.0.1', () => s.write('x\n'))
    let got = ''
    s.on('data', (d) => { got += d })
    s.on('close', () => resolve(got))
    s.on('error', () => resolve(got))
    setTimeout(() => { s.destroy(); resolve(got) }, 3000)
  })
  const lines2 = await waitForLog(server, (l) => l.filter((x) => x.event === 'client-error').length >= 1)
  const newLines = lines2.slice(before.length)
  const connectIndex = newLines.findIndex((x) => x.event === 'connect')
  const errorIndex = newLines.findIndex((x) => x.event === 'client-error')
  assert(connectIndex >= 0 && errorIndex > connectIndex && !newLines.some((x) => x.event === 'request'), 'garbage: bytes that are not HTTP give a connect line and a client-error line, never a request line')
  assert(typeof newLines[errorIndex]?.bytes === 'number' && newLines[errorIndex].bytes > 0, 'garbage: the client-error line carries the byte count')
  assert(/^HTTP\/1\.1 400/.test(garbage), 'garbage: the client gets a 400 and the socket is closed')
  const afterGarbage = await send(server.port, 'GET', '/__ping')
  assert(afterGarbage.status === 200, 'garbage: the server still serves after the garbage client')
  // a client that hangs up in the middle of a request line also leaves a line
  const halfBefore = readLog(server).length
  await new Promise((resolve) => { const s = connect(server.port, '127.0.0.1', () => { s.write('POST /v1/chat/comp'); setTimeout(() => { s.destroy(); resolve() }, 50) }) })
  const lines3 = await waitForLog(server, (l) => l.slice(halfBefore).some((x) => x.event === 'client-error'))
  assert(lines3.slice(halfBefore).some((x) => x.event === 'client-error'), 'garbage: a client that hangs up mid-request leaves a client-error line')

  // the log never holds body text or header values
  const sentinelBody = 'SENTINEL-BODY-7f3a91'
  const sentinelKey = 'Bearer SENTINEL-KEY-c20e44'
  const sentinelQuery = 'SENTINEL-QUERY-5b18d0'
  await send(server.port, 'POST', '/v1/chat/completions?k=' + sentinelQuery, { headers: { Authorization: sentinelKey, 'X-Sentinel': 'SENTINEL-HEADER-1d9' }, body: { model: 'SENTINEL-MODEL-88a', messages: [{ role: 'user', content: sentinelBody }] } })
  await send(server.port, 'POST', '/v1/chat/completions', { headers: { Authorization: sentinelKey }, body: { stream: true, messages: [{ role: 'user', content: sentinelBody }] } })
  await sleep(100)
  const rawLog = readFileSync(server.logPath, 'utf8')
  assert(rawLog.includes('"path":"/v1/chat/completions"') && !/SENTINEL/.test(rawLog), 'log: no body text, header value, model name or query string reaches the log')
  const allowedKeys = new Set(['t', 'event', 'method', 'path', 'stream', 'auth', 'bodyBytes', 'messages', 'status', 'code', 'bytes'])
  assert(readLog(server).every((l) => Object.keys(l).every((k) => allowedKeys.has(k))), 'log: every line uses only the documented keys')
  await stopServer(server)

  // --fail-every
  const failing = await startServer('fail', ['--fail-every', '2'])
  const f1 = await send(failing.port, 'POST', '/v1/chat/completions', { body: { messages: [] } })
  const f2 = await send(failing.port, 'POST', '/v1/chat/completions', { body: { messages: [] } })
  const f3 = await send(failing.port, 'POST', '/v1/chat/completions', { body: { messages: [] } })
  const f4 = await send(failing.port, 'POST', '/v1/chat/completions', { body: { stream: true, messages: [] } })
  assert(f1.status === 200 && f2.status === 500 && f3.status === 200 && f4.status === 500, 'fail-every: every second chat request answers 500, streaming or not')
  assert(/error/.test(f2.body) && f2.headers['access-control-allow-origin'] === '*', 'fail-every: the 500 carries an error body and the cors headers')
  const failLog = await waitForLog(failing, (l) => l.filter((x) => x.event === 'request' && x.status === 500).length >= 2)
  assert(failLog.filter((x) => x.event === 'request' && x.status === 500).length === 2, 'fail-every: the 500 responses are logged with status 500')
  const ping2 = await send(failing.port, 'GET', '/__ping')
  assert(ping2.status === 200, 'fail-every: ping and models are never failed')

  // a second instance on the same port
  const duplicate = await new Promise((resolve) => {
    const child = spawn(process.execPath, [serverPath, '--port', String(failing.port)], { stdio: ['ignore', 'pipe', 'pipe'] })
    children.push(child)
    let err = ''
    child.stderr.on('data', (d) => { err += d })
    const timer = setTimeout(() => { child.kill(); resolve({ code: 'timeout', err }) }, 5000)
    child.on('exit', (code) => { clearTimeout(timer); resolve({ code, err }) })
  })
  assert(duplicate.code !== 0 && duplicate.code !== 'timeout' && /EADDRINUSE/.test(duplicate.err), 'port in use: a second instance on the same port exits non-zero and names EADDRINUSE')
  const stillServing = await send(failing.port, 'GET', '/__ping')
  assert(stillServing.status === 200, 'port in use: the first instance keeps serving')
  await stopServer(failing)

  // delays
  const slow = await startServer('slow', ['--delay-ms', '150', '--chunk-delay-ms', '80'])
  const t0 = Date.now()
  await send(slow.port, 'POST', '/v1/chat/completions', { body: { messages: [] } })
  const plainMs = Date.now() - t0
  const t1 = Date.now()
  await send(slow.port, 'POST', '/v1/chat/completions', { body: { stream: true, messages: [] } })
  const streamMs = Date.now() - t1
  assert(plainMs >= 140, 'delay-ms: a reply waits at least the delay')
  assert(streamMs >= 150 + 80 * 10, 'chunk-delay-ms: a stream waits between its chunks')
  await stopServer(slow)

  // --reply-bytes and --chunk-bytes
  const sized = await startServer('sized', ['--reply-bytes', '20480', '--chunk-bytes', '32'])
  const sizedSse = await send(sized.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: [{ role: 'user', content: 'hi' }] } })
  const sizedPieces = dataEvents(sizedSse.body).map((e) => e.choices[0].delta.content).filter((c) => c !== undefined)
  const sizedText = sizedPieces.join('')
  assert(Buffer.byteLength(sizedText) === 20480 && sizedText.startsWith('[mock-reply] ') && /^[\x20-\x7e\n]+$/.test(sizedText), 'reply-bytes: the joined SSE content is exactly 20480 printable ASCII bytes and starts with the reply marker')
  assert((sizedText.match(/\n\n/g) ?? []).length >= 30 && !sizedText.includes('\n\n\n'), 'reply-bytes: a blank line separates paragraphs about every 600 bytes')
  const sizedJson = await send(sized.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: [{ role: 'user', content: 'hi' }] } })
  assert(JSON.parse(sizedJson.body).choices[0].message.content === sizedText, 'reply-bytes: JSON mode answers the same text as the stream')
  assert(sizedPieces.length === Math.ceil(20480 / 32) && sizedPieces.every((c) => Buffer.byteLength(c) === 32), 'chunk-bytes: 640 content events of 32 bytes each')
  let sizedMidLine = 0
  let sizedSeen = ''
  for (const c of sizedSse.chunks) { sizedSeen += c; if (!sizedSeen.endsWith('\n')) sizedMidLine++ }
  assert(sizedMidLine > 0 && parseLikeApp(sizedSse.body).text === sizedText, 'chunk-bytes: a data line is still split across two writes and the app rule reads the same text')
  await stopServer(sized)
  const oddSized = await startServer('odd-sized', ['--reply-bytes', '100', '--chunk-bytes', '32'])
  const oddSse = await send(oddSized.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: [] } })
  const oddPieces = dataEvents(oddSse.body).map((e) => e.choices[0].delta.content).filter((c) => c !== undefined)
  assert(oddPieces.length === 4 && oddPieces.slice(0, 3).every((c) => c.length === 32) && oddPieces[3].length === 4 && oddPieces.join('').startsWith('[mock-reply] '), 'chunk-bytes: the last piece holds the remainder (32, 32, 32, 4)')
  await stopServer(oddSized)
  const chunkOnly = await startServer('chunk-only', ['--chunk-bytes', '10'])
  const chunkOnlySse = await send(chunkOnly.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: [] } })
  const chunkOnlyPieces = dataEvents(chunkOnlySse.body).map((e) => e.choices[0].delta.content).filter((c) => c !== undefined)
  assert(chunkOnlyPieces.length > 2 && chunkOnlyPieces.slice(0, -1).every((c) => c.length === 10) && chunkOnlyPieces.join('').startsWith('[mock-reply] Hello'), 'chunk-bytes: without --reply-bytes the canned reply is cut into 10-byte pieces')
  await stopServer(chunkOnly)
  const badReply = await new Promise((resolve) => {
    const child = spawn(process.execPath, [serverPath, '--port', '0', '--reply-bytes', '5'], { stdio: ['ignore', 'pipe', 'pipe'] })
    children.push(child)
    const timer = setTimeout(() => { child.kill(); resolve('timeout') }, 5000)
    child.on('exit', (code) => { clearTimeout(timer); resolve(code) })
  })
  assert(badReply === 1, 'reply-bytes: a size below the marker length is refused with exit 1')

  // With neither flag the output equals the base mock's, byte for byte. The digests are sha256 of the whole response body of the
  // first four chat requests (seed 0 and seed 2), captured from the mock as it stood before --reply-bytes and --chunk-bytes existed.
  const sha256 = (text) => createHash('sha256').update(text).digest('hex')
  const baseDigests = {
    'stream-seed0': ['7d700f3d86f4c44fb94b1a0e8838c4c868d2c2d8e35e0d2362a2584122a9fa81', '1e622690d58c5e33f9e05dfad844a3da55cadbfa4f703c667293846815e7f6bb', '44caf90dff00f1e4796c5dab1a02ec55f2c4ea9c530fc413422db7a37216bef9', '680a368d28d1bfd20c0951d2aa0e383dac6f92132364fcb77b3913e3252d6f12'],
    'json-seed0': ['0c334e903a1505999600a9bbb022f400b0e83d7d9cec3c353f8277692031f7a5', '6da6a943148a3d5012c9c37966c5e0de7561fb65ae43f9a355ab38c52bf05036', '525665f316f7c02fd510d38d03923384215c3ebcf83bb846f70f087001a31f14', 'b96ca7a1f53a56ee724d4cde9ca76b3b2d9bc354e83e2f1804bfdb33ab511869'],
    'stream-seed2': ['0ef059dd59cd60f206780b2224e7c6859070a5c23ec2755197c35e9293c3ff4b', '578dd82450f3f7ba5006366c3692fe44109452b2d59d11797e4123a8098d9638', '6a8a0199d41e19c05b10829881b4b8430005bae21c333768704726ac823ad3f2', 'be9ebbf75f0fe0c7723f0b41c3974f93a0196ce6782fc5143f0030247626ba7a'],
    'json-seed2': ['85a06a64d0737837a137ed1076b3bfb38e3e7a6a7a88f5f32ebb84512e83d667', '26bb883daae68057d9fc6bf516a6c7e57856a2049f7e973b5aae9d5957a0335c', '28aa4b3cfb159f50b9409cdbb1bef2bf765e7c181dd5ec147b8e6ab82aaee7e8', '533476104b0be15f9eb667b257c4fc3af6fe6eb4443f0682a33ef74eda2b8939'],
  }
  for (const [name, expected] of Object.entries(baseDigests)) {
    const identity = await startServer('identity-' + name, name.endsWith('seed2') ? ['--seed', '2'] : [])
    const got = []
    for (let i = 0; i < 4; i++) got.push(sha256((await send(identity.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: name.startsWith('stream'), messages: [{ role: 'user', content: 'hi' }] } })).body))
    assert(got.join() === expected.join(), 'default identity: ' + name + ' response bodies equal the base mock byte for byte')
    await stopServer(identity)
  }

  // --tool-call: one tool call for an offered function, prose once a tool result is in the conversation or the function is not offered.
  const toolServer = await startServer('toolcall', ['--tool-call', 'my_script', '--tool-args', '{"n":3}'])
  const toolOffered = [{ type: 'function', function: { name: 'my_script', parameters: { type: 'object', properties: {} } } }]
  const toolUser = [{ role: 'user', content: 'hi' }]
  const toolAsked = await send(toolServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: toolUser, tools: toolOffered } })
  const askedChoice = JSON.parse(toolAsked.body).choices[0]
  assert(askedChoice.finish_reason === 'tool_calls' && askedChoice.message.tool_calls[0].function.name === 'my_script' && askedChoice.message.tool_calls[0].function.arguments === '{"n":3}', 'tool-call: an offered function gets one tool call with the given arguments (JSON)')
  const toolStream = await send(toolServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: toolUser, tools: toolOffered } })
  const toolDeltas = dataEvents(toolStream.body).map((e) => e.choices[0]).filter((c) => c.delta && c.delta.tool_calls)
  assert(toolDeltas.length === 2 && toolDeltas[0].delta.tool_calls[0].function.name === 'my_script' && toolDeltas[1].delta.tool_calls[0].function.arguments === '{"n":3}' && toolStream.body.includes('"finish_reason":"tool_calls"') && toolStream.body.endsWith('data: [DONE]\n\n'), 'tool-call: the stream carries the name, then the arguments, then finish_reason tool_calls')
  const afterResult = await send(toolServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: [...toolUser, { role: 'assistant', content: null, tool_calls: [] }, { role: 'tool', content: 'ok' }], tools: toolOffered } })
  assert(JSON.parse(afterResult.body).choices[0].message.content.startsWith('[mock-reply]'), 'tool-call: a conversation that already holds the tool result gets prose, so the loop ends')
  const notOffered = await send(toolServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: toolUser, tools: [{ type: 'function', function: { name: 'other' } }] } })
  assert(JSON.parse(notOffered.body).choices[0].message.content.startsWith('[mock-reply]'), 'tool-call: a request that does not offer the function gets prose')
  const toolLog = await waitForLog(toolServer, (lines) => lines.filter((l) => l.event === 'request').length >= 4)
  const toolEntries = toolLog.filter((l) => l.path === '/v1/chat/completions')
  assert(toolEntries[0].toolCall === true && toolEntries[0].toolOffered === true && toolEntries[2].toolCall === undefined && toolEntries[3].toolOffered === false, 'tool-call: the log marks each request with toolCall and toolOffered')
  const toolKeys = new Set(toolEntries.flatMap((l) => Object.keys(l)))
  assert([...toolKeys].every((k) => ['t', 'event', 'method', 'path', 'stream', 'auth', 'bodyBytes', 'messages', 'status', 'toolOffered', 'toolCall'].includes(k)), 'tool-call: a log entry holds only the known keys, never the function name or arguments')
  await stopServer(toolServer)
  let badToolArgs = null
  await new Promise((resolve) => { const c = spawn(process.execPath, [serverPath, '--port', '0', '--tool-call', 'x', '--tool-args', '[1]'], { stdio: 'ignore' }); c.on('exit', (code) => { badToolArgs = code; resolve() }) })
  assert(badToolArgs === 1, 'tool-call: --tool-args that is not a JSON object is refused with exit 1')

  // --drop-after-bytes: the connection is cut after N body bytes; --fail-delay-ms: the failure answer waits.
  const dropServer = await startServer('drop', ['--drop-after-bytes', '40', '--fail-every', '3', '--fail-delay-ms', '300'])
  const chatBody = { model: 'x', stream: false, messages: [{ role: 'user', content: 'hi' }] }
  const dropped = await send(dropServer.port, 'POST', '/v1/chat/completions', { body: chatBody }).then((r) => ({ ok: true, r }), (e) => ({ ok: false, e }))
  assert(!dropped.ok && /aborted|reset|closed|socket/i.test(String(dropped.e && (dropped.e.message || dropped.e.code))), 'drop: a non-streamed reply that announces its full length ends in a client error')
  const rawStream = await new Promise((resolve) => {
    const socket = connect(dropServer.port, '127.0.0.1')
    const body = JSON.stringify({ model: 'x', stream: true, messages: [{ role: 'user', content: 'hi' }] })
    let received = Buffer.alloc(0)
    let closed = false
    socket.on('data', (d) => { received = Buffer.concat([received, d]) })
    socket.on('error', () => {})
    socket.on('close', () => { closed = true; resolve({ received, closed }) })
    socket.write('POST /v1/chat/completions HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body)
    setTimeout(() => resolve({ received, closed }), 3000)
  })
  const streamText = rawStream.received.toString('utf8')
  const afterHeaders = streamText.slice(streamText.indexOf('\r\n\r\n') + 4)
  assert(rawStream.closed && !streamText.includes('[DONE]') && Buffer.byteLength(afterHeaders) > 0, 'drop: a streamed reply is cut mid-body (socket closed, no [DONE])')
  const dropLog = await waitForLog(dropServer, (lines) => lines.filter((l) => l.event === 'drop').length >= 2)
  const drops = dropLog.filter((l) => l.event === 'drop')
  assert(drops.length === 2 && drops.every((l) => l.afterBytes === 40) && Object.keys(drops[0]).sort().join() === 'afterBytes,event,t', 'drop: each cut writes one text-free drop log line')
  const startedAt = Date.now()
  const failed = await send(dropServer.port, 'POST', '/v1/chat/completions', { body: chatBody }).then((r) => r, () => null)
  assert(failed !== null && failed.status === 500 && Date.now() - startedAt >= 280, 'fail-delay-ms: the failure answer arrives after the extra delay and is not cut')
  await stopServer(dropServer)
  const noDrop = await startServer('nodrop', ['--fail-every', '1'])
  const quickFail = Date.now()
  const quick = await send(noDrop.port, 'POST', '/v1/chat/completions', { body: chatBody })
  assert(quick.status === 500 && Date.now() - quickFail < 250, 'fail-delay-ms: without the flag the failure answers at once')
  await stopServer(noDrop)
  let badDrop = null
  await new Promise((resolve) => { const c = spawn(process.execPath, [serverPath, '--port', '0', '--drop-after-bytes', '0'], { stdio: 'ignore' }); c.on('exit', (code) => { badDrop = code; resolve() }) })
  assert(badDrop === 1, 'drop: --drop-after-bytes 0 is refused with exit 1')
  // --usage-tokens: every reply reports the given usage; --non-ascii-header: a Latin-1 header byte on every non-preflight response.
  const usageServer = await startServer('usage', ['--usage-tokens', '900', '--non-ascii-header', '--tool-call', 'my_script'])
  const usageUser = [{ role: 'user', content: 'hi' }]
  const usagePlain = await send(usageServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: usageUser } })
  const plainUsage = JSON.parse(usagePlain.body).usage
  assert(plainUsage.prompt_tokens === 900 && plainUsage.completion_tokens === 1 && plainUsage.total_tokens === 901, 'usage-tokens: a non-streamed reply reports prompt 900, completion 1, total 901')
  const usageTool = await send(usageServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: false, messages: usageUser, tools: [{ type: 'function', function: { name: 'my_script' } }] } })
  assert(JSON.parse(usageTool.body).choices[0].finish_reason === 'tool_calls' && JSON.parse(usageTool.body).usage.total_tokens === 901, 'usage-tokens: a tool-call reply reports the same usage')
  const usageStream = await send(usageServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: usageUser } })
  const usageEvents = dataEvents(usageStream.body)
  const lastEvent = usageEvents[usageEvents.length - 1]
  assert(lastEvent.choices.length === 0 && lastEvent.usage.total_tokens === 901 && usageStream.body.endsWith('data: [DONE]\n\n') && usageEvents.filter((e) => e.usage).length === 1, 'usage-tokens: a streamed reply ends with one empty-choices usage chunk before [DONE]')
  const usageToolStream = await send(usageServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: usageUser, tools: [{ type: 'function', function: { name: 'my_script' } }] } })
  const toolStreamEvents = dataEvents(usageToolStream.body)
  assert(toolStreamEvents[toolStreamEvents.length - 1].usage.total_tokens === 901 && usageToolStream.body.includes('"finish_reason":"tool_calls"'), 'usage-tokens: a streamed tool call also reports usage')
  const rawHeaders = await new Promise((resolve) => {
    const socket = connect(usageServer.port, '127.0.0.1')
    const chunks = []
    socket.on('data', (d) => chunks.push(d))
    socket.on('error', () => {})
    socket.on('close', () => resolve(Buffer.concat(chunks)))
    socket.write('GET /__ping HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')
  })
  assert(rawHeaders.includes(Buffer.from([0x58, 0x2d, 0x4d, 0x6f, 0x63, 0x6b, 0x2d, 0x4c, 0x61, 0x74, 0x69, 0x6e, 0x31, 0x3a, 0x20, 0x63, 0x61, 0x66, 0xe9])), 'non-ascii-header: the header X-Mock-Latin1 carries the single byte 0xE9')
  const rawText = rawHeaders.toString('latin1')
  assert(rawText.includes('X-Mock-Latin1') && !rawHeaders.includes(Buffer.from([0xc3, 0xa9])), 'non-ascii-header: the byte is not UTF-8 encoded')
  const preflight = await send(usageServer.port, 'OPTIONS', '/v1/chat/completions', {})
  assert(preflight.status === 204 && preflight.headers['x-mock-latin1'] === undefined, 'non-ascii-header: a preflight does not carry it')
  await stopServer(usageServer)
  const defaultsServer = await startServer('nousage')
  const defaultsReply = await send(defaultsServer.port, 'POST', '/v1/chat/completions', { body: { model: 'x', stream: true, messages: usageUser } })
  const defaultsPing = await send(defaultsServer.port, 'GET', '/__ping')
  assert(dataEvents(defaultsReply.body).every((e) => e.usage === undefined) && defaultsPing.headers['x-mock-latin1'] === undefined, 'usage-tokens and non-ascii-header: without the flags neither the usage chunk nor the header appears')
  await stopServer(defaultsServer)
  let badUsage = null
  await new Promise((resolve) => { const c = spawn(process.execPath, [serverPath, '--port', '0', '--usage-tokens', '0'], { stdio: 'ignore' }); c.on('exit', (code) => { badUsage = code; resolve() }) })
  assert(badUsage === 1, 'usage-tokens: 0 is refused with exit 1')

  // SIGINT shutdown cannot be delivered to a child on Windows (the child is terminated at once), so it is only asserted elsewhere.
  if (process.platform !== 'win32') {
    const sig = await startServer('sig')
    const exited = new Promise((resolve) => { sig.child.removeAllListeners('exit'); sig.child.on('exit', (code) => resolve(code)) })
    sig.child.kill('SIGINT')
    const code = await Promise.race([exited, sleep(4000).then(() => 'timeout')])
    assert(code === 0 && !existsSync(sig.pidPath), 'sigint: the server exits 0 and removes its pid file')
  } else {
    console.log('SKIP sigint: Windows cannot deliver SIGINT to a child process')
  }
} catch (error) {
  console.log('FAIL test run threw: ' + (error && error.stack ? error.stack : error))
  failures++
} finally {
  for (const c of children) { if (c.exitCode === null) { try { c.kill() } catch { /* already gone */ } } }
  await sleep(200)
  rmSync(work, { recursive: true, force: true })
}
if (failures > 0) { console.log('FAILED: ' + failures); process.exit(1) }
console.log('ALL PASSED')
process.exit(0)
