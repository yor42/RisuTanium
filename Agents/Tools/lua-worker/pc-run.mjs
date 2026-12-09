// node pc-run.mjs --page http://127.0.0.1:6301/ [--port 9470] [--out <dir>]
// P1, the PC acceptance row of the pure-script Worker, over CDP. Start Chrome first with
// ../chatshell-cdp/launch-chrome.mjs (loopback-only proxy, background job) and the page with pc-serve.mjs.
// Invariants:
// - Every request of the page is intercepted with Fetch; a request to anything but the loopback origin is failed and
//   recorded. Every auto-attached Worker (Target.setAutoAttach with waitForDebuggerOnStart and flatten) is always
//   resumed with Runtime.runIfWaitingForDebugger, even when its Fetch or Network enable is rejected (logged as INFO).
//   Worker requests are also observed with Network.requestWillBeSent. The glue leg records what saw the glue request.
// - A hang leg passes only if the control leg returned 4 in the same run and the Chrome tree was busy (>= 0.5 core).
// - Output is one JSON file under <out> (default %TEMP%/lua-worker/out), never inside the checkout.
// Exit codes: 0 every leg passed, 1 a leg failed, 2 bad argument.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { cdpPort } from '../chatshell-cdp/lib.mjs'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..', '..')
const argv = process.argv.slice(2)
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null }
const pageUrl = arg('--page')
const port = arg('--port') === null ? cdpPort() : Number(arg('--port'))
const out = path.resolve(arg('--out') || path.join(os.tmpdir(), 'lua-worker', 'out'))
if (!pageUrl || !Number.isInteger(port) || !path.relative(repo, out).startsWith('..')) {
  console.error('usage: node pc-run.mjs --page <url> [--port <cdp port>] [--out <dir outside the checkout>]')
  process.exit(2)
}
fs.mkdirSync(out, { recursive: true })
const origin = new URL(pageUrl).origin
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const target = list.find((x) => x.type === 'page')
if (!target) { console.error('pc-run: no page target'); process.exit(2) }
const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false })
await new Promise((r) => ws.on('open', r))
let nextId = 0
const pending = new Map()
const handlers = []
ws.on('message', (data) => {
  const m = JSON.parse(data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } else if (m.method) handlers.forEach((h) => h(m))
})
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++nextId
  pending.set(id, (m) => (m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result)))
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
})
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400))
  return r.result.value
}

const seen = []
const seenBy = []
const failed = []
const observedOutside = []
const sessionTypes = new Map()
const enableOutcomes = []
const isLoopback = (url) => url.startsWith(origin + '/') || url.startsWith('data:') || url.startsWith('blob:')
async function intercept(m) {
  if (m.method === 'Fetch.requestPaused') {
    const url = m.params.request.url
    const sessionId = m.sessionId
    seen.push(url)
    seenBy.push({ url, by: sessionId ? 'Fetch:' + (sessionTypes.get(sessionId) || 'session') : 'Fetch:page' })
    if (isLoopback(url)) {
      await send('Fetch.continueRequest', { requestId: m.params.requestId }, sessionId).catch(() => {})
    } else {
      failed.push(url)
      await send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }, sessionId).catch(() => {})
    }
  } else if (m.method === 'Network.requestWillBeSent' && m.sessionId) {
    // Observation only: a Worker session that cannot use Fetch still reports its requests here.
    const url = m.params.request.url
    seen.push(url)
    seenBy.push({ url, by: 'Network:' + (sessionTypes.get(m.sessionId) || 'session') })
    if (!isLoopback(url)) observedOutside.push(url)
  } else if (m.method === 'Target.attachedToTarget') {
    const sessionId = m.params.sessionId
    const type = m.params.targetInfo.type
    sessionTypes.set(sessionId, type)
    const outcome = { type, url: m.params.targetInfo.url, fetch: 'ok', network: 'ok' }
    try {
      // Always resume the target, whatever the enables did: a paused Worker never runs.
      await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId).catch((e) => { outcome.fetch = String(e.message).slice(0, 160) })
      await send('Network.enable', {}, sessionId).catch((e) => { outcome.network = String(e.message).slice(0, 160) })
    } finally {
      await send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch((e) => { outcome.resume = String(e.message).slice(0, 160) })
      enableOutcomes.push(outcome)
      console.log('INFO attached ' + JSON.stringify(outcome))
    }
  }
}
handlers.push((m) => { intercept(m).catch(() => {}) })

// Cumulative CPU seconds of every Chrome process; the difference of two samples over a window is the tree's CPU use.
function chromeCpuSeconds() {
  const text = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-Process chrome -ErrorAction SilentlyContinue | Measure-Object CPU -Sum).Sum'], { encoding: 'utf8' })
  return Number(text.trim()) || 0
}
async function cpuWindow(ms) {
  const a = chromeCpuSeconds()
  await sleep(ms)
  return (chromeCpuSeconds() - a) / (ms / 1000)
}

const legs = []
const record = (name, pass, detail) => { legs.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail)}`) }
const harnessRun = (source, caps = {}) => evaluate(`window.__luaHarness.run(${JSON.stringify(source)}, ${JSON.stringify(caps)})`)

await send('Page.enable')
await send('Runtime.enable')
await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
await send('Page.navigate', { url: pageUrl })
for (let i = 0; i < 50 && !(await evaluate('typeof window.__luaHarness').catch(() => 'undefined')).startsWith('object'); i++) await sleep(200)

const control = await harnessRun('return 2+2')
const controlOk = control.result.kind === 'ok' && control.result.text === '4'
record('control return 2+2', controlOk, control)

const env = await harnessRun(`local k = {} for n in pairs(_G) do k[#k+1] = n end table.sort(k) return table.concat(k, ',') .. '|' .. type(load) .. type(require) .. type(string.dump) .. type(collectgarbage)`)
record('environment in the real Worker', env.result.kind === 'ok' && env.result.text.endsWith('|nilnilnilnil'), env.result)

const shapes = await evaluate('window.__luaHarness.HANG_SHAPES')
for (const [name, source] of Object.entries(shapes)) {
  const started = harnessRun(source)
  await sleep(5000)
  const tapStart = Date.now()
  const answered = await evaluate('1 + 1')
  const tapMs = Date.now() - tapStart
  const hangCpu = await cpuWindow(1500)
  const report = await started
  const afterCpu = []
  for (let i = 0; i < 3; i++) afterCpu.push(await cpuWindow(3000))
  // A hang leg is vacuous unless the Worker demonstrably ran: control ok in this run and the Worker busy (about one core).
  const workerBusy = hangCpu >= 0.5
  record(`hang shape ${name} ends at the time cap`, controlOk && workerBusy && report.result.kind === 'refused' && report.result.reason === 'time-cap' && answered === 2,
    { controlOk, workerBusy, result: report.result, wallMs: report.wallMs, pageAnsweredMs: tapMs, cpuCoresDuringHang: hangCpu, cpuCoresAfterKill: afterCpu })
}

const isGlue = (url) => /\/assets\/glue-[^/]*\.wasm$/.test(new URL(url).pathname)
const glue = seenBy.filter((x) => isGlue(x.url))
record('the glue asset was requested from the loopback origin', glue.length >= 1, { glue, interceptedBy: [...new Set(glue.map((x) => x.by))] })
// Worker requests are blocked only when Fetch worked on a Worker session; otherwise the page-session Fetch (observed to
// carry them, see interceptedBy above) or the loopback-only proxy of launch-chrome is the backstop and the Network
// observation proves nothing left. The detail says which.
const workerFetchBlocking = enableOutcomes.some((o) => o.type === 'worker' && o.fetch === 'ok')
const workerNetworkObserving = enableOutcomes.some((o) => o.type === 'worker' && o.network === 'ok')
const glueBlockedBy = glue.some((x) => x.by.startsWith('Fetch:'))
record('no request left the loopback origin', failed.length === 0 && observedOutside.length === 0 && (workerFetchBlocking || workerNetworkObserving || glueBlockedBy),
  { failed, observedOutside, workerFetchBlocking, workerNetworkObserving, glueSeenThroughFetch: glueBlockedBy,
    limitation: workerFetchBlocking ? null : 'Worker requests are not blocked by a Worker-session Fetch here; coverage is page-session Fetch (when glueSeenThroughFetch) plus Network observation and the loopback-only proxy', enableOutcomes })

fs.writeFileSync(path.join(out, 'pc-run.json'), JSON.stringify({ at: new Date().toISOString(), legs, requests: seen, requestSources: seenBy, enableOutcomes }, null, 2))
ws.close()
process.exit(legs.every((l) => l.pass) ? 0 : 1)
