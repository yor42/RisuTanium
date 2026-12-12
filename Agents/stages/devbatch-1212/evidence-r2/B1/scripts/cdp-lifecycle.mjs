// node cdp-lifecycle.mjs <port> --state frozen|active --out <result.json>
// DV-f3 optional step: one CDP Page.setWebLifecycleState on the page target. Writes { state, answer, error }; exit 0 when the browser answered ok,
// 1 when it refused or the call failed (the row then records NOT RUN with the reason), 2 on usage.
import { writeFileSync } from 'node:fs'
const argv = process.argv.slice(2)
const port = argv[0]; const o = {}
for (let i = 1; i < argv.length; i++) { if (argv[i] === '--state') o.state = argv[++i]; else if (argv[i] === '--out') o.out = argv[++i] }
if (!port || !['frozen', 'active'].includes(o.state) || !o.out) { console.error('usage: node cdp-lifecycle.mjs <port> --state frozen|active --out <file>'); process.exit(2) }
const out = { state: o.state, at: Date.now(), answer: null, error: null }
const done = (code) => { writeFileSync(o.out, JSON.stringify(out)); process.exit(code) }
try {
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(15000) })).json()
  const page = targets.find((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'))
  if (!page) { out.error = 'no page target'; done(1) }
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => { socket.onopen = r; socket.onerror = () => j(new Error('socket error')) })
  const answer = await new Promise((resolve) => {
    const t = setTimeout(() => resolve({ error: 'timeout' }), 15000)
    socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) { clearTimeout(t); resolve(m) } }
    socket.send(JSON.stringify({ id: 1, method: 'Page.setWebLifecycleState', params: { state: o.state } }))
  })
  out.answer = answer.error ? 'error' : 'ok'
  if (answer.error) out.error = typeof answer.error === 'string' ? answer.error : JSON.stringify(answer.error)
  socket.close()
  done(answer.error ? 1 : 0)
} catch (e) { out.error = String(e && e.message || e); done(1) }
