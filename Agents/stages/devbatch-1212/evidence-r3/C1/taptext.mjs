import { connect, sleep } from './lib.mjs'
const label = process.argv[2]
const c = await connect()
const r = await c.ev(`(()=>{const els=[...document.querySelectorAll('button,[role=tab],[role=button],[role=radio],[role=option],label,a,li,span,div')].filter(e=>e.children.length<3&&e.innerText&&e.innerText.trim()===${JSON.stringify(label)}); for(const e of els){e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect(); if(b.width<1) continue; const u=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2); if(u===e||e.contains(u)) return [e.tagName,b.x+b.width/2,b.y+b.height/2]} return null})()`)
console.log(JSON.stringify(r)); if (!r) process.exit(1)
await c.tap(r[1], r[2]); await sleep(1200)
console.log(await c.ev("document.body.innerText.replace(/\\s+/g,' ').slice(0,200)"))
process.exit(0)
