import { connect, sleep } from './lib.mjs'
const c = await connect()
const e = await c.ev(`(()=>{const i=document.querySelector('input[type=radio][value=en]'); i.scrollIntoView({block:'center'}); const r=i.getBoundingClientRect(); const u=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return [r.x+r.width/2,r.y+r.height/2,i===u||i.contains(u)||(u&&u.closest('label')&&u.closest('label').contains(i)), r.width]})()`)
console.log(JSON.stringify(e)); if (e[2]) { await c.tap(e[0], e[1]); await sleep(1000) }
console.log(await c.ev("document.body.innerText.replace(/\\s+/g,' ').slice(0,200)"))
process.exit(0)
