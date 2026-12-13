// #1961 classic-screen Note 9 driver. node m.mjs <rep> <scenario: scroll|switch|side> <char> [--cycles N] [--switches N]
// CDP touch/scroll gestures only; no adb input; no navigation/reload.
import fs from 'node:fs'
import path from 'node:path'
import { connect, sleep, RUN, renew } from './lib.mjs'
const [rep, scen, CHAR, ...flags] = process.argv.slice(2)
const fval = (k, d) => { const i = flags.indexOf(k); return i >= 0 ? flags[i + 1] : d }
const CYCLES = Number(fval('--cycles', 2)), SWITCHES = Number(fval('--switches', 10))
const OUT = path.join(RUN, 'm-out.jsonl')
const log = (o) => { const line = JSON.stringify({ rep, scen, char: CHAR, ...o }); fs.appendFileSync(OUT, line + '\n'); console.log(line.slice(0, 600)) }
const c = await connect()
await c.send('Performance.enable'); await c.send('HeapProfiler.enable'); await c.send('Memory.getDOMCounters')
const vis = `const vis=(el)=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0}; const byLabel=(l)=>[...document.querySelectorAll('button,[role=button]')].filter(b=>b.getAttribute('aria-label')===l&&vis(b))[0];`
const hasLabel = (l) => c.ev(`(()=>{${vis} return !!byLabel(${JSON.stringify(l)})})()`)
const dismissOK = () => c.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='OK');if(b)b.click();return !!b})()`)
async function tapEl(finder) {
  const p = await c.ev(`(()=>{const b=(${finder}); if(!b) return null; b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); const x=r.x+r.width/2,y=r.y+r.height/2; const u=document.elementFromPoint(x,y); return [x,y,!!u&&(u===b||b.contains(u))]})()`)
  if (!p || !p[2]) throw new Error('tap target not hit: ' + finder.slice(0, 90))
  await c.tap(p[0], p[1])
}
const homeCard = (name) => `[...document.querySelectorAll('button')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0}).find(b=>b.innerText.trim().startsWith(${JSON.stringify(name + '\n')})&&/\\n/.test(b.innerText.trim())&&!/ yr\\. ago/.test(b.innerText))`
const sideBtn = (name) => `[...document.querySelectorAll('button,[role=button]')].filter(b=>b.getAttribute('aria-label')===${JSON.stringify(name)}&&(()=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0})())[0]`
const chatBtn = (name) => `[...document.querySelectorAll('button[data-risu-chat-idx]')].find(b=>b.querySelector('span')&&b.querySelector('span').innerText.trim()===${JSON.stringify(name)})`
async function quiet({ maxMs = 120000, minMs = 0 } = {}) {
  const start = Date.now(); let calm = 0
  const m = async () => (await c.send('Performance.getMetrics')).metrics.find(x => x.name === 'TaskDuration').value
  let prev = await m()
  for (;;) { await sleep(600); const v = await m(); const dt = (v - prev) * 1000; prev = v; calm = dt < 8 ? calm + 1 : 0
    if (calm >= 3 && Date.now() - start >= minMs) return Date.now() - start
    if (Date.now() - start > maxMs) return -1 }
}
// in-page frame logger: per-rAF deltas and long tasks
await c.ev(`(()=>{ if(window.__m) return; const M=window.__m={on:false,d:[],lt:[],last:0};
 try{ new PerformanceObserver(l=>{for(const e of l.getEntries()) M.lt.push([e.startTime,e.duration])}).observe({type:'longtask',buffered:false}) }catch(e){M.ltErr=String(e)}
 const loop=(t)=>{ if(M.on){ if(M.last) M.d.push(t-M.last); M.last=t } else M.last=0; requestAnimationFrame(loop) }; requestAnimationFrame(loop) })()`)
const frames = (on) => c.ev(`(()=>{const M=window.__m; if(${on}){M.d=[];M.lt=[];M.on=true;M.t0=performance.now();return 1} M.on=false; const d=M.d.slice().sort((a,b)=>a-b); const n=d.length, dur=M.d.reduce((a,b)=>a+b,0); const q=p=>d[Math.min(n-1,Math.floor(p*n))]; return {n,durMs:+dur.toFixed(0),fps:+(n/(dur/1000)).toFixed(1),p50:+q(.5).toFixed(1),p95:+q(.95).toFixed(1),p99:+q(.99).toFixed(1),max:+d[n-1].toFixed(1),gt33:d.filter(x=>x>33.4).length,gt50:d.filter(x=>x>50).length,gt100:d.filter(x=>x>100).length,gapSumMs:+d.filter(x=>x>50).reduce((a,b)=>a+b,0).toFixed(0),ltN:M.lt.length,ltSumMs:+M.lt.reduce((a,x)=>a+x[1],0).toFixed(0),ltMaxMs:M.lt.length?+Math.max(...M.lt.map(x=>x[1])).toFixed(0):0}})()`)
async function snap(gc) {
  if (gc) { await c.send('HeapProfiler.collectGarbage'); await c.send('HeapProfiler.collectGarbage'); await sleep(500) }
  const s = await c.ev(`(()=>{const w=document.createTreeWalker(document,NodeFilter.SHOW_ALL);let n=0;while(w.nextNode())n++;return {elements:document.querySelectorAll('*').length,attachedAll:n,rows:document.querySelectorAll('[data-chat-index]').length,chatBtns:document.querySelectorAll('button[data-risu-chat-idx]').length}})()`)
  const dc = await c.send('Memory.getDOMCounters'); const u = await c.send('Runtime.getHeapUsage')
  return { ...s, counterNodes: dc.nodes, listeners: dc.jsEventListeners, heapMB: +(u.usedSize / 1048576).toFixed(1), gc: !!gc }
}
const SC = `(()=>{const r=document.querySelector('[data-chat-index]');let p=r;while(p&&!(p.scrollHeight>p.clientHeight+10&&/(auto|scroll)/.test(getComputedStyle(p).overflowY)))p=p.parentElement;window.__sc=p;return p})()`
const geom = () => c.ev(`(()=>{const p=window.__sc||${SC}; if(!p) return null; window.__sc=p; const q=p.getBoundingClientRect(); const idx=[...document.querySelectorAll('[data-chat-index]')].map(e=>+e.dataset.chatIndex); return {x:Math.round(q.right-30),y:Math.round(q.y+q.height/2),sh:p.scrollHeight,ch:p.clientHeight,st:Math.round(p.scrollTop),rows:idx.length,minIdx:Math.min(...idx),maxIdx:Math.max(...idx)}})()`)
async function gesture(g, dir, dist = 2400, speed = 6000) { await c.send('Input.synthesizeScrollGesture', { x: g.x, y: g.y, yDistance: dir === 'up' ? dist : -dist, speed, gestureSourceType: 'touch' }) }
async function toTop() { let n = 0; for (; n < 400; n++) { const g = await geom(); if (g.minIdx <= 0 && g.sh - g.ch + g.st <= 2) return { gestures: n, g }; await c.ev('(()=>{const p=window.__sc; p.scrollTop=-(p.scrollHeight-p.clientHeight); return 1})()'); await sleep(700); if (n % 20 === 0) renew() } return { gestures: n, g: await geom(), capped: true } }
async function down(label) {
  let g = await geom(); const traj = []; let n = 0
  await frames(true); const t0 = Date.now()
  for (; n < 2000; n++) { g = await geom(); if (g.st >= -2) break; await gesture(g, 'down'); if (n % 12 === 0) { traj.push([n, g.rows, g.st]); renew() } }
  const f = await frames(false)
  log({ kind: 'down', label, gestures: n, wallMs: Date.now() - t0, traj, frames: f })
}
async function openChar() {
  await dismissOK()
  if (await c.ev(`!!(${homeCard(CHAR)})`)) await tapEl(homeCard(CHAR))
  else { if (!(await hasLabel('Close sidebar'))) { await tapEl(`(()=>{${vis} return byLabel('Sidebar')})()`); await sleep(900) } await tapEl(sideBtn(CHAR)); await sleep(1500) }
  await quiet({ minMs: 1500 }); await dismissOK()
  if (await hasLabel('Close sidebar')) { await tapEl(`(()=>{${vis} return byLabel('Close sidebar')})()`); await sleep(900) }
  await quiet({ minMs: 1000 })
}
const homeNav = `[...document.querySelectorAll('button,[role=button]')].filter(b=>{const r=b.getBoundingClientRect();return r.width>0&&r.height>0}).find(b=>['Home','홈'].includes((b.getAttribute('aria-label')||'').trim())||['Home','홈'].includes(b.innerText.trim()))`
async function goHome() {
  await dismissOK()
  if (await c.ev(`!!(${homeCard(CHAR)})`)) return
  if (!(await hasLabel('Close sidebar'))) { await tapEl(`(()=>{${vis} return byLabel('Sidebar')})()`); await sleep(900) }
  await sleep(400)
  if (!(await c.ev(`!!(${homeNav})`))) { await tapEl(`[...document.querySelectorAll('button')].filter(b=>b.getAttribute('aria-label')==='Menu'&&b.getBoundingClientRect().width>0).sort((a,b)=>a.getBoundingClientRect().y-b.getBoundingClientRect().y)[0]`); await sleep(900) }
  await tapEl(homeNav); await sleep(1500); await quiet({ minMs: 1500 }); await dismissOK()
  if (!(await c.ev(`!!(${homeCard(CHAR)})`))) throw new Error('goHome did not reach Home')
}
const info = await c.ev(`JSON.stringify({w:innerWidth,h:innerHeight,dpr:devicePixelRatio,home:!!document.querySelector('button')})`)
log({ kind: 'start', info, shellSidebarLabel: await hasLabel('Sidebar'), shellBack: await hasLabel('Back') })
await quiet({ minMs: 8000 })
if (scen === 'scroll') {
  const t0 = await c.ev('performance.now()')
  await openChar()
  log({ kind: 'opened', snap: await snap(false), geom: await geom() })
  for (let k = 1; k <= CYCLES; k++) {
    const top = await toTop(); await sleep(1500)
    log({ kind: 'top', cycle: k, gestures: top.gestures, capped: !!top.capped, snap: await snap(false), geom: top.g })
    await down('c' + k)
    log({ kind: 'bottom0', cycle: k, snap: await snap(false), geom: await geom() })
    await sleep(3000)
    log({ kind: 'bottom3s', cycle: k, snap: await snap(false) })
    log({ kind: 'bottomGC', cycle: k, snap: await snap(true) })
  }
} else if (scen === 'switch') {
  await openChar()
  const base = await snap(false), baseGC = await snap(true); log({ kind: 'switchBase', base, baseGC })
  for (let i = 0; i < SWITCHES; i++) {
    const name = i % 2 === 0 ? 'Chat 2' : 'Chat 1'
    if (!(await hasLabel('Close sidebar'))) { await tapEl(`(()=>{${vis} return byLabel('Sidebar')})()`); await sleep(900) }
    await tapEl(chatBtn(name)); await sleep(2500); await quiet({ minMs: 1000 })
    log({ kind: 'switch', i, name, snap: await snap(false) })
  }
  log({ kind: 'switchEnd', snap: await snap(false), snapGC: await snap(true) })
} else if (scen === 'side') {
  await openChar()
  for (let k = 1; k <= 3; k++) {
    if (await hasLabel('Close sidebar')) { await tapEl(`(()=>{${vis} return byLabel('Close sidebar')})()`); await sleep(1200); await quiet({ minMs: 1000 }) }
    const pre = await snap(false)
    await c.ev(`(()=>{window.__so={n0:performance.now(),first:null,all:null,painted:null}; const o=window.__so; const poll=()=>{const n=document.querySelectorAll('button[data-risu-chat-idx]').length; if(n>0&&o.first===null)o.first=performance.now(); if(n>=${CHAR === 'SC200' ? 200 : 2}&&o.all===null){o.all=performance.now(); requestAnimationFrame(()=>requestAnimationFrame(()=>{o.painted=performance.now()}))} if(o.painted===null) requestAnimationFrame(poll)}; window.__arm=1; 1})()`)
    const p = await c.ev(`(()=>{${vis} const b=byLabel('Sidebar'); const r=b.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()`)
    await frames(true)
    const tap = await c.ev('performance.now()')
    await c.ev(`(()=>{const o=window.__so; const poll=()=>{const n=document.querySelectorAll('button[data-risu-chat-idx]').length; if(n>0&&o.first===null)o.first=performance.now(); if(n>=${CHAR === 'SC200' ? 200 : 2}&&o.all===null){o.all=performance.now(); requestAnimationFrame(()=>requestAnimationFrame(()=>{o.painted=performance.now()}))} if(o.painted===null) requestAnimationFrame(poll)}; poll(); 1})()`)
    await c.tap(p[0], p[1])
    for (let i = 0; i < 100; i++) { await sleep(150); if (await c.ev('window.__so.painted!==null')) break }
    await sleep(1000)
    const f = await frames(false); const so = await c.ev('JSON.stringify(window.__so)'); const o = JSON.parse(so)
    await quiet({ minMs: 1000 })
    log({ kind: 'sideOpen', k, pre, post: await snap(false), tapToFirst: o.first && +(o.first - tap).toFixed(0), tapToAll: o.all && +(o.all - tap).toFixed(0), tapToPainted: o.painted && +(o.painted - tap).toFixed(0), frames: f })
  }
} else if (scen === 'open') {
  // tap on the character card from home to first painted message row and the sidebar chat buttons; long tasks over the window
  const want = CHAR === 'SC200' ? 200 : 2
  await goHome(); await quiet({ minMs: 1000 })
  const pre = await snap(false)
  await c.ev(`(()=>{const o=window.__op={first:null,btns:null,painted:null,lt:[]}; try{new PerformanceObserver(l=>{for(const e of l.getEntries()) o.lt.push([e.startTime,e.duration])}).observe({type:'longtask'})}catch(e){}
   const poll=()=>{const rows=document.querySelectorAll('[data-chat-index]'); const b=document.querySelectorAll('button[data-risu-chat-idx]').length; const t=performance.now(); if(rows.length>0&&o.first===null&&[...rows].some(r=>(r.innerText||'').trim().length>0)) { o.first=t; requestAnimationFrame(()=>requestAnimationFrame(()=>{o.painted=performance.now()})) } if(b>=${want}&&o.btns===null) o.btns=t; if(o.painted===null||o.btns===null) requestAnimationFrame(poll)}; window.__oppoll=poll; 1})()`)
  const p = await c.ev(`(()=>{const b=(${homeCard(CHAR)}); b.scrollIntoView({block:'center'}); const r=b.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2, !!document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]})()`)
  if (!p[2]) throw new Error('home card not hit')
  await c.ev('(()=>{window.__oppoll(); 1})()')
  const tap = await c.ev('performance.now()')
  await c.tap(p[0], p[1])
  for (let i = 0; i < 200; i++) { await sleep(150); if (await c.ev('window.__op.painted!==null&&window.__op.btns!==null')) break }
  await sleep(1500)
  const o = await c.ev('JSON.stringify(window.__op)'); const op = JSON.parse(o)
  const lt = op.lt.filter(x => x[0] + x[1] >= tap)
  await quiet({ minMs: 1000 })
  log({ kind: 'charOpen', pre, post: await snap(false), tapToFirstRow: op.first && +(op.first - tap).toFixed(0), tapToPainted: op.painted && +(op.painted - tap).toFixed(0), tapToBtns: op.btns && +(op.btns - tap).toFixed(0), ltN: lt.length, ltSumMs: +lt.reduce((a, x) => a + x[1], 0).toFixed(0), ltMaxMs: lt.length ? +Math.max(...lt.map(x => x[1])).toFixed(0) : 0 })
} else if (scen === 'ctl') {
  // control: scroll up then down the same distance while only the opened window (30 rows) is mounted; the window grows only within 100 px of the loaded top
  await openChar()
  for (let k = 1; k <= 3; k++) {
    let g = await geom(); const r0 = g.rows
    await frames(true); for (let i = 0; i < 17; i++) { g = await geom(); await gesture(g, 'up') } const fu = await frames(false)
    const mid = await geom()
    await frames(true); for (let i = 0; i < 17; i++) { g = await geom(); await gesture(g, 'down') } const fd = await frames(false)
    log({ kind: 'ctl', k, rowsStart: r0, rowsMid: mid.rows, stMid: mid.st, rowsEnd: (await geom()).rows, up: fu, down: fd })
    renew()
  }
}
log({ kind: 'done' }); process.exit(0)
