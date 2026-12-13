import { readFileSync, existsSync } from 'node:fs'
const run = process.argv[2]
const out = []
for (const tag of ['d1a', 'd1b']) for (let i = 1; i <= 3; i++) {
  const f = `${run}\\${tag}-${i}.json`
  const j = JSON.parse(readFileSync(f, 'utf8')); const d = j.data
  const marks = Object.fromEntries(d.marks.map(m => [m[0], m[1]]))
  out.push(`## ${tag}-${i}  nowAtInstall=${j.nowAtInstall}`)
  out.push('marks: ' + d.marks.map(m => `${m[0]}=${m[1]}`).join(', '))
  out.push('paint: ' + JSON.stringify(d.paint))
  out.push('longtasks(start,dur): ' + d.lt.map(x => `(${x[0]},${x[1]})`).join(' '))
  const ls = marks['loadedStore-set']
  out.push(`loadedStore-set=${ls} home-first-frame=${marks['home-first-frame']}`)
  if (ls !== undefined) out.push('longtasks starting within [ls-50, ls+800]: ' + d.lt.filter(x => x[0] >= ls - 50 && x[0] <= ls + 800).map(x => `(${x[0]},${x[1]})`).join(' '))
  const pf = `${run}\\${tag}-${i}.cpuprofile`
  if (existsSync(pf)) {
    const p = JSON.parse(readFileSync(pf, 'utf8'))
    const nodes = new Map(p.nodes.map(n => [n.id, n]))
    const t0 = p.startTime // microseconds
    const self = new Map(); const per = {}
    let t = t0
    const byFn = (name) => per[name] ??= []
    for (let k = 0; k < p.samples.length; k++) {
      t += p.timeDeltas[k]
      const n = nodes.get(p.samples[k]); const nm = n.callFrame.functionName || '(anon)'
      const key = nm + ' @' + n.callFrame.url.split('/').pop() + ':' + n.callFrame.lineNumber + ':' + n.callFrame.columnNumber
      const dt = (p.timeDeltas[k + 1] ?? 1000) / 1000
      self.set(key, (self.get(key) || 0) + dt)
      if (nm === 'Oe' || nm === 'se') byFn(nm).push([Math.round((t - t0) / 1000), dt])
    }
    out.push(`profile: samples=${p.samples.length} durationMs=${Math.round((p.endTime - p.startTime) / 1000)} (profile time 0 = profile start; page time offset = profileStartPage ${j.profileStartPage})`)
    for (const nm of ['Oe', 'se']) {
      const a = per[nm] || []
      const tot = a.reduce((s, x) => s + x[1], 0)
      out.push(`self '${nm}': samples=${a.length} total=${tot.toFixed(1)} ms; first/last profile-ms ${a.length ? a[0][0] + '/' + a[a.length - 1][0] : '-'}`)
    }
    out.push('top8 self: ' + [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(e => `${e[0]}=${e[1].toFixed(1)}`).join(' | '))
  }
  out.push('')
}
console.log(out.join('\n'))
