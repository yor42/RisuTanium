// armpoll.mjs <tag> : 80 ms poll of dialogs/stepper/notices; keeps last ring+longtask copies in files; reconnects after reloads. Stops when <tag>.pollstop exists.
import fs from 'node:fs'
import { connect, sleep, RUN } from './lib.mjs'
const tag = process.argv[2]; const OUT = RUN + `\\${tag}-poll.log`
let c = null; let last = ''; let lastRing = ''; let lastLt = ''; let lastWrite = 0
const expr = `(()=>{const s=[...document.querySelectorAll('li[data-part=pattern-task-step]')].filter(l=>l.getAttribute('aria-current')||l.getAttribute('data-step-state')==='now').map(l=>l.innerText.trim().replace(/\\n+/g,'/')); const d=[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(x=>x.innerText.slice(0,500).replace(/\\n+/g,'~')).join('|'); const al=[...document.querySelectorAll('[role=status],[role=alert],[aria-live]')].map(x=>x.innerText.trim().slice(0,300).replace(/\\n+/g,'~')).filter(Boolean).join('|'); const b=document.body.innerText; const m=(re)=>{const i=b.search(re);return i<0?null:b.slice(Math.max(0,i-60),i+260).replace(/\\n+/g,'~')}; const ch=(b.match(/Characters \\(\\d+\\)/)||[null])[0]; let ring=null; try{ring=window.__risuImportPhases&&JSON.stringify(window.__risuImportPhases.snapshot())}catch(e){ring='ERR'+e.message}; return JSON.stringify({s,d,al,kept:m(/may already have been added or replaced/),done:m(/The backup was imported/),ch,ring,lt:JSON.stringify(window.__lt||null)})})()`
while (!fs.existsSync(RUN + `\\${tag}.pollstop`)) {
  try {
    if (!c) { c = await connect(); fs.appendFileSync(OUT, `${Date.now()} CONNECTED\n`) }
    const v = JSON.parse(await Promise.race([c.ev(expr), new Promise((_,j)=>setTimeout(()=>j(new Error('evtimeout')),8000))])); const { ring, lt, ...rest } = v; const k = JSON.stringify(rest)
    if (k !== last) { last = k; fs.appendFileSync(OUT, `${Date.now()} ${k}\n`) }
    if (ring && ring !== 'null' && ring !== lastRing) { lastRing = ring; fs.appendFileSync(RUN + `\\${tag}-ringhist.log`, `${Date.now()} ${ring}\n`); fs.writeFileSync(RUN + `\\${tag}-ring.json`, ring) }
    if (lt && lt !== 'null' && lt !== lastLt) { lastLt = lt; lastWrite = Date.now(); fs.writeFileSync(RUN + `\\${tag}-lt.json`, lt) }
  } catch (e) { fs.appendFileSync(OUT, `${Date.now()} ERR ${String(e.message).slice(0,100)}\n`); try{c&&c.ws.close()}catch{}; c = null; await sleep(300); continue }
  await sleep(80)
}
fs.appendFileSync(OUT, `${Date.now()} STOPPED\n`)
process.exit(0)


