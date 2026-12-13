import fs from 'node:fs'
import { connect, sleep, RUN } from './lib.mjs'
const c = await connect()
await c.ev(`(()=>{window.__lt=[];try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__lt.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({entryTypes:['longtask']})}catch(e){}})()`)
const p = await c.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()==='Additional Assets'); e.scrollIntoView({block:'center'}); const b=e.getBoundingClientRect(); const u=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2); return [b.x+b.width/2,b.y+b.height/2,u===e||e.contains(u),performance.now(),document.querySelectorAll('*').length]})()`)
console.log('target', JSON.stringify(p)); if (!p[2]) process.exit(1)
const hostT0 = Date.now()
const t0 = await c.ev('performance.now()')
await c.tap(p[0], p[1])
const samples = []; let firstRow = null, lastChange = 0, lastCount = -1
for (let i = 0; i < 400; i++) {
  const s = await c.ev(`JSON.stringify([performance.now(),document.querySelectorAll('[data-part=asset-cell]').length,document.querySelectorAll('*').length,document.querySelectorAll('input').length])`).catch(e => null)
  if (!s) { await sleep(50); continue }
  const [t, cells, nodes, inputs] = JSON.parse(s)
  samples.push([Math.round(t - t0), cells, nodes]); if (cells > 0 && firstRow === null) firstRow = Math.round(t - t0)
  if (nodes !== lastCount) { lastCount = nodes; lastChange = t }
  if (firstRow !== null && t - lastChange > 1500) break
  await sleep(50)
}
const lt = await c.ev('JSON.stringify(window.__lt)')
const fin = await c.ev(`JSON.stringify({nodes:document.querySelectorAll('*').length,cells:document.querySelectorAll('[data-part=asset-cell]').length,inputs:document.querySelectorAll('input').length})`)
const out = { firstRowMs: firstRow, settledMs: Math.round(lastChange - t0), final: JSON.parse(fin), samples: samples.filter((_, i) => i % 5 === 0 || i < 10).slice(0, 60), longTasks: JSON.parse(lt).filter(x => x[0] > t0 - 5).map(x => [Math.round(x[0] - t0), x[1]]) }
fs.writeFileSync(RUN + '\\' + (process.argv[2] || 'open-assets') + '.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out).slice(0, 1500))
await c.shot(process.argv[2] || 'open-assets')
process.exit(0)
