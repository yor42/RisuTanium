import { connect, sleep } from './lib.mjs'
const label = process.argv[2]
const c = await connect()
const r = await c.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)});if(!e)return null;const b=e.getBoundingClientRect();const u=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return [b.x+b.width/2,b.y+b.height/2,u===e||e.contains(u)]})()`)
console.log(JSON.stringify(r))
if (!r || !r[2]) { console.log('no target'); process.exit(1) }
await c.tap(r[0], r[1]); await sleep(1500); console.log('tapped'); process.exit(0)
