import fs from 'node:fs'
import { connect, sleep, RUN } from './lib.mjs'
const N = Number(process.argv[2] || 20)
const c = await connect()
const p = await c.ev(`(()=>{const e=[...document.querySelectorAll('input')].find(i=>i.value==='extra19999'); if(!e) return null; const b=e.getBoundingClientRect(); const u=document.elementFromPoint(b.x+40,b.y+b.height/2); return [b.x+40,b.y+b.height/2,u===e]})()`)
console.log('target', JSON.stringify(p)); if (!p || !p[2]) process.exit(1)
await c.tap(p[0], p[1]); await sleep(600)
const foc = await c.ev(`document.activeElement&&document.activeElement.tagName+':'+document.activeElement.value`)
console.log('focus', foc); if (foc !== 'INPUT:extra19999') process.exit(2)
await c.ev(`(()=>{window.__lt=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({entryTypes:['longtask']}); const e=document.activeElement; e.setSelectionRange(e.value.length,e.value.length)})()`)
const times = []
const T0 = await c.ev('performance.now()')
for (let i = 0; i < N; i++) {
  const t = Date.now()
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'X', code: 'KeyX', text: 'X', windowsVirtualKeyCode: 88 })
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'X', code: 'KeyX', windowsVirtualKeyCode: 88 })
  await c.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  times.push(Date.now() - t)
}
const lt = JSON.parse(await c.ev('JSON.stringify(window.__lt)')).filter(x => x[0] >= T0 - 5)
const val = await c.ev('document.activeElement.value')
const s = [...times].sort((a, b) => a - b)
const out = { N, value: val, perKeyMs: times, medianMs: s[s.length >> 1], meanMs: Math.round(times.reduce((a, b) => a + b, 0) / N), maxMs: s[s.length - 1], longTasks: lt, note: 'per key = host time for keyDown+keyUp+ev(2 rAF) round trip incl. CDP latency' }
fs.writeFileSync(RUN + '\\typing.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out))
await c.shot('typing-after')
process.exit(0)
