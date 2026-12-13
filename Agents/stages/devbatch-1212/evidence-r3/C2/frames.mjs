// frames.mjs <tag> : attach early after am start, CDP screenshots + DOM sample loop for ~5 s of host time
import fs from 'node:fs'
import { connect, sleep, RUN } from './lib.mjs'
const tag = process.argv[2]
const t0 = Number(process.argv[3]) // host epoch ms of am start call
let c = null
for (let k = 0; k < 400 && !c; k++) { try { c = await connect() } catch { await sleep(25) } }
if (!c) { console.error('no connect'); process.exit(2) }
const log = []
const expr = `(()=>{const t=document.body?document.body.innerText.replace(/\\s+/g,' '):'';return JSON.stringify({now:Math.round(performance.now()),len:t.length,txt:t.slice(0,110),cards:document.querySelectorAll('button,a').length,ch:(t.match(/Characters \\(\\d+\\)/)||[])[0]||null})})()`
const tc = Date.now(); log.push({ connectHostMsSinceAm: tc - t0 })
let n = 0
while (Date.now() - t0 < 6000) {
  const h = Date.now() - t0
  let s = null
  try { s = JSON.parse(await c.ev(expr)) } catch (e) { s = { err: String(e.message).slice(0, 60) } }
  let file = null
  try { const nm = `${tag}-f${String(n).padStart(2, '0')}`; await c.shot(nm); file = nm + '.png' } catch (e) { file = 'ERR ' + String(e.message).slice(0, 40) }
  log.push({ n, hostMsSinceAm: h, shotDoneHost: Date.now() - t0, ...s, file }); n++
}
fs.writeFileSync(RUN + `\\${tag}-frames.json`, JSON.stringify(log, null, 1))
console.log('frames', n)
process.exit(0)
