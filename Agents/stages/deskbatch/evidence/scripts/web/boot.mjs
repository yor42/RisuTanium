import { open, browserDl, R, sleep } from './h.mjs'
import fs from 'node:fs'
console.log(JSON.stringify(await browserDl()))
const c = await open()
await c.send('Page.navigate', { url: 'http://127.0.0.1:6011/' }); await sleep(7000)
const pw = fs.readFileSync(R + '/data/pw.txt', 'utf8').trim()
if (/password/i.test(await c.text())) { await c.ev(`document.querySelector('input')?.focus()`); await c.send('Input.insertText', { text: pw }); await c.ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='OK')?.click()`); await sleep(7000) }
console.log(JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(0,300))); console.log(await c.shotN('20-restart'))
process.exit(0)
