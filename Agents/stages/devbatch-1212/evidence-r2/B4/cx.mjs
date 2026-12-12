// node cx.mjs <script.mjs> : script default-exports async ({send, ev, sleep, on, touch}) 
import { pathToFileURL } from 'node:url'
const port = 6314
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = targets.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
let id = 0; const pend = new Map(); const handlers = []
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.j(new Error(JSON.stringify(m.error))) : p.r(m.result) } else if (m.method) handlers.forEach(h => h(m)) }
const send = (method, params = {}) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pend.has(i)) { pend.delete(i); j(new Error('timeout ' + method)) } }, 15000) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const on = h => handlers.push(h)
const touch = async (x, y, hold = 60) => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(hold); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
const mod = await import(pathToFileURL(process.argv[2]).href)
try { const out = await mod.default({ send, ev, sleep, on, touch }); if (out !== undefined) console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1)) } catch (e) { console.error('ERR', e.message); process.exitCode = 4 }
ws.close(); setTimeout(() => process.exit(), 100)

