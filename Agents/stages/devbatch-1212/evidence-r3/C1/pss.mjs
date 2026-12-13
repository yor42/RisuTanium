import fs from 'node:fs'
const arms = { w: [1797126679203, 'mem-w.log', 28432], m: [1797127231084, 'mem2-m.log', 21850], w2: [1797127418362, 'mem2-w2.log', 21736] }
const day = new Date(1797126679203); 
for (const [tag, [yes, f, home]] of Object.entries(arms)) {
  const rows = fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).filter(l => /^\d\d:/.test(l)).map(l => { const m = l.match(/^(\d\d):(\d\d):(\d\d)\.(\d+) (.*)$/); const d = new Date(day); d.setHours(+m[1], +m[2], +m[3], +m[4]); return { e: d.getTime(), rest: m[5] } })
  const val = (r) => { if (tag === 'w') { const x = r.rest.split(/\s+/); return { app: Number(x[1]) } } const o = {}; for (const m of r.rest.matchAll(/(\S+?):(\d+)=(\d+)/g)) o[m[1].startsWith('sandboxed') ? 'rend' : 'app'] = Number(m[3]); return o }
  const sum = (sel) => { const v = sel.map(val); const mm = (k) => { const a = v.map(x => x[k]).filter(x => x != null); return a.length ? [Math.min(...a), Math.max(...a), a.length] : null }; return { app: mm('app'), rend: mm('rend') } }
  console.log(tag, 'ALL samples', JSON.stringify(sum(rows)))
  console.log(tag, 'WINDOW(yes-5s..home+5s)', JSON.stringify(sum(rows.filter(r => r.e >= yes - 5000 && r.e <= yes + home + 5000))))
  console.log(tag, 'WINDOW rows', rows.filter(r => r.e >= yes - 5000 && r.e <= yes + home + 5000).map(r => (r.e - yes) + ':' + r.rest).join(' || '))
}

