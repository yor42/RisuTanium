// attempt.mjs <tag> <kill|complete> [lo] [hi] : taps older/memory YES (own buttons, element-at-point checked); after the memory YES polls
// `run-as ls assets` through the guard back to back; mode kill: force-stop (guard) when lo<=count<=hi; mode complete: just logs counts every ~2 s.
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { connect, sleep, RUN, CFG } from './lib.mjs'
const tag = process.argv[2]; const mode = process.argv[3]; const lo = Number(process.argv[4] || 54); const hi = Number(process.argv[5] || 453)
const OUT = RUN + '\\' + tag + '-poll.log'
const log = (s) => fs.appendFileSync(OUT, `${Date.now()} ${s}\n`)
const ADBG = 'C:\\Projects\\RisuAI\\Agents\\Tools\\device-guard\\adbg.mjs'
const guard = (args) => new Promise((res) => {
  const a = [ADBG, '--serial', CFG.serial, '--log', RUN + '\\adb-commands.log', '--own-ports', CFG.ports.join(','), '--own-package', 'io.github.yor42.risutanium', '--', ...args]
  const p = spawn('node', a, { windowsHide: true }); let o = ''
  p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d)
  p.on('close', code => res({ code, out: o }))
})
const expr = `(()=>{const t=document.body.innerText.replace(/\\s+/g,' ');const s=[...document.querySelectorAll('li[data-part=pattern-task-step]')].filter(l=>l.getAttribute('aria-current')).map(l=>l.innerText.trim().replace(/\\n+/g,'/')).join(';');const d=[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(x=>x.innerText.slice(0,500).replace(/\\n+/g,'~')).join('|');const lv=[...document.querySelectorAll('[aria-live],[role=status],[role=alert]')].map(x=>x.innerText.trim().slice(0,300)).filter(Boolean).join('|');const m=t.match(/Characters \\(\\d+\\)/);return JSON.stringify({s,d,lv,kept:/already been added|may already|skipped|already/i.test(t),done:/The backup was imported/.test(t),ch:m?m[0]:null})})()`
const yesExpr = `(()=>{const d=[...document.querySelectorAll('[role=dialog],[role=alertdialog]')].find(x=>/saved at|Reading it needs/.test(x.innerText)); if(!d) return null; const kind=/Reading it needs/.test(d.innerText)?'mem':'older'; const b=[...d.querySelectorAll('button')].find(b=>b.innerText.trim()==='YES'); if(!b) return null; const r=b.getBoundingClientRect(); const u=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2); return [kind,r.x+r.width/2,r.y+r.height/2,!!u&&(b===u||b.contains(u))]})()`
let c = null; let last = ''; let T0 = 0; let killed = false; let lsLoop = false; let lsN = 0
async function lsLoopFn() {
  lsLoop = true
  while (!fs.existsSync(RUN + '\\' + tag + '.stop')) {
    const t1 = Date.now()
    const r = await guard(['shell', 'run-as', 'io.github.yor42.risutanium', 'ls', 'assets'])
    const t2 = Date.now()
    const names = r.out.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
    const tmp = names.filter(n => /tmp/i.test(n)).length
    const n = names.length - tmp
    lsN++
    log(`LS rel=${t1 - T0}..${t2 - T0} code=${r.code} count=${names.length} tmp=${tmp}`)
    if (mode === 'kill' && r.code === 0 && names.length >= lo && names.length <= hi && !killed) {
      killed = true
      const tk = Date.now(); const k = await guard(['shell', 'am', 'force-stop', 'io.github.yor42.risutanium']); const tk2 = Date.now()
      log(`FORCESTOP issued rel=${tk - T0} done rel=${tk2 - T0} code=${k.code} trigger count=${names.length} tmp=${tmp}`)
      process.exit(0)
    }
    if (mode === 'kill' && names.length >= 567 && !killed) { log('COMPLETE-BEFORE-HIT count=' + names.length); }
    if (mode === 'complete') await sleep(1500)
  }
}
const t00 = Date.now()
while (Date.now() - t00 < 900000 && !fs.existsSync(RUN + '\\' + tag + '.stop')) {
  try {
    if (!c) c = await connect()
    const v = await c.ev(expr)
    if (v !== last) { last = v; log(`PAGE ${v}`) }
    if (!T0) {
      const y = await c.ev(yesExpr)
      if (y && y[3]) {
        if (y[0] === 'mem') { T0 = Date.now(); log('TAPPING YES mem (T0)'); lsLoopFn(); await c.tap(y[1], y[2]); log('TAPPED YES mem') }
        else { await c.tap(y[1], y[2]); log('TAPPED YES older'); await sleep(1500) }
      }
    }
  } catch (e) { log(`ERR ${String(e.message).slice(0, 80)}`); c = null; await sleep(300) }
  await sleep(80)
}
process.exit(0)
