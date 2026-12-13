// pick.mjs --file <abs path> [--click-text "<button text>"] [--click-wizard] [--name <file name>] [--timeout 60]
// CDP file-chooser route (maintainer ruling MC-10450 + extension, 2026-12-11, synthetic files only, this batch only).
// Turns on Page.setInterceptFileChooserDialog, optionally taps a visible button by exact text with CDP touch, and when the chooser
// event fires hands the host file to the file input as an in-page File, in 6 MiB base64 chunks (works for ~210 MB). Fires input+change.
// --click-wizard: the first-run wizard path of the #1715 import.mjs (OK, "Restore a backup", YES on "Load this backup").
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { connect, sleep } from './lib.mjs'
const A = process.argv.slice(2); const arg = (k) => { const i = A.indexOf(k); return i < 0 ? null : A[i + 1] }
const file = arg('--file'); if (!file) { console.log('need --file'); process.exit(2) }
const name = arg('--name') || path.basename(file)
const clickText = arg('--click-text'); const wizard = A.includes('--click-wizard'); const tmo = Number(arg('--timeout') || 60)
const c = await connect()
let chooser = null
c.on(m => { if (m.method === 'Page.fileChooserOpened') chooser = m.params })
await c.send('DOM.enable'); await c.send('DOM.getDocument', { depth: 0 })
await c.send('Page.setInterceptFileChooserDialog', { enabled: true })
const vis = `const vb=()=>[...document.querySelectorAll('button,[role=button]')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0});`
const btns = () => c.ev(`(()=>{${vis} return JSON.stringify(vb().map(b=>b.innerText.trim()).filter(Boolean))})()`)
const click = async (t) => {
  const p = await c.ev(`(()=>{${vis} const b=vb().find(b=>${JSON.stringify(t)}.split('|').includes(b.innerText.trim())); if(!b) return null; b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2, 1]})()`)
  if (!p || !p[2]) return false
  await c.tap(p[0], p[1]); return true
}
if (wizard) {
  console.log('before', await btns()); console.log('click OK', await click('OK|확인')); await sleep(800)
  console.log('click restore', await click('Restore a backup|백업 복원'))
} else if (clickText) { console.log('click', clickText, await click(clickText)) }
for (let i = 0; i < tmo * 2 && !chooser; i++) {
  await sleep(500)
  if (wizard||A.includes('--yes')) {
    const txt = await c.ev(`(document.querySelector('[role=dialog],[role=alertdialog]')||document.body).innerText.slice(0,200)`)
    const b = JSON.parse(await btns())
    if ((b.includes('YES') || b.includes('예')) && /Load this backup|Are you sure|백업|불러/.test(txt)) { console.log('click YES', JSON.stringify(txt.slice(0,100)), await click('YES|예')); await sleep(800) }
  }
}
if (!chooser) { console.log('NO CHOOSER'); await c.shot('pick-nochooser'); process.exit(4) }
console.log('chooser', JSON.stringify(chooser))
const o = await c.send('DOM.resolveNode', { backendNodeId: chooser.backendNodeId })
const st = fs.statSync(file); const h = crypto.createHash('sha256'); const fd = fs.openSync(file, 'r')
const CH = 6 * 1024 * 1024 * 3 / 4 | 0; const buf = Buffer.alloc(CH); let pos = 0
await c.send('Runtime.callFunctionOn', { objectId: o.object.objectId, functionDeclaration: `function(){ window.__pickParts=[]; }` })
while (pos < st.size) {
  const n = fs.readSync(fd, buf, 0, CH, pos); const piece = buf.subarray(0, n); h.update(piece); pos += n
  await c.send('Runtime.callFunctionOn', { objectId: o.object.objectId, arguments: [{ value: piece.toString('base64') }], functionDeclaration: `function(b64){ const bin=atob(b64); const u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i); window.__pickParts.push(u); }` })
}
fs.closeSync(fd)
console.log('sha256', h.digest('hex'), st.size)
const r = await c.send('Runtime.callFunctionOn', { objectId: o.object.objectId, returnByValue: true, functionDeclaration: `function(){ const f=new File(window.__pickParts,${JSON.stringify(name)}); window.__pickParts=null; const dt=new DataTransfer(); dt.items.add(f); this.files=dt.files; this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true})); return {size:f.size,n:this.files.length,tag:this.tagName,type:this.type} }` })
console.log('attach', JSON.stringify(r.result?.value ?? r))
if (r.exceptionDetails) { console.log(JSON.stringify(r.exceptionDetails).slice(0, 400)); process.exit(5) }
await c.send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {})
process.exit(0)
