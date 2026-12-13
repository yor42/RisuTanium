import { readFileSync } from 'node:fs'
const run = process.argv[2]
for (let i = 1; i <= 3; i++) {
  const j = JSON.parse(readFileSync(`${run}\\d1a-${i}.json`, 'utf8')); const d = j.data
  const ls = Object.fromEntries(d.marks.map(m => [m[0], m[1]]))['loadedStore-set']
  const big = d.lt.filter(x => x[0] === ls || Math.abs(x[0] - ls) < 3)[0]
  const p = JSON.parse(readFileSync(`${run}\\d1a-${i}.cpuprofile`, 'utf8'))
  const nodes = new Map(p.nodes.map(n => [n.id, n]))
  const off = j.profileStartPage
  const a = big[0] - off, b = big[0] + big[1] - off
  let t = 0; const self = new Map(); const seq = []
  for (let k = 0; k < p.samples.length; k++) {
    t += p.timeDeltas[k] / 1000
    if (t < a || t > b) continue
    const n = nodes.get(p.samples[k]); const nm = n.callFrame.functionName || '(anon)'
    const key = nm + ' @' + n.callFrame.url.split('/').pop().replace(/-[A-Za-z0-9_-]{8}\.js$/, '') + ':' + n.callFrame.lineNumber + ':' + n.callFrame.columnNumber
    const dt = (p.timeDeltas[k + 1] ?? 1000) / 1000
    self.set(key, (self.get(key) || 0) + dt)
  }
  console.log(`d1a-${i} window page [${big[0]},${big[0] + big[1]}] profile-ms [${a.toFixed(0)},${b.toFixed(0)}]`)
  console.log('  top8 self: ' + [...self.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8).map(e => `${e[0]}=${e[1].toFixed(1)}`).join(' | '))
  // any function name matching Oe/se/cV anywhere, with page times
  for (const nm of ['Oe', 'se', 'cV']) {
    const ids = new Set(p.nodes.filter(n => n.callFrame.functionName === nm).map(n => n.id))
    let tt = 0; const hits = []
    for (let k = 0; k < p.samples.length; k++) { tt += p.timeDeltas[k] / 1000; if (ids.has(p.samples[k])) hits.push(Math.round(tt + off)) }
    console.log(`  fn '${nm}': nodes=${ids.size} self-samples=${hits.length} pageTimes=${hits.slice(0, 10).join(',')}`)
  }
}
