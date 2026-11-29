// Offline stand-in for the judge endpoint, for plumbing and fallback checks only (#986). It listens on loopback, reads
// the gold flags the harness puts in the x-bench-gold header (a real request never carries them), and answers with
// scores that are right with probability `accuracy`. That accuracy is an ASSUMPTION of the run, not a measurement of any
// model: a number from this mock says what the pipeline does when a judge is that good, nothing about a real judge.
import http from 'node:http'
import { mulberry32 } from './dataset.mjs'

/** mode: ok | slow (waits `slowMs`, longer than the client timeout) | garbage (not JSON) | http500 | short (one answer is a refusal). */
export function startMock({ mode = 'ok', delayMs = 0, slowMs = 5000, accuracy = 0.9, seed = 1 } = {}) {
  const rnd = mulberry32(seed)
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const reply = () => {
        let n = 0
        try { n = Object.keys(JSON.parse(body).questions).length } catch { /* leave 0 */ }
        const gold = String(req.headers['x-bench-gold'] ?? '').split(',').map((x) => x === '1')
        if (mode === 'http500') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"mock"}'); return }
        if (mode === 'garbage') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('I think passage 2 is best.'); return }
        const answers = {}
        for (let i = 0; i < n; i++) {
          const score = rnd() < accuracy ? (gold[i] ? 3 : 0) : Math.floor(rnd() * 4)
          answers[`p${i + 1}`] = { type: 'score', score, confidence: 0.9 }
        }
        // short: one question comes back refused (the provider's per-question refusal), so the call must fail closed.
        if (mode === 'short') answers[`p${n}`] = { type: 'refusal' }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'mock', model: 'mock', provider: 'mock', answers, usage: { input_tokens: 60 * n + 120, output_tokens: 0, cost: 0 } }))
      }
      setTimeout(reply, mode === 'slow' ? slowMs : delayMs)
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/api/alpha/decisions`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()) }) })))
}
