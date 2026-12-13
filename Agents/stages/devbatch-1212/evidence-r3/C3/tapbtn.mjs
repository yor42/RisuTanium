import { connect, sleep } from './lib.mjs'
const label = process.argv[2]
const c = await connect()
const r = await c.ev(`(()=>{const els=[...document.querySelectorAll('button,[role=tab],[role=button]')].filter(e=>e.textContent.trim()===${JSON.stringify(label)});return els.map(e=>{const b=e.getBoundingClientRect();return [e.tagName,e.getAttribute('role'),b.x+b.width/2,b.y+b.height/2,document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===e||e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))]})})()`)
console.log(JSON.stringify(r))
const t = r.find(x => x[4]); if (!t) { console.log('no target'); process.exit(1) }
await c.tap(t[2], t[3]); await sleep(1500)
console.log(await c.ev("document.body.innerText.replace(/\\s+/g,' ').slice(0,160)"))
await c.shot('d-after-' + label)
process.exit(0)
