import fs from 'node:fs'
import { connect, sleep, RUN } from './lib.mjs'
const seq = (process.argv[2] || 'name,recent,order,name,order,recent,name,order').split(',')
const c = await connect()
const probe = (target) => `new Promise(async (resolve) => {
  const sel = document.querySelector('select'); const sc = document.querySelector('[data-charlist-total]')
  const keys = () => [...sc.querySelectorAll('[data-charlist-key]')].map(e => e.getAttribute('data-charlist-key'))
  const before = keys(); const names = () => [...sc.querySelectorAll('[data-charlist-key]')].slice(0,3).map(e => e.innerText.split('\\n')[0].trim())
  const nb = names(); const stBefore = sc.scrollTop; const rowsBefore = sc.querySelectorAll('[data-charlist-row]').length
  let addedCards = 0, removedCards = 0, addedRows = 0, removedRows = 0, muts = 0, last = 0
  const cnt = (nodes, f) => { let n = 0; for (const x of nodes) { if (x.nodeType !== 1) continue; if (x.matches('[data-charlist-key]')) n++; n += x.querySelectorAll('[data-charlist-key]').length } return n }
  const cntRows = (nodes) => { let n = 0; for (const x of nodes) { if (x.nodeType !== 1) continue; if (x.matches('[data-charlist-row]')) n++; n += x.querySelectorAll('[data-charlist-row]').length } return n }
  const lts = []; let po; try { po = new PerformanceObserver(l => l.getEntries().forEach(e => lts.push([Math.round(e.startTime), Math.round(e.duration)]))); po.observe({ entryTypes: ['longtask'] }) } catch (e) {}
  const mo = new MutationObserver(ms => { last = performance.now(); for (const m of ms) { muts++; addedCards += cnt(m.addedNodes); removedCards += cnt(m.removedNodes); addedRows += cntRows(m.addedNodes); removedRows += cntRows(m.removedNodes) } })
  mo.observe(sc, { childList: true, subtree: true })
  const t0 = performance.now(); sel.value = ${JSON.stringify(target)}; sel.dispatchEvent(new Event('change', { bubbles: true }))
  while (true) { await new Promise(r => setTimeout(r, 100)); const now = performance.now(); if (now - t0 > 6000 || (last > 0 ? now - last > 500 : now - t0 > 1500)) break }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  mo.disconnect(); try { po.disconnect() } catch (e) {}
  const after = keys(); const set = new Set(before)
  const lt = lts.filter(x => x[0] >= t0 - 5)
  resolve({ target: ${JSON.stringify(target)}, selValue: sel.value, mountedBefore: before.length, mountedAfter: after.length, rowsBefore, rowsAfter: sc.querySelectorAll('[data-charlist-row]').length, keysKept: after.filter(k => set.has(k)).length, addedCards, removedCards, addedRows, removedRows, mutationRecords: muts, tapToSettledMs: last > 0 ? Math.round(last - t0) : 0, longTasks: lt, scrollTopBefore: Math.round(stBefore), scrollTopAfter: Math.round(sc.scrollTop), namesBefore: nb, namesAfter: names(), total: sc.getAttribute('data-charlist-total') })
})`
const out = []
let i = 0
for (const t of seq) {
  const r = JSON.parse(JSON.stringify(await c.ev(probe(t))))
  out.push(r); console.log(JSON.stringify(r))
  await c.shot('sort-' + (++i) + '-' + t)
  await sleep(1500)
}
fs.writeFileSync(RUN + '\\sort-results.json', JSON.stringify(out, null, 1))
process.exit(0)
