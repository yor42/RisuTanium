// Offline stand-in for the judge endpoint, for plumbing and fallback checks only (#986). It listens on loopback, reads
// the gold flags the harness puts in the x-bench-gold header (a real request never carries them), and answers with
// scores that are right with probability `accuracy`. That accuracy is an ASSUMPTION of the run, not a measurement of any
// model: a number from this mock says what the pipeline does when a judge is that good, nothing about a real judge.
import http from 'node:http'
import { mulberry32 } from './dataset.mjs'

const ERROR_JSON = '{"error":{"code":429,"message":"rate limited"}}'

// A 429 that echoes the key everywhere a provider might: as a key name, straddling offsets 200 and 300 of the body with only
// its first 8 characters before each offset (so a cut there leaves `sk-or-v1`), as a fragment, as its last 16 characters alone
// (early, so a short slice keeps it), and in the Retry-After header straddling offset 40 the same way.
function leakyReply(key) {
  const tail = key.slice(-16)
  let m = ''
  const at = (offset, text) => { m += 'a'.repeat(Math.max(0, offset - 32 - m.length)) + text }
  at(32, tail)
  at(192, key)
  at(292, key)
  at(400, ' sk-or-v1-abcdef123 ')
  at(960, '')
  return { retryAfter: 'a'.repeat(32) + key, body: `{"error":{"code":429,"message":"${m}"},"${key}":1}` }
}

/**
 * mode: ok | slow (waits `slowMs`, longer than the client timeout) | garbage (not JSON) | http500 | short (one answer is a
 * refusal) | http429 (status 429 with `retryAfter` as the header and `body`: 'json' | 'not json' | '') | refuse-all (every
 * answer a refusal) | limit:N (400 for more than N questions) | ok-then-429:N (the first N requests answer, the rest 429) |
 * leaky (a 429 that echoes OPENROUTER_API_KEY). Any other mode answers as ok. `cost` is the reported usage.cost.
 * The returned object counts `requests` and the highest number in flight, `maxInFlight`.
 */
export function startMock({ mode = 'ok', delayMs = 0, slowMs = 5000, accuracy = 0.9, seed = 1, retryAfter, body: errorBody = 'json', cost = 0 } = {}) {
  const rnd = mulberry32(seed)
  const [kind, arg] = String(mode).split(':')
  const argN = Number(arg)
  let requests = 0
  let inFlight = 0
  let maxInFlight = 0
  const server = http.createServer((req, res) => {
    const seen = ++requests
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    res.on('close', () => { inFlight-- })
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const reply = () => {
        let n = 0
        try { n = Object.keys(JSON.parse(body).questions).length } catch { /* leave 0 */ }
        const gold = String(req.headers['x-bench-gold'] ?? '').split(',').map((x) => x === '1')
        const limited = (text, header) => { res.writeHead(429, { 'content-type': 'application/json', ...(header !== undefined ? { 'retry-after': header } : {}) }); res.end(text) }
        if (kind === 'http500') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"mock"}'); return }
        if (kind === 'garbage') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('I think passage 2 is best.'); return }
        if (kind === 'http429' || (kind === 'ok-then-429' && seen > argN)) { limited(errorBody === 'json' ? ERROR_JSON : errorBody, retryAfter); return }
        if (kind === 'leaky') { const l = leakyReply(process.env.OPENROUTER_API_KEY || 'sk-or-v1-unset-unset-unset-unset'); limited(l.body, l.retryAfter); return }
        if (kind === 'limit' && n > argN) { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"error":{"code":400,"message":"too many questions"}}'); return }
        const answers = {}
        for (let i = 0; i < n; i++) {
          if (kind === 'refuse-all') { answers[`p${i + 1}`] = { type: 'refusal' }; continue }
          const score = rnd() < accuracy ? (gold[i] ? 3 : 0) : Math.floor(rnd() * 4)
          answers[`p${i + 1}`] = { type: 'score', score, confidence: 0.9 }
        }
        // short: one question comes back refused (the provider's per-question refusal), so the call must fail closed.
        if (kind === 'short') answers[`p${n}`] = { type: 'refusal' }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'mock', model: 'mock', provider: 'mock', answers, usage: { input_tokens: 60 * n + 120, output_tokens: 0, cost } }))
      }
      setTimeout(reply, kind === 'slow' ? slowMs : delayMs)
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}/api/alpha/decisions`,
    get requests() { return requests },
    get maxInFlight() { return maxInFlight },
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }),
  })))
}
