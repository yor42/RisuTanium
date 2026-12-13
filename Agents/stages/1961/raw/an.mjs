import fs from 'node:fs'
const L = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(JSON.parse)
const med = (a) => { const s = a.filter(x => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
for (const ch of ['SC500', 'SC300']) {
  console.log('== scroll', ch)
  for (const o of L.filter(o => o.scen === 'scroll' && o.char === ch)) {
    if (o.kind === 'opened') console.log(o.rep, 'open rows/attached/counter', o.snap.rows, o.snap.attachedAll, o.snap.counterNodes, 'heap', o.snap.heapMB)
    if (o.kind === 'top') console.log(o.rep, 'top rows/attached/counter/heap', o.snap.rows, o.snap.attachedAll, o.snap.counterNodes, o.snap.heapMB, 'sh', o.geom.sh, 'seekSteps', o.gestures, o.capped ? 'CAPPED' : '')
    if (o.kind === 'down') { const f = o.frames; console.log(o.rep, 'down', o.gestures, 'g', o.wallMs, 'ms fps', f.fps, 'p50', f.p50, 'p95', f.p95, 'p99', f.p99, 'max', f.max, 'gt33', f.gt33, 'gt50', f.gt50, 'gt100', f.gt100, 'gapSum', f.gapSumMs, 'frames', f.n, 'lt', f.ltN, f.ltSumMs, f.ltMaxMs, 'rowsAlongTraj', [...new Set(o.traj.map(t => t[1]))].join('/')) }
    if (o.kind === 'bottom0') console.log(o.rep, 'bottom0 rows/attached/counter', o.snap.rows, o.snap.attachedAll, o.snap.counterNodes)
    if (o.kind === 'bottom3s') console.log(o.rep, 'bottom+3s rows/attached/counter', o.snap.rows, o.snap.attachedAll, o.snap.counterNodes)
    if (o.kind === 'bottomGC') console.log(o.rep, 'bottomGC rows/attached/counter/heap', o.snap.rows, o.snap.attachedAll, o.snap.counterNodes, o.snap.heapMB)
  }
  const d = L.filter(o => o.scen === 'scroll' && o.char === ch && o.kind === 'down').map(o => o.frames)
  console.log('MEDIAN fps', med(d.map(f => f.fps)), 'gt50', med(d.map(f => f.gt50)), 'gapSum', med(d.map(f => f.gapSumMs)), 'max', med(d.map(f => f.max)), 'n', d.length, 'fps list', d.map(f => f.fps).join(','))
}
console.log('== side (SC200 sidebar list open)'); for (const o of L.filter(o => o.kind === 'sideOpen')) console.log(o.rep, o.k, 'pre btns/attached', o.pre.chatBtns, o.pre.attachedAll, 'tapToAll/painted', o.tapToAll, o.tapToPainted, 'frames fps/p95/max/gt50', o.frames.fps, o.frames.p95, o.frames.max, o.frames.gt50)
console.log('== charOpen'); for (const o of L.filter(o => o.kind === 'charOpen')) console.log(o.rep, o.char, 'pre attached', o.pre.attachedAll, 'post attached/rows/btns/heap', o.post.attachedAll, o.post.rows, o.post.chatBtns, o.post.heapMB, 'first', o.tapToFirstRow, 'painted', o.tapToPainted, 'btns', o.tapToBtns, 'lt', o.ltN, o.ltSumMs, o.ltMaxMs)
for (const ch of ['SC200', 'SC300']) { const a = L.filter(o => o.kind === 'charOpen' && o.char === ch); console.log('MEDIAN open', ch, 'n', a.length, 'painted', med(a.map(o => o.tapToPainted)), 'ltSum', med(a.map(o => o.ltSumMs)), 'ltMax', med(a.map(o => o.ltMaxMs)), 'attached post', med(a.map(o => o.post.attachedAll))) }
console.log('== switch'); for (const o of L.filter(o => o.scen === 'switch' && ['switchBase', 'switchEnd'].includes(o.kind))) console.log(o.rep, o.kind, JSON.stringify(o.base ?? o.snap), JSON.stringify(o.baseGC ?? o.snapGC))
for (const rep of ['p-switch', 'sw500']) console.log(rep, 'attached per switch', L.filter(o => o.rep === rep && o.kind === 'switch').map(o => o.snap.attachedAll + '/' + o.snap.counterNodes + '/' + o.snap.heapMB).join(' '))
