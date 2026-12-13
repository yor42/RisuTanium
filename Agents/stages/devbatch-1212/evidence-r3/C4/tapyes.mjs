import { connect, sleep } from './lib.mjs'
import fs from 'node:fs'
const c = await connect()
const e = await c.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0&&b.innerText.trim()==='YES'}); if(!b) return null; const r=b.getBoundingClientRect(); const u=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return [r.x+r.width/2,r.y+r.height/2,!!u&&(b===u||b.contains(u))]})()`)
console.log(JSON.stringify(e)); if(!(e&&e[2])) process.exit(3)
const t0 = await c.ev('performance.now()')
fs.writeFileSync('tapnow-1.txt', JSON.stringify({perf:t0, host:new Date().toISOString()}))
await c.tap(e[0], e[1]); console.log('tapped', t0, new Date().toISOString())
process.exit(0)
