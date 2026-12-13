// node attach282.mjs <port> --out <json> [--until 45000] [--profile-from 29000 --profile-to 39000 --profile-out f]
// Attaches to the ORIGINAL page target (no reload) as early as it appears, installs the probe as the first evaluation, holds until page time --until, reads.
import { readFileSync, writeFileSync } from 'node:fs'
const a = process.argv.slice(2); const port = a[0]; const o = {}
for (let i = 1; i < a.length; i += 2) o[a[i]] = a[i + 1]
const until = Number(o['--until'] || 45000)
const pf = o['--profile-from'] ? Number(o['--profile-from']) : null, pt = Number(o['--profile-to'] || 0)
const probe = readFileSync(new URL('./probe282.js', import.meta.url), 'utf8')
const read = readFileSync(new URL('./read282.js', import.meta.url), 'utf8')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const hard = setTimeout(() => { console.error('hard timeout'); process.exit(3) }, until + 60000)
let target = null; const tAttach0 = Date.now()
for (let k = 0; k < 2400 && !target; k++) {
  try { const r = await fetch(`http://127.0.0.1:${port}/json`); const l = await r.json(); target = l.find(t => t.type === 'page' && /tauri\.localhost|^https?:\/\//.test(t.url) && t.webSocketDebuggerUrl) } catch {}
  if (!target) await sleep(25)
}
if (!target) { console.error('no page target'); process.exit(2) }
const ws = new WebSocket(target.webSocketDebuggerUrl); let id = 0; const pend = new Map()
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id) } }
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value }
const attachHostMs = Date.now() - tAttach0
const inst = await ev(probe)
const nowAtInstall = await ev('Math.round(performance.now())')
const out = { port, targetUrl: target.url.slice(0, 60), attachHostMsAfterScriptStart: attachHostMs, inst, nowAtInstall }
let profiled = false
for (;;) {
  const n = await ev('Math.round(performance.now())')
  if (pf !== null && !profiled && n >= pf) { await send('Profiler.enable'); await send('Profiler.setSamplingInterval', { interval: 1000 }); await send('Profiler.start'); profiled = 'running'; out.profileStartPage = n }
  if (profiled === 'running' && n >= pt) { const r = await send('Profiler.stop'); writeFileSync(o['--profile-out'], JSON.stringify(r.result.profile)); out.profileStopPage = n; profiled = 'done'
    const agg = new Set(); for (const nd of r.result.profile.nodes) { if (nd.callFrame.url) agg.add(nd.callFrame.url) }
    for (const u of agg) { try { const rr = await send('Runtime.evaluate', { expression: `fetch(${JSON.stringify(u)}).then(x=>x.text())`, awaitPromise: true, returnByValue: true }); const nm = u.split('/').pop().replace(/[^A-Za-z0-9._-]/g,'_'); writeFileSync(o['--profile-out'] + '.' + nm, rr.result.result.value || '') } catch (e) { out['fetchErr_' + u.slice(-30)] = String(e).slice(0,100) } }
  }
  if (n >= until && profiled !== 'running') break
  await sleep(250)
}
out.data = JSON.parse(await ev(read))
writeFileSync(o['--out'], JSON.stringify(out))
console.log('ok', JSON.stringify({ nowAtInstall, lt: out.data.lt.length, loaf: out.data.loaf.length, landed: out.data.text, hash: out.data.hash }))
clearTimeout(hard); ws.close(); process.exit(0)
