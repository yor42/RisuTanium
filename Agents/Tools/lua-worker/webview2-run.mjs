// node webview2-run.mjs --exe <MEASURE release exe> --out <dir outside the checkout> [--port 9741] [--rows d2,d4,d5]
// #1719 (#1651 W1): rows D2, D4 (20 cycles) and D5 of the pure-script Worker on the desktop release exe (WebView2).
// The exe is started by Node child_process.spawn with shell:false and the WebView2 argument environment variable (the
// DevTools port on loopback, a fail-closed resolver and a closed proxy port). Everything is driven over CDP; there is
// no OS input. Renderer memory and CPU are sampled by a PowerShell child every ~100 ms over the msedgewebview2.exe
// processes whose command line names the app's WebView2 profile, plus the app exe. Output: <out>/webview2-*.json.
// Fixtures: src/ts/process/mcp/script/tests/luaFixtures.ts (Node type stripping loads it). Apparatus only, not part of
// any build, no *.test.* file.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { CHURN, CORPUS, HANG_SHAPES, STAIR } from '../../../src/ts/process/mcp/script/tests/luaFixtures.ts'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const argv = process.argv.slice(2)
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d }
const exe = arg('--exe')
const out = path.resolve(arg('--out') || '')
const port = Number(arg('--port', '9741'))
const wanted = (arg('--rows', 'd2,d4,d5')).split(',')
if (!exe || !arg('--out') || !path.relative(repo, out).startsWith('..') || !path.isAbsolute(exe)) {
  console.error('usage: node webview2-run.mjs --exe <absolute exe> --out <dir outside the checkout> [--port n] [--rows d2,d4,d5]')
  process.exit(2)
}
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const MiB = 1048576

// ---- launch -----------------------------------------------------------------------------------------------------
const browserArgs = [
  `--remote-debugging-port=${port}`,
  '--remote-allow-origins=*',
  '"--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost,EXCLUDE 127.0.0.1,EXCLUDE *.localhost"',
  '--proxy-server=http://127.0.0.1:9',
  '--proxy-bypass-list=localhost;127.0.0.1;*.localhost',
].join(' ')
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: browserArgs }
const app = spawn(exe, [], { shell: false, stdio: 'ignore', env, cwd: out, windowsHide: false })
const appPid = app.pid
console.log('launched pid', appPid)

// ---- sampler ----------------------------------------------------------------------------------------------------
const psScript = `
$ErrorActionPreference='SilentlyContinue'
$root=${appPid}
$tree=@(); $last=0
while($true){
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if($now-$last -gt 1500){
    $tree=@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq $root -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*io.github.yor42.risutanium*') } | ForEach-Object {
      $t='app'; if($_.ProcessId -ne $root){ if($_.CommandLine -match '--type=([a-z-]+)'){$t=$matches[1]} else {$t='browser'} }
      [pscustomobject]@{pid=[int]$_.ProcessId;type=$t} })
    $last=$now
  }
  $ids=@($tree | ForEach-Object {$_.pid})
  $procs=@(Get-Process -Id $ids | ForEach-Object { $p=$_; $ty=($tree | Where-Object {$_.pid -eq $p.Id}).type; [pscustomobject]@{pid=$p.Id;type=$ty;ws=$p.WorkingSet64;priv=$p.PrivateMemorySize64;cpu=[math]::Round($p.TotalProcessorTime.TotalSeconds,3)} })
  [pscustomobject]@{t=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();procs=$procs} | ConvertTo-Json -Compress -Depth 4
  Start-Sleep -Milliseconds 60
}`
const sampler = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] })
const samples = []
let buf = ''
sampler.stdout.on('data', (d) => {
  buf += d.toString('utf8')
  let i
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
    if (!line) continue
    try { const s = JSON.parse(line); if (!Array.isArray(s.procs)) s.procs = s.procs ? [s.procs] : []; samples.push(s) } catch { /* partial */ }
  }
})
function between(t0, t1) { return samples.filter((s) => s.t >= t0 && s.t <= t1) }
function procSeries(list, pid, key) { return list.map((s) => s.procs.find((p) => p.pid === pid)?.[key]).filter((v) => typeof v === 'number') }
function renderers(list) { const ids = new Set(); for (const s of list) for (const p of s.procs) if (p.type === 'renderer') ids.add(p.pid); return [...ids] }
function cores(list, pid) { // cpu seconds per wall second across the window for one pid
  const pts = list.map((s) => ({ t: s.t, c: s.procs.find((p) => p.pid === pid)?.cpu })).filter((x) => typeof x.c === 'number')
  if (pts.length < 2) return null
  const a = pts[0], b = pts[pts.length - 1]
  return Number(((b.c - a.c) / ((b.t - a.t) / 1000)).toFixed(2))
}
function treeCores(list) {
  const pts = list.map((s) => ({ t: s.t, c: s.procs.reduce((x, p) => x + p.cpu, 0) }))
  if (pts.length < 2) return null
  const a = pts[0], b = pts[pts.length - 1]
  return Number(((b.c - a.c) / ((b.t - a.t) / 1000)).toFixed(2))
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const mib = (v) => (v === null || v === undefined ? null : Number((v / MiB).toFixed(1)))

// ---- CDP --------------------------------------------------------------------------------------------------------
async function targets() { return await (await fetch(`http://127.0.0.1:${port}/json`)).json() }
let pageTarget = null
for (let i = 0; i < 120 && !pageTarget; i++) {
  try { pageTarget = (await targets()).find((x) => x.type === 'page') } catch { /* not up */ }
  if (!pageTarget) await sleep(500)
}
if (!pageTarget) { console.error('no page target'); process.exit(3) }
function openWs(url) {
  const ws = new WebSocket(url, { perMessageDeflate: false })
  let id = 0
  const pending = new Map()
  const events = []
  ws.on('message', (d) => {
    const m = JSON.parse(d)
    if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result) }
    else if (m.method) events.push(m)
  })
  const ready = new Promise((r) => ws.on('open', r))
  const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })) })
  return { ws, ready, send, events }
}
const page = openWs(pageTarget.webSocketDebuggerUrl)
await page.ready
const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
const browser = openWs(version.webSocketDebuggerUrl)
await browser.ready
const evalPage = async (expression) => {
  const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300))
  return r.result.value
}
await page.send('Runtime.enable')
await page.send('Page.enable')

// ---- preconditions ----------------------------------------------------------------------------------------------
const meta = { startedAt: new Date().toISOString(), exe, appPid, browserVersion: version.Browser, pageUrl: pageTarget.url, userAgent: version['User-Agent'] }
const cmdline = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*io.github.yor42.risutanium*' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1).CommandLine`], { encoding: 'utf8' }).trim()
meta.browserCommandLineHasArgs = ['--remote-debugging-port=' + port, '--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE localhost', '--proxy-server=http://127.0.0.1:9'].map((a) => [a, cmdline.includes(a)])
let pre = null
for (let i = 0; i < 60; i++) { pre = await evalPage(`typeof __risuScriptMeasure`); if (pre === 'object') break; await sleep(1000) }
meta.dPre = pre
// block proof: only synthetic .invalid hosts; the resolver maps every other host to NOTFOUND
meta.blockProof = await evalPage(`(async()=>{const r=[];for(const u of ['https://x.risuai.xyz.invalid/','https://example.invalid/']){try{await fetch(u,{mode:'no-cors'});r.push([u,'fetched'])}catch(e){r.push([u,String(e).slice(0,80)])}}return r})()`)
await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
await evalPage(`window.__hits={touch:[],click:[]};addEventListener('touchstart',()=>__hits.touch.push(performance.now()),true);addEventListener('mousedown',()=>__hits.click.push(performance.now()),true);true`)
fs.writeFileSync(path.join(out, 'webview2-meta.json'), JSON.stringify(meta, null, 2))
console.log(JSON.stringify(meta))
if (pre !== 'object') { console.error('D-pre failed: __risuScriptMeasure missing'); cleanup(4) }

let crashed = false
page.ws.on('message', (d) => { try { if (JSON.parse(d).method === 'Inspector.targetCrashed') crashed = true } catch { /* ignore */ } })

// ---- one measured call ------------------------------------------------------------------------------------------
async function callRun(source, caps, probeAtMs = null) {
  const expr = `__risuScriptMeasure.run(${JSON.stringify(source)}, {}, undefined, ${JSON.stringify(caps)})`
  const t0 = Date.now()
  let probe = null
  const done = page.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 120000 })
  let workerTargets = null
  if (probeAtMs !== null) {
    await sleep(probeAtMs)
    const p0 = Date.now()
    const before = await evalPage(`__hits.touch.length + ':' + __hits.click.length`)
    const rt = await evalPage(`1+1`)
    const rtMs = Date.now() - p0
    const tx = 200, ty = 200
    const tt0 = Date.now()
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] })
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: tx, y: ty, button: 'left', clickCount: 1 })
    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: tx, y: ty, button: 'left', clickCount: 1 })
    const after = await evalPage(`__hits.touch.length + ':' + __hits.click.length`)
    probe = { atMs: Date.now() - t0, evalRoundTripMs: rtMs, evalValue: rt, hitsBefore: before, hitsAfter: after, touchAndMouseDispatchMs: Date.now() - tt0 }
    try { workerTargets = ((await browser.send('Target.getTargets')).targetInfos || []).filter((x) => x.type === 'worker' || x.type === 'service_worker').map((x) => ({ type: x.type, url: x.url.slice(0, 160) })) } catch (e) { workerTargets = String(e).slice(0, 100) }
  }
  const r = await done
  const t1 = Date.now()
  const value = r.exceptionDetails ? { exception: JSON.stringify(r.exceptionDetails).slice(0, 300) } : r.result.value
  return { t0, t1, value, probe, workerTargets }
}
const kindOf = (v) => (v && v.result ? (v.result.reason ? `${v.result.kind}:${v.result.reason}` : (v.result.kind ?? JSON.stringify(v.result).slice(0, 120))) : (v && v.exception) || 'none')
const summarize = (v) => (v && v.result ? JSON.stringify(v.result).slice(0, 200) : JSON.stringify(v).slice(0, 200))

let pageRenderer = null
async function settle(ms = 3000) { await sleep(ms) }
const aliveNow = () => (samples.length ? samples[samples.length - 1].procs.some((p) => p.pid === pageRenderer) : false)

// ---- D2 ---------------------------------------------------------------------------------------------------------
const report = { meta, d2: {}, d4: null, d5: {} }
if (wanted.includes('d2')) {
  console.log('control (renderer discovery)')
  const c0 = Date.now()
  const c = await callRun('return 2+2', {})
  report.control = { value: summarize(c.value), kind: kindOf(c.value) }
  for (const shape of ['A', 'B', 'Cprime', 'D']) {
    await settle(4000)
    const idleList = between(Date.now() - 3000, Date.now())
    const r = await callRun(HANG_SHAPES[shape], {}, 5000)
    const list = between(r.t0, r.t1)
    if (pageRenderer === null) { // the renderer that burned the most CPU during the first hang hosts the Worker
      const rs = renderers(list).map((pid) => [pid, cores(list, pid) ?? 0]).sort((a, b) => b[1] - a[1])
      pageRenderer = rs[0]?.[0] ?? null
      meta.pageRendererPid = pageRenderer
      meta.rendererCandidates = rs
    }
    // run-on: renderer CPU rate in 250 ms buckets from 1 s before the kill to 6 s after it (the kill is the 'terminate' reply time, r.t1)
    await sleep(6500)
    const fine = []
    for (let b = r.t1 - 1000; b < r.t1 + 6000; b += 250) fine.push([b - r.t1, cores(between(b, b + 250), pageRenderer)])
    const quiet = fine.find(([off, c]) => off >= 0 && c !== null && c < 0.3)
    const runOnMs = quiet ? quiet[0] : null
    const post = []
    for (let k = 0; k < 3; k++) { const a = Date.now(); await sleep(3000); post.push(between(a, Date.now())) } // windows start 6.5 s after the kill (see the fine buckets for the first 6 s)
    report.d2[shape] = {
      kind: kindOf(r.value), result: summarize(r.value), wallMs: r.value?.wallMs ?? null, callMs: r.t1 - r.t0,
      probe: r.probe, workerTargets: r.workerTargets,
      rendererCoresDuringHang: cores(between(r.t0 + 1000, r.t1), pageRenderer), treeCoresDuringHang: treeCores(between(r.t0 + 1000, r.t1)),
      rendererCoresIdleBefore: cores(idleList, pageRenderer),
      rendererCoresAfterKill3sWindows: post.map((w) => cores(w, pageRenderer)), treeCoresAfterKill3sWindows: post.map((w) => treeCores(w)),
      killAtEpochMs: r.t1, callStartEpochMs: r.t0, fineBucketsOffsetMsAndCores: fine, firstQuietBucketOffsetMs: runOnMs,
      rendererStillAlive: aliveNow() && !crashed,
    }
    console.log('D2', shape, JSON.stringify(report.d2[shape]))
  }
  void c0
}

// ---- helpers for memory rows ------------------------------------------------------------------------------------
async function memRow(label, source, caps) {
  await settle(3000)
  const b0 = Date.now()
  const baseList = between(b0 - 2000, b0)
  const baseWs = median(procSeries(baseList, pageRenderer, 'ws')), basePriv = median(procSeries(baseList, pageRenderer, 'priv'))
  const r = await callRun(source, caps)
  await settle(5000)
  const endList = between(Date.now() - 1500, Date.now())
  const during = between(r.t0, r.t1 + 1500)
  const peakWs = Math.max(...procSeries(during, pageRenderer, 'ws')), peakPriv = Math.max(...procSeries(during, pageRenderer, 'priv'))
  const endWs = median(procSeries(endList, pageRenderer, 'ws')), endPriv = median(procSeries(endList, pageRenderer, 'priv'))
  const row = {
    label, kind: kindOf(r.value), result: summarize(r.value), callMs: r.t1 - r.t0, wallMs: r.value?.wallMs ?? null, sampleCount: during.length,
    baselineWsMiB: mib(baseWs), peakWsMiB: mib(peakWs), endWsMiB: mib(endWs), peakAboveBaselineWsMiB: mib(peakWs - baseWs),
    baselinePrivMiB: mib(basePriv), peakPrivMiB: mib(peakPriv), endPrivMiB: mib(endPriv), peakAboveBaselinePrivMiB: mib(peakPriv - basePriv),
    rendererStillAlive: aliveNow() && !crashed,
  }
  console.log('MEM', JSON.stringify(row))
  return row
}

if (pageRenderer === null && (wanted.includes('d4') || wanted.includes('d5'))) {
  // discover the renderer through a short hang when D2 was not run
  const r = await callRun(HANG_SHAPES.A, { timeMs: 3000 })
  const list = between(r.t0, r.t1)
  const rs = renderers(list).map((pid) => [pid, cores(list, pid) ?? 0]).sort((a, b) => b[1] - a[1])
  pageRenderer = rs[0]?.[0] ?? null; meta.pageRendererPid = pageRenderer; meta.rendererCandidates = rs
}

// ---- D4 ---------------------------------------------------------------------------------------------------------
if (wanted.includes('d4')) {
  await settle(4000)
  const bList = between(Date.now() - 2500, Date.now())
  const baseWs = median(procSeries(bList, pageRenderer, 'ws')), basePriv = median(procSeries(bList, pageRenderer, 'priv'))
  const cycles = []
  const KILL = `local b = string.rep('x', 12*1048576) while true do end`
  const startAll = Date.now()
  for (let i = 1; i <= 20; i++) {
    const r = await callRun(KILL, { timeMs: 400 })
    const list = between(r.t0, r.t1 + 800)
    cycles.push({ i, kind: kindOf(r.value), wallMs: r.value?.wallMs ?? null, peakWsMiB: mib(Math.max(...procSeries(list, pageRenderer, 'ws'))), peakPrivMiB: mib(Math.max(...procSeries(list, pageRenderer, 'priv'))), alive: aliveNow() && !crashed })
    await sleep(300)
  }
  await settle(5000)
  const eList = between(Date.now() - 1500, Date.now())
  const all = between(startAll, Date.now())
  report.d4 = {
    baselineWsMiB: mib(baseWs), baselinePrivMiB: mib(basePriv),
    peakWsMiB: mib(Math.max(...procSeries(all, pageRenderer, 'ws'))), peakPrivMiB: mib(Math.max(...procSeries(all, pageRenderer, 'priv'))),
    endWsMiB: mib(median(procSeries(eList, pageRenderer, 'ws'))), endPrivMiB: mib(median(procSeries(eList, pageRenderer, 'priv'))),
    allCyclesTimeCap: cycles.every((c) => c.kind === 'refused:time-cap'), cycles,
  }
  console.log('D4', JSON.stringify({ ...report.d4, cycles: undefined }))
}

// ---- D5 ---------------------------------------------------------------------------------------------------------
if (wanted.includes('d5')) {
  const corpus = Object.fromEntries(CORPUS)
  report.d5.iii_control = await memRow('control', 'return 2+2', {})
  for (let n = 1; n <= 3; n++) report.d5['i_stair_60s_run' + n] = await memRow('stair timeMs 60000 run ' + n, STAIR, { timeMs: 60000 })
  for (let n = 1; n <= 3; n++) report.d5['ii_stair_caps_run' + n] = await memRow('stair real caps run ' + n, STAIR, {})
  report.d5.iv_lines20000 = await memRow('corpus lines x20000', corpus['lines x20000'], {})
  report.d5.iv_text1MiB = await memRow('corpus 1 MiB text by 1 KiB with index', corpus['1 MiB text by 1 KiB with index'], {})
  report.d5.v_uncaught40 = await memRow('uncaught40', `return #string.rep('x', 40*1024*1024)`, {})
  report.d5.v_pcall40 = await memRow('pcall40', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(e)`, {})
  report.d5.v_churn = await memRow('churn', CHURN, {})
  const cw = report.d5.iii_control.peakAboveBaselineWsMiB
  for (const [k, v] of Object.entries(report.d5)) v.bindingWsLimitMiB = Number((cw + 128).toFixed(1))
}

fs.writeFileSync(path.join(out, 'webview2-report.json'), JSON.stringify(report, null, 2))
fs.writeFileSync(path.join(out, 'webview2-samples.jsonl'), samples.map((s) => JSON.stringify(s)).join('\n'))
console.log('DONE')
cleanup(0)

function cleanup(code) {
  try { sampler.kill() } catch { /* gone */ }
  try { page.ws.close(); browser.ws.close() } catch { /* gone */ }
  try { execFileSync('taskkill', ['/PID', String(appPid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* gone */ }
  process.exit(code)
}
void os
