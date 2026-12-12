import { c, mclick, btns, sleep } from './k.mjs'
import fs from 'node:fs'
const R = 'C:/Users/yor42/AppData/Local/Temp/risu-deskbatch/w1'
const [,, file, tag] = process.argv
await c.send('DOM.enable'); await c.send('Page.setInterceptFileChooserDialog', { enabled: true })
let fc = null; c.on(m => { if (m.method === 'Page.fileChooserOpened') fc = m.params })
await c.send('Page.navigate', { url: 'http://127.0.0.1:6011/' }); await sleep(7000)
const pw = fs.readFileSync(R + '/data/pw.txt', 'utf8').trim()
if (/password/i.test(await c.text())) { await c.ev(`document.querySelector('input')?.focus()`); await c.send('Input.insertText', { text: pw }); await c.ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='OK')?.click()`); await sleep(6000) }
console.log(JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(0,250)))
await mclick('OK', true); await sleep(800)
const op = (await mclick('Restore a backup')) || (await mclick('백업 복원')); console.log('opener', op)
for (let k = 0; k < 2; k++) { await sleep(1500); console.log('confirm', JSON.stringify((await c.text()).replace(/\s+/g,' ').slice(-120)), (await mclick('YES', true)) || (await mclick('예', true))) }
for (let i = 0; i < 30 && !fc; i++) await sleep(300)
console.log('chooser', !!fc)
if (fc) await c.send('DOM.setFileInputFiles', { files: [file], backendNodeId: fc.backendNodeId })
let last = ''
for (let i = 0; i < 40; i++) { await sleep(5000); let t = ''; try { t = (await c.text()).replace(/\s+/g,' ').slice(-380) } catch (e) { t = 'ERR' } if (t !== last) { console.log('t' + (i+1)*5, JSON.stringify(t)); last = t } if (/characters|캐릭터|OK/.test(t) && i > 2 && /full data separately|Home|Good evening/.test(t)) break }
console.log(await c.shotN(tag)); process.exit(0)
