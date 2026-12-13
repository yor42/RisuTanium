// typepw.mjs : CDP touch on each visible password field in the dialog, then Input.insertText of env R3G_PW. Never prints the value.
import { connect, sleep } from './lib.mjs'
const pw = process.env.R3G_PW; if (!pw) process.exit(2)
const c = await connect()
const n = await c.ev(`document.querySelectorAll('[role=dialog] input[type=password],[role=alertdialog] input[type=password]').length`)
for (let i = 0; i < n; i++) {
  const r = await c.ev(`(()=>{const e=[...document.querySelectorAll('[role=dialog] input[type=password],[role=alertdialog] input[type=password]')][${i}];e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();const x=b.x+b.width/2,y=b.y+b.height/2;const u=document.elementFromPoint(x,y);return [x,y,u===e]})()`)
  if (!r[2]) { console.log('field', i, 'not hit'); process.exit(3) }
  await c.tap(r[0], r[1]); await sleep(500)
  const f = await c.ev(`document.activeElement&&document.activeElement.type`)
  if (f !== 'password') { console.log('focus not on password', f); process.exit(4) }
  await c.ev('document.activeElement.select()'); await c.send('Input.insertText', { text: pw }); await sleep(300)
}
console.log(await c.ev(`JSON.stringify([...document.querySelectorAll('[role=dialog] input[type=password],[role=alertdialog] input[type=password]')].map(e=>e.value.length))`))
console.log(await c.ev(`[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(d=>d.innerText).join('|').replace(/\\s+/g,' ')`))
process.exit(0)

