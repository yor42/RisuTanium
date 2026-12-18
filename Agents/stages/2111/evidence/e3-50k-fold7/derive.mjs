import fs from 'node:fs'
const [,, tfile, pfile] = process.argv
const rows = []; let bad = 0
for (const l of fs.readFileSync(tfile, 'utf8').split('\n')) { if (!l.trim()) continue; try { rows.push(JSON.parse(l)) } catch { bad++ } }
const prof = JSON.parse(fs.readFileSync(pfile, 'utf8'))
const runId = rows.find(r => r.type === 'header').runId
const mine = rows.filter(r => r.runId === runId)
const by = t => mine.filter(r => r.type === t)
const hdr = by('header')[0], end = by('end')[0], series = by('series'), ticks = by('tick'), natives = by('native')
const out = {}
out.rows = { total: rows.length, unparsable: bad, byType: Object.fromEntries(['header','series','tick','native','event','end'].map(t => [t, by(t).length])) }
out.profile = prof
out.hdr = hdr
const elapsedT = end.t - hdr.t, elapsedPt = end.pt - hdr.pt
out.elapsed = { tMs: elapsedT, ptMs: elapsedPt, profileMs: prof.finishedAt - prof.startedAt }
const n = end.done.entries
out.filesPerS = n / (elapsedT / 1000)
out.MiBps = end.done.bytes / 1048576 / (elapsedT / 1000)
const p = end.page, per = k => ({ n: p[k].n, totalMs: p[k].ms, perEntryMs: p[k].ms / n, perCallMs: p[k].ms / (p[k].n || 1), maxMs: p[k].maxMs })
out.page = Object.fromEntries(Object.keys(p).map(k => [k, per(k)]))
const fin = natives.filter(r => r.totals).at(-1)
out.finalNative = Object.fromEntries(Object.entries(fin.totals).map(([k, v]) => [k, { n: v.n, totalMs: v.us / 1000, perCallUs: v.n ? v.us / v.n : 0, maxMs: v.maxUs / 1000 }]))
out.finalNativeElapsed = fin.elapsedMs
out.nativeFinalNullRow = natives.filter(r => r.final).map(r => ({ final: r.final, hasTotals: !!r.totals }))
// series windows
let prev = { entries: 0, at: hdr.pt, totals: null }
out.windows = series.map(s => {
  const dEnt = s.entries - prev.entries, dMs = s.at - prev.at
  const g = k => s.totals[k].ms - (prev.totals ? prev.totals[k].ms : 0)
  const w = { entries: s.entries, filesPerS: dEnt / (dMs / 1000), sourceReadPerEntryMs: g('sourceRead') / dEnt, sourceReadPerSliceMs: g('sourceRead') / (dEnt * 3), entryPerEntryMs: g('entry') / dEnt, addWaitPerEntryMs: g('addWait') / dEnt, crcPerEntryMs: g('crc') / dEnt }
  prev = s; return w
})
out.dirSyncMaxMs = fin.totals.dirSync.maxUs / 1000
out.events = by('event')
out.tickCount = ticks.length
out.skippedTicksLast = ticks.at(-1)?.skippedTicks
out.endFaults = end.faults
out.endOutcome = end.outcome
console.log(JSON.stringify(out, null, 1))
