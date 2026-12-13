import { connect, sleep } from './lib.mjs'
const c = await connect()
const e = await c.ev(`(()=>{const i=[...document.querySelectorAll('input[type=checkbox]')].find(i=>i.getAttribute('aria-label')==='New Settings screen (preview)'); i.scrollIntoView({block:'center'}); const r=i.getBoundingClientRect(); const u=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return [r.x+r.width/2,r.y+r.height/2,i===u||i.contains(u)||u.contains(i)||(u.closest('label')&&u.closest('label').contains(i))]})()`)
console.log(JSON.stringify(e))
if (e[2]) { await c.tap(e[0], e[1]); await sleep(1000) }
console.log(await c.ev(`[...document.querySelectorAll('input[type=checkbox]')].find(i=>i.getAttribute('aria-label')==='New Settings screen (preview)').checked`))
process.exit(0)
