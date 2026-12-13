// autoyes.mjs : taps YES on older-backup confirm and memory confirm (app's own buttons, rect+element-at-point checked), logs epoch
import { connect, sleep } from './lib.mjs'
const c = await connect(); const done = new Set(); const t0 = Date.now()
while (Date.now() - t0 < 120000 && done.size < 2) {
  const r = await c.ev(`(()=>{const d=[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].find(x=>/saved at|Reading it needs/.test(x.innerText)); if(!d) return null; const kind=/Reading it needs/.test(d.innerText)?'mem':'older'; const b=[...d.querySelectorAll('button')].find(b=>b.innerText.trim()==='YES'); if(!b) return null; const r=b.getBoundingClientRect(); const u=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return [kind,r.x+r.width/2,r.y+r.height/2,!!u&&(b===u||b.contains(u))]})()`)
  if (r && r[3] && !done.has(r[0])) { await c.tap(r[1], r[2]); done.add(r[0]); console.log('tapped YES', r[0], Date.now()); await sleep(800) }
  await sleep(80)
}
process.exit(0)
