import { connect, sleep } from './lib.mjs'
const c = await connect()
const list = `[...document.querySelectorAll('button,[role=button],a,[role=menuitem],[role=tab]')].filter(e=>e.getBoundingClientRect().width>0).map(e=>(e.getAttribute('aria-label')||'')+'/'+e.textContent.trim().slice(0,25)+'@'+Math.round(e.getBoundingClientRect().x)+','+Math.round(e.getBoundingClientRect().y)).join(' | ')`
const arg = process.argv[2]
if (arg === 'menu') { await c.tap(38, 34); await sleep(1500) }
console.log(await c.ev(list))
process.exit(0)
