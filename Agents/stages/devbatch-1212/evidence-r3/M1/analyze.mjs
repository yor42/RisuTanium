import fs from 'node:fs'
const arms = { w: 1797126679203, m: 1797127231084, w2: 1797127418362 }
for (const [tag, yes] of Object.entries(arms)) {
  console.log('=== arm', tag)
  const lines = fs.readFileSync(`${tag}-poll.log`, 'utf8').split('\n').filter(l => /^\d+ \{/.test(l))
  const first = {}; let home = null
  for (const l of lines) { const e = Number(l.slice(0, 13)); const o = JSON.parse(l.slice(14)); for (const s of o.s) if (!(s in first)) first[s] = e; if (o.ch && e > yes && !home) home = e }
  const ks = Object.entries(first).filter(([, e]) => e >= yes - 3000)
  console.log('steps (epoch first seen, after yes):', JSON.stringify(ks.map(([k, e]) => [k, e - yes])))
  console.log('home ms after yes', home - yes)
  const ring = fs.readFileSync(`${tag}-ringhist.log`, 'utf8').trim().split('\n'); const lastR = [...ring].reverse().find(l => /restore rtb blocks/.test(l)); const re = Number(lastR.slice(0, 13)); const arr = JSON.parse(lastR.slice(14))
  const endT = arr[arr.length-1].t; const off = re - endT
  console.log('ring notes:'); arr.forEach(x => console.log('  ', x.t, x.phase))
  console.log('offset epoch-paget ~', off)
  const lt = JSON.parse(fs.readFileSync(`${tag}-lt.json`, 'utf8')); const w0 = yes - off; const w1 = home - off
  const win = lt.filter(([s, d]) => s >= w0 - 200 && s <= w1 + 200)
  console.log('lt total', lt.length, 'in window', win.length, 'window page-t', w0, w1)
  console.log('top5', JSON.stringify([...win].sort((a, b) => b[1] - a[1]).slice(0, 5)))
}


