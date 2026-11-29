// Offline stand-in for an OpenAI-compatible endpoint, used only to prove the harness plumbing. It is NOT a model:
// it looks up the harness's own cue sentences. A request with response_format reads the LAST cue it finds (as a
// last-sentences call would); a plain chat request reads the FIRST (as a whole-reply read diluted by an earlier
// emotion would). Numbers produced against it say nothing about real models.
import http from 'node:http'
import { sentenceIndex } from './dataset.mjs'

const idx = sentenceIndex()
const DIM = 64
const slot = (label) => { let h = 0; for (const c of label) h = (h * 31 + c.charCodeAt(0)) % DIM; return h }
const cues = (text) => {
  const out = []
  for (const [s, l] of idx) { const at = text.indexOf(s); if (at !== -1) out.push([at, l]) }
  return out.sort((a, b) => a[0] - b[0]).map((c) => c[1])
}
const toks = (s) => Math.ceil(s.length / 4)

function vec(text) {
  const v = new Array(DIM).fill(0)
  const m = /^emotion:(.+)$/.exec(text)
  if (m) v[slot(m[1])] += 1
  else for (const l of cues(text)) v[slot(l)] += 1
  return v
}

export function startMock() {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const b = JSON.parse(body || '{}')
      const send = (o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
      if (req.url.endsWith('/embeddings')) {
        const inputs = Array.isArray(b.input) ? b.input : [b.input]
        return send({ data: inputs.map((t) => ({ embedding: vec(t) })), usage: { prompt_tokens: inputs.reduce((a, t) => a + toks(t), 0) } })
      }
      if (req.url.endsWith('/chat/completions')) {
        const user = b.messages[b.messages.length - 1].content
        const found = cues(user)
        const constrained = Boolean(b.response_format)
        const label = (constrained ? found[found.length - 1] : found[0]) ?? 'neutral'
        const content = constrained ? JSON.stringify({ emotion: label }) : label
        const inChars = b.messages.reduce((a, m) => a + m.content.length, 0)
        return send({ choices: [{ message: { content } }], usage: { prompt_tokens: Math.ceil(inChars / 4), completion_tokens: toks(content) } })
      }
      if (req.url.endsWith('/decisions')) {
        if (b.model === 'echo/401') return send({ error: `bad credentials: ${req.headers.authorization}` }, 401)
        const found = cues(b.state ?? '')
        const keys = Object.keys(b.questions?.emotion?.criteria ?? {})
        const choice = found[found.length - 1]
        if (!process.env.MOCK_REQUIRE_KEY_SEEN && !req.headers.authorization) return send({ error: 'no key' }, 401)
        const answer = keys.includes(choice) ? { type: 'choice', choice, probabilities: { [choice]: 1 }, confidence: 1 } : { type: 'refusal' }
        return send({ answers: { emotion: answer }, usage: { input_tokens: toks(b.state ?? ''), output_tokens: 0, cost: toks(b.state ?? '') * 4.2e-8 } })
      }
      send({ error: 'not found' }, 404)
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((r) => server.close(r)) })))
}
