// #1838 driver. node cdp1838.mjs <port> <cmd> [args]. Talks to the page over the forwarded DevTools port (own port only).
// cmds: info | inject | start | stop | dump <outPrefix> | scroll <up|down> <pxPerSec> <seconds> | settop <px> | restore | eval <expr>
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('C:/Projects/RisuAI/package.json')
const WebSocket = require('ws')
const [port, cmd, ...a] = process.argv.slice(2)
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const t = targets.find(x => x.type === 'page')
if (!t) { console.error('no page target'); process.exit(2) }
const ws = new WebSocket(t.webSocketDebuggerUrl)
await new Promise(r => ws.on('open', r))
let id = 0; const pend = new Map()
ws.on('message', m => { const j = JSON.parse(m); if (j.id && pend.has(j.id)) { pend.get(j.id)(j); pend.delete(j.id) } })
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value }
const sleep = ms => new Promise(r => setTimeout(r, ms))
if (cmd === 'info') console.log(await ev('JSON.stringify({href:location.href.replace(/[?#].*/,""),inner:[innerWidth,innerHeight],dpr:devicePixelRatio,hasList:!!document.querySelector(\'[data-part="chat-message-list"]\'),n:document.querySelectorAll(\'[data-part="chat-message-container"]\').length})'))
else if (cmd === 'inject') console.log(await ev(fs.readFileSync(new URL('./sampler.js', import.meta.url), 'utf8')))
else if (cmd === 'arm') {
  const src = fs.readFileSync(new URL('./sampler.js', import.meta.url), 'utf8')
  const expr = `(()=>{
    if (window.__arm1838) window.__arm1838.disconnect()
    const q = () => document.querySelector('[data-part="chat-message-list"]')
    if (q()) return 'list already present: not armed'
    window.__armed1838 = 'armed'
    window.__arm1838 = new MutationObserver(() => { if (q()) { (0, eval)(${JSON.stringify(src)}); window.__s1838.start(); window.__arm1838.disconnect(); window.__armed1838 = 'fired@' + performance.now().toFixed(0) } })
    window.__arm1838.observe(document.documentElement, { childList: true, subtree: true }); return 'armed' })()`
  console.log(await ev(expr))
} else if (cmd === 'armed') console.log(await ev('String(window.__armed1838)'))
else if (cmd === 'start') console.log(await ev('window.__s1838.start(), "started"'))
else if (cmd === 'stop') console.log(await ev('window.__s1838.stop(), window.__s1838.info()'))
else if (cmd === 'restore') console.log(await ev('window.__s1838.restore(), "restored"'))
else if (cmd === 'eval') console.log(await ev(a.join(' ')))
else if (cmd === 'settop') console.log(await ev(`window.__s1838.sc.scrollTop=${Number(a[0])}, window.__s1838.info()`))
else if (cmd === 'dump') {
  const info = JSON.parse(await ev('window.__s1838.info()')); const all = []
  for (let from = 0; from < info.frames; from += 2000) all.push(...JSON.parse(await ev(`window.__s1838.dump(${from},2000)`)).frames)
  const cols = await ev('window.__s1838.cols')
  fs.writeFileSync(a[0] + '-frames.json', JSON.stringify({ info, cols, frames: all }))
  fs.writeFileSync(a[0] + '-events.json', await ev('window.__s1838.dumpEvents()'))
  console.log(JSON.stringify({ frames: all.length, info }))
} else if (cmd === 'scroll') {
  const dir = a[0], speed = Number(a[1]), secs = Number(a[2]); const dist = speed * secs
  // touch swipe: finger moves down to scroll toward OLDER rows (up in content); steps of ~16 ms.
  const rect = JSON.parse(await ev('(()=>{const r=window.__s1838.sc.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top,h:r.height})})()'))
  const x = rect.x; let y = dir === 'up' ? rect.y + rect.h * 0.25 : rect.y + rect.h * 0.75; const sign = dir === 'up' ? 1 : -1
  const stepMs = 16, steps = Math.round(secs * 1000 / stepMs), per = dist / steps
  const phaseStart = Date.now()
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (let i = 0; i < steps; i++) {
    y += sign * per
    // restart the gesture when the finger would leave the scroller
    if (y > rect.y + rect.h - 20 || y < rect.y + 20) { await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); y = dir === 'up' ? rect.y + rect.h * 0.25 : rect.y + rect.h * 0.75; await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }) }
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    await sleep(stepMs)
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  console.log(JSON.stringify({ gesture: 'dispatchTouchEvent', dir, speed, secs, wallMs: Date.now() - phaseStart }))
} else { console.error('unknown cmd'); process.exit(2) }
ws.close(); process.exit(0)
