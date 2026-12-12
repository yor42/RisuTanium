import { attach } from './lib.mjs'
const until = process.argv[2] ? new RegExp(process.argv[2]) : null
const max = Number(process.argv[3] || 60)
const expr = String.raw`(()=>{const t=document.body.innerText.replace(/\s+/g,' ');return t.slice(0,100)+' ... '+t.slice(-220)})()`
let last = ''
for (let i = 0; i < max; i++) {
  try {
    const c = await attach()
    const t = (await Promise.race([c.ev(expr), new Promise(r => setTimeout(() => r('eval-timeout'), 4000))])) || ''
    if (t !== last) { console.log('t' + i * 4, JSON.stringify(t)); last = t }
    c.ws.close()
    if (until && until.test(t)) break
  } catch (e) { if (last !== 'noattach') console.log('t' + i * 4, 'no attach'); last = 'noattach' }
  await new Promise(r => setTimeout(r, 4000))
}
process.exit(0)
