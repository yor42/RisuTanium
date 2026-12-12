// node mock-openai.mjs [--port <n>] [--delay-ms <n>] [--chunk-delay-ms <n>] [--fail-every <n>] [--seed <n>] [--log <path>] [--pid-file <path>]
//                      [--reply-bytes <n>] [--chunk-bytes <n>] [--tool-call <name> [--tool-args <json object>]]
//                      [--drop-after-bytes <n>] [--fail-delay-ms <n>] [--usage-tokens <n>] [--non-ascii-header]
// --usage-tokens N (N >= 1) makes every chat reply report usage: prompt_tokens N, completion_tokens 1, total_tokens N + 1. A streamed
// reply carries it in one extra final chunk with empty choices (the include_usage shape) before [DONE]; without the flag the usage
// field and the stream stay as they were.
// --non-ascii-header adds the header X-Mock-Latin1 with the value caf plus the single byte 0xE9 (not valid UTF-8) to every response
// that is not a preflight, so a client's header decoding can be checked.
// --drop-after-bytes N (N >= 1) cuts the connection after N bytes of a chat reply body (streamed or not; a non-streamed reply still
// announces its full Content-Length, so the client sees a truncated body) and logs a drop line. A failure answer is not cut.
// --fail-delay-ms N waits N ms more before a --fail-every failure answer, on top of --delay-ms, so a client can be hidden before the failure arrives.
// --tool-call NAME answers a request that offers a function named NAME, and whose last message is not a tool result, with one
// tool call of that name and the --tool-args object (default {}); every other request gets the canned prose, so the next turn after
// the tool result is a plain reply and the loop ends. A request that does not offer NAME gets prose too and is logged toolOffered:false.
// A canned OpenAI-style chat endpoint for synthetic-device checks. Node built-ins only; bound to 127.0.0.1.
// --reply-bytes N (N >= 12) answers every request with the same deterministic ASCII prose of exactly N bytes that starts with
// REPLY_MARKER, with a blank line about every 600 bytes; --seed picks the first word. --chunk-bytes N splits the streamed content
// into N-byte pieces instead of words. Neither flag changes any byte of the default output.
// Endpoints: POST /v1/chat/completions (JSON, or SSE when the body has stream:true), GET /v1/models, GET /__ping,
// OPTIONS preflight on any path. Every other method and path pair answers 404.
// Invariants:
// - Every reply is canned ASCII and contains REPLY_MARKER, so a DOM check can find it without reading user data.
// - The log is JSON lines and never holds body text, header values or query strings; the Authorization header is only
//   reported as present or absent.
// - Garbage bytes on a socket are logged as a client-error line and never stop the server.
// - Exit codes: 0 after SIGINT or SIGTERM, 1 when the port is taken or the arguments are wrong.
import { createServer } from 'node:http'
import { appendFileSync, writeFileSync, rmSync } from 'node:fs'

const REPLY_MARKER = '[mock-reply]'
const MAX_BODY_BYTES = 32 * 1024 * 1024
const CANNED = [
  'Hello from the mock endpoint. This reply is canned text for a device check.',
  'The mock endpoint answers every message with fixed text, so a run never needs a real model.',
  'Nothing here depends on the request text. Only the reply marker identifies this answer.',
  'A short canned answer follows. It has several words so a stream arrives in several chunks.'
]
// The sized reply is built from these words; the scene fixture's script patterns (make-chat-scene-fixture.mjs) match the first ten.
const SIZED_WORDS = ['amber', 'birch', 'cedar', 'dune', 'elm', 'fern', 'glen', 'heath', 'iris', 'juniper', 'kelp', 'larch', 'moss', 'nettle', 'oak', 'pine']
const SIZED_PARAGRAPH_BYTES = 600

function usage(text) {
  console.error(text)
  console.error('usage: node mock-openai.mjs [--port <n>] [--delay-ms <n>] [--chunk-delay-ms <n>] [--fail-every <n>] [--seed <n>] [--log <path>] [--pid-file <path>] [--reply-bytes <n>] [--chunk-bytes <n>] [--tool-call <name> [--tool-args <json object>]] [--drop-after-bytes <n>] [--fail-delay-ms <n>] [--usage-tokens <n>] [--non-ascii-header]')
  process.exit(1)
}

function isJsonObject(text) {
  try {
    const parsed = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
  } catch {
    return false
  }
}

const options = { port: 6250, delayMs: 0, chunkDelayMs: 0, failEvery: 0, seed: 0, log: null, pidFile: null, replyBytes: 0, chunkBytes: 0, toolCall: null, toolArgs: '{}', dropAfterBytes: 0, failDelayMs: 0, usageTokens: 0, nonAsciiHeader: false }
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  const name = argv[i]
  if (name === '--non-ascii-header') { options.nonAsciiHeader = true; continue }
  const value = argv[++i]
  const number = Number(value)
  const wholeNumber = value !== undefined && Number.isInteger(number) && number >= 0
  if (name === '--port' && wholeNumber && number <= 65535) options.port = number
  else if (name === '--delay-ms' && wholeNumber) options.delayMs = number
  else if (name === '--chunk-delay-ms' && wholeNumber) options.chunkDelayMs = number
  else if (name === '--fail-every' && wholeNumber) options.failEvery = number
  else if (name === '--seed' && wholeNumber) options.seed = number
  else if (name === '--reply-bytes' && wholeNumber && number >= REPLY_MARKER.length) options.replyBytes = number
  else if (name === '--chunk-bytes' && wholeNumber && number >= 1) options.chunkBytes = number
  else if (name === '--drop-after-bytes' && wholeNumber && number >= 1) options.dropAfterBytes = number
  else if (name === '--fail-delay-ms' && wholeNumber) options.failDelayMs = number
  else if (name === '--usage-tokens' && wholeNumber && number >= 1) options.usageTokens = number
  else if (name === '--tool-call' && value && /^[A-Za-z0-9_-]{1,64}$/.test(value)) options.toolCall = value
  else if (name === '--tool-args' && value && isJsonObject(value)) options.toolArgs = value
  else if (name === '--log' && value) options.log = value
  else if (name === '--pid-file' && value) options.pidFile = value
  else usage('bad argument ' + name + (value === undefined ? '' : ' ' + value))
}

// Exactly replyBytes ASCII bytes (the text is ASCII, so characters and bytes are the same), the same for every request.
function sizedReply(bytes) {
  let text = REPLY_MARKER
  let sinceBreak = text.length
  for (let i = options.seed; text.length < bytes; i++) {
    const word = SIZED_WORDS[i % SIZED_WORDS.length]
    if (sinceBreak >= SIZED_PARAGRAPH_BYTES) { text += '\n\n' + word; sinceBreak = word.length } else { text += ' ' + word; sinceBreak += 1 + word.length }
  }
  return text.slice(0, bytes)
}
const SIZED_REPLY = options.replyBytes > 0 ? sizedReply(options.replyBytes) : null

function log(entry) {
  if (!options.log) return
  try {
    appendFileSync(options.log, JSON.stringify({ t: new Date().toISOString(), ...entry }) + '\n')
  } catch {
    // A full disk or a removed folder must not take the endpoint down.
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let chatCount = 0

function replyFor(index) {
  if (SIZED_REPLY !== null) return SIZED_REPLY
  return REPLY_MARKER + ' ' + CANNED[(options.seed + index) % CANNED.length]
}

// The streamed content pieces: N-byte slices with --chunk-bytes, otherwise one piece per word (the default).
function contentPieces(text) {
  if (options.chunkBytes > 0) {
    const pieces = []
    for (let at = 0; at < text.length; at += options.chunkBytes) pieces.push(text.slice(at, at + options.chunkBytes))
    return pieces
  }
  const words = text.split(' ')
  return words.map((word, position) => word + (position < words.length - 1 ? ' ' : ''))
}

function corsHeaders(request) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  }
  if (request.method === 'OPTIONS') {
    // A browser treats * as no authorization grant, so a preflight names the headers it was asked about.
    headers['Access-Control-Allow-Headers'] = request.headers['access-control-request-headers'] || 'authorization, content-type'
    if (request.headers['access-control-request-private-network']) headers['Access-Control-Allow-Private-Network'] = 'true'
  }
  // Node writes a character up to U+00FF as one byte, so this value holds the byte 0xE9, which is not valid UTF-8.
  if (options.nonAsciiHeader && request.method !== 'OPTIONS') headers['X-Mock-Latin1'] = 'caf' + String.fromCharCode(0xe9)
  return headers
}

function readBody(request) {
  return new Promise((resolve) => {
    const parts = []
    let size = 0
    let tooLarge = false
    request.on('data', (part) => {
      size += part.length
      if (size > MAX_BODY_BYTES) tooLarge = true
      else parts.push(part)
    })
    request.on('end', () => resolve({ bytes: size, tooLarge, text: tooLarge ? '' : Buffer.concat(parts).toString('utf8') }))
    request.on('error', () => resolve({ bytes: size, tooLarge, text: '' }))
  })
}

function sendJson(request, response, status, value, entry) {
  const text = JSON.stringify(value)
  log({ event: 'request', ...entry, status })
  response.writeHead(status, { ...corsHeaders(request), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) })
  // A Buffer body keeps Node from joining the head and the body into one UTF-8 string, which would turn the Latin-1 byte of
  // --non-ascii-header into two bytes.
  response.end(Buffer.from(text))
}

// A tool call is due when --tool-call names a function the request offers and the conversation has not yet returned a tool result.
function wantsToolCall(parsed) {
  if (options.toolCall === null || !parsed || !Array.isArray(parsed.tools) || !Array.isArray(parsed.messages)) return false
  const offered = parsed.tools.some((tool) => tool && ((tool.function && tool.function.name) === options.toolCall || tool.name === options.toolCall))
  const last = parsed.messages[parsed.messages.length - 1]
  return offered && !(last && last.role === 'tool')
}

// The reported usage of a reply, or null without --usage-tokens.
function reportedUsage() {
  if (options.usageTokens <= 0) return null
  return { prompt_tokens: options.usageTokens, completion_tokens: 1, total_tokens: options.usageTokens + 1 }
}

function sseEvents(index, toolCall) {
  const base = { id: 'mock-' + index, object: 'chat.completion.chunk', created: 0, model: 'mock-model' }
  const events = [{ ...base, choices: [{ index: 0, delta: { role: 'assistant' } }] }]
  if (toolCall) {
    const id = 'call_mock' + index
    events.push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name: options.toolCall, arguments: '' } }] } }] })
    events.push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: options.toolArgs } }] } }] })
    events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })
    if (reportedUsage()) events.push({ ...base, choices: [], usage: reportedUsage() })
    return events
  }
  for (const piece of contentPieces(replyFor(index))) {
    events.push({ ...base, choices: [{ index: 0, delta: { content: piece } }] })
  }
  events.push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
  if (reportedUsage()) events.push({ ...base, choices: [], usage: reportedUsage() })
  return events
}

async function streamReply(request, response, index, entry, toolCall) {
  log({ event: 'request', ...entry, status: 200 })
  response.writeHead(200, { ...corsHeaders(request), 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  const events = sseEvents(index, toolCall)
  let sent = 0
  const write = (piece) => {
    // Returns false once the drop point is reached: the bytes up to it go out, then the socket is destroyed.
    if (options.dropAfterBytes > 0 && sent + Buffer.byteLength(piece) >= options.dropAfterBytes) {
      dropConnection(response, Buffer.from(piece).subarray(0, options.dropAfterBytes - sent))
      return false
    }
    sent += Buffer.byteLength(piece)
    response.write(piece)
    return true
  }
  for (let i = 0; i < events.length; i++) {
    const line = 'data: ' + JSON.stringify(events[i]) + '\n\n'
    if (i === 2) {
      // One data line arrives in two writes, so a client has to buffer across chunk boundaries.
      const cut = Math.floor(line.length / 2)
      if (!write(line.slice(0, cut))) return
      await sleep(Math.max(options.chunkDelayMs, 5))
      if (!write(line.slice(cut))) return
    } else if (!write(line)) {
      return
    }
    if (response.destroyed) return
    await sleep(Math.max(options.chunkDelayMs, 1))
  }
  if (write('data: [DONE]\n\n')) response.end()
}

// Writes the last bytes, then destroys the socket once they are flushed, so the client receives them before the reset.
function dropConnection(response, lastBytes) {
  log({ event: 'drop', afterBytes: options.dropAfterBytes })
  response.write(lastBytes, () => response.socket.destroy())
}

// A non-streamed reply that announces its whole length and delivers only dropAfterBytes of it.
function sendJsonOrDrop(request, response, status, value, entry) {
  const text = JSON.stringify(value)
  // A body no longer than the drop point is delivered whole, like a streamed reply that ends first.
  if (options.dropAfterBytes <= 0 || Buffer.byteLength(text) <= options.dropAfterBytes) { sendJson(request, response, status, value, entry); return }
  log({ event: 'request', ...entry, status })
  response.writeHead(status, { ...corsHeaders(request), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) })
  dropConnection(response, Buffer.from(text).subarray(0, options.dropAfterBytes))
}

async function handle(request, response) {
  const url = new URL(request.url, 'http://127.0.0.1')
  const path = url.pathname
  const hasAuth = request.headers.authorization !== undefined
  const entry = { method: request.method, path, stream: false, auth: hasAuth, bodyBytes: 0, messages: null }

  if (request.method === 'OPTIONS') {
    log({ event: 'request', ...entry, status: 204 })
    response.writeHead(204, { ...corsHeaders(request), 'Content-Length': 0 })
    response.end()
    return
  }

  const body = await readBody(request)
  entry.bodyBytes = body.bytes
  if (options.delayMs > 0) await sleep(options.delayMs)

  if (request.method === 'GET' && path === '/__ping') {
    sendJson(request, response, 200, { ok: true, mock: 'openai' }, entry)
    return
  }
  if (request.method === 'GET' && path === '/v1/models') {
    sendJson(request, response, 200, { object: 'list', data: [{ id: 'mock-model', object: 'model', owned_by: 'mock' }] }, entry)
    return
  }
  if (request.method === 'POST' && path === '/v1/chat/completions') {
    if (body.tooLarge) {
      sendJson(request, response, 413, { error: { message: 'body too large' } }, entry)
      return
    }
    let parsed = null
    try { parsed = JSON.parse(body.text) } catch { parsed = null }
    if (parsed && typeof parsed === 'object') {
      entry.stream = parsed.stream === true
      if (Array.isArray(parsed.messages)) entry.messages = parsed.messages.length
      if (options.toolCall !== null) entry.toolOffered = Array.isArray(parsed.tools) && parsed.tools.some((tool) => tool && ((tool.function && tool.function.name) === options.toolCall || tool.name === options.toolCall))
    }
    const index = chatCount++
    if (options.failEvery > 0 && (index + 1) % options.failEvery === 0) {
      if (options.failDelayMs > 0) await sleep(options.failDelayMs)
      sendJson(request, response, 500, { error: { message: 'mock failure', type: 'mock_error' } }, entry)
      return
    }
    const toolCall = wantsToolCall(parsed)
    if (toolCall) entry.toolCall = true
    if (entry.stream) {
      await streamReply(request, response, index, entry, toolCall)
      return
    }
    if (toolCall) {
      sendJsonOrDrop(request, response, 200, {
        id: 'mock-' + index,
        object: 'chat.completion',
        created: 0,
        model: 'mock-model',
        choices: [{ index: 0, message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_mock' + index, type: 'function', function: { name: options.toolCall, arguments: options.toolArgs } }] }, finish_reason: 'tool_calls' }],
        usage: reportedUsage() ?? { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
      }, entry)
      return
    }
    const content = replyFor(index)
    sendJsonOrDrop(request, response, 200, {
      id: 'mock-' + index,
      object: 'chat.completion',
      created: 0,
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: reportedUsage() ?? { prompt_tokens: 1, completion_tokens: content.split(' ').length, total_tokens: 1 + content.split(' ').length }
    }, entry)
    return
  }
  sendJson(request, response, 404, { error: { message: 'not found' } }, entry)
}

const server = createServer((request, response) => {
  handle(request, response).catch(() => {
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
})

server.on('connection', (socket) => {
  log({ event: 'connect' })
  // A reset socket must not become an uncaught exception.
  socket.on('error', () => {})
})
// Bytes that are not a valid request (a TLS handshake, the phone probe's x, a client that hung up mid-line) land here.
server.on('clientError', (error, socket) => {
  log({ event: 'client-error', code: error && error.code ? String(error.code) : 'parse-error', bytes: socket.bytesRead })
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  else socket.destroy()
})

server.on('error', (error) => {
  console.error('mock-openai: ' + (error && error.code ? error.code : 'error') + ' on 127.0.0.1:' + options.port + ': ' + (error && error.message))
  process.exit(1)
})

function shutdown() {
  if (options.pidFile) {
    try { rmSync(options.pidFile, { force: true }) } catch { /* the pid file is a convenience */ }
  }
  server.close(() => process.exit(0))
  server.closeAllConnections()
  setTimeout(() => process.exit(0), 2000).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

server.listen(options.port, '127.0.0.1', () => {
  if (options.pidFile) writeFileSync(options.pidFile, String(process.pid))
  console.log('mock-openai listening 127.0.0.1:' + server.address().port + ' pid ' + process.pid)
})
