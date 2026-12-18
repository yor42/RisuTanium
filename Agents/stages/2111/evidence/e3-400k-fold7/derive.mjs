// node derive.mjs restore-timing.jsonl restore-profile.json [runId]   (runId defaults to the profile's runId)
// Rows are keyed by type and runId; a file may hold more than one run appended (E3 runbook section 8). Unparsable lines are skipped.
import fs from 'node:fs'
const [,, tfile, pfile, runArg] = process.argv
const all = []; let bad = 0
for (const l of fs.readFileSync(tfile, 'utf8').split('\n')) { if (!l.trim()) continue; try { all.push(JSON.parse(l)) } catch { bad++ } }
const prof = JSON.parse(fs.readFileSync(pfile, 'utf8'))
const runId = runArg ?? prof.runId
const mine = all.filter(r => r.runId === runId)
const by = t => mine.filter(r => r.type === t)
const hdr = by('header')[0], end = by('end')[0], series = by('series'), ticks = by('tick'), natives = by('native'), events = by('event')
const rel = r => ((r.pt ?? r.at) - hdr.pt) / 1000 // seconds on the page clock since the header row (series rows carry `at`, the others `pt`)
const r2 = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const out = {}
const runs = {}; for (const r of all) { runs[r.runId] = runs[r.runId] ?? {}; runs[r.runId][r.type] = (runs[r.runId][r.type] ?? 0) + 1 }
out.runs = runs; out.unparsable = bad; out.analysedRun = runId
out.profile = prof; out.header = hdr
const n = end.done.entries
const wallT = (end.t - hdr.t) / 1000, wallPt = (end.pt - hdr.pt) / 1000
out.wall = { tS: wallT, ptS: wallPt, profileS: (prof.finishedAt - prof.startedAt) / 1000, minutes: wallT / 60 }
out.avg = { entries: n, bytes: end.done.bytes, filesPerS: n / wallT, MiBps: end.done.bytes / 1048576 / wallT, msPerFile: wallT * 1000 / n, outcome: end.outcome, faults: end.faults, skippedTicks: end.skippedTicks }
out.bytesTotalGB = hdr.bytesTotal / 1e9; out.sourceSizeGB = hdr.sourceSize / 1e9; out.meanEntryBytes = hdr.bytesTotal / hdr.assets
const per = (p, k) => ({ n: p[k].n, totalS: p[k].ms / 1000, perEntryMs: p[k].ms / n, perCallMs: p[k].ms / (p[k].n || 1), maxMs: p[k].maxMs })
out.pageTotals = Object.fromEntries(Object.keys(end.page).map(k => [k, per(end.page, k)]))
// events
out.events = events.map(e => ({ atS: r2(rel(e), 3), ...(e.ev === 'visibility' ? { ev: e.ev, state: e.state } : { ev: e.ev, level: e.level, charging: e.charging }) }))
const vis = events.filter(e => e.ev === 'visibility')
const hidden = [], visibleAt = []
for (let i = 0; i < vis.length; i++) if (vis[i].state === 'hidden') { const nx = vis[i + 1]; hidden.push({ fromS: rel(vis[i]), toS: nx ? rel(nx) : null, durS: nx ? rel(nx) - rel(vis[i]) : null }) }
out.hidden = hidden
const big = hidden.reduce((a, b) => (b.durS > a.durS ? b : a))
// progress points (page clock): header, series, ticks, end
const pts = [{ s: 0, e: 0, src: 'header' }, ...series.map(s => ({ s: rel(s), e: s.entries, src: 'series' })), ...ticks.map(t => ({ s: rel(t), e: t.done.entries, src: 'tick' })), { s: wallPt, e: n, src: 'end' }].sort((a, b) => a.s - b.s)
const entriesAt = s => { let lo = pts[0], hi = pts.at(-1); for (const p of pts) { if (p.s <= s) lo = p; if (p.s >= s) { hi = p; break } } const span = hi.s - lo.s; return { lo, hi, interp: span ? lo.e + (hi.e - lo.e) * (s - lo.s) / span : lo.e } }
const a = entriesAt(big.fromS), b = entriesAt(big.toS)
out.phases = {
  bigHidden: big,
  before: { fromS: 0, toS: big.fromS, entriesInterp: a.interp, bracket: [a.lo, a.hi] },
  during: { entriesInterp: b.interp - a.interp, atEnd: { bracket: [b.lo, b.hi] } },
  after: { fromS: big.toS, toS: wallPt, entries: n - b.interp, bracket: [b.lo, b.hi] },
}
out.phases.before.filesPerS = a.interp / big.fromS
out.phases.during.filesPerS = (b.interp - a.interp) / big.durS
out.phases.after.filesPerS = (n - b.interp) / (wallPt - big.toS)
out.phases.afterVisibleWallS = wallPt - big.toS
out.phases.activeWallS_excl_hidden = wallPt - big.durS
out.phases.avg_excl_hidden_filesPerS = n / (wallPt - big.durS)
// 5,000-entry windows
let prev = { entries: 0, at: hdr.pt, totals: null, rel: 0 }
const wins = series.map(s => {
  const dE = s.entries - prev.entries, dS = (s.at - prev.at) / 1000
  const g = k => s.totals[k].ms - (prev.totals ? prev.totals[k].ms : 0)
  const w = { entries: s.entries, fromS: r2(prev.rel, 1), toS: r2(rel(s), 1), durS: r2(dS, 2), filesPerS: r2(dE / dS, 1), srcPerSliceMs: r2(g('sourceRead') / (dE * 3), 3), entryPerEntryMs: r2(g('entry') / dE, 3), crcPerEntryMs: r2(g('crc') / dE, 3), addWaitPerEntryMs: r2(g('addWait') / dE, 3), sinkPerEntryMs: r2(g('sink') / dE, 3), flightWaitMs: r2(g('flightWait'), 1), batchPerCallMs: r2(g('batchCall') / (s.totals.batchCall.n - (prev.totals ? prev.totals.batchCall.n : 0) || 1), 1), maxSrcMsCum: r2(s.totals.sourceRead.maxMs, 1), maxAddWaitMsCum: r2(s.totals.addWait.maxMs, 1), maxBatchMsCum: r2(s.totals.batchCall.maxMs, 1), overlapsBigHidden: prev.rel < big.toS && rel(s) > big.fromS }
  prev = { entries: s.entries, at: s.at, totals: s.totals, rel: rel(s) }; return w
})
out.windows = wins
// ticks (cumulative -> per-interval deltas)
let pt0 = { rel: 0, entries: 0, page: null }
out.tickIntervals = ticks.map(t => {
  const dE = t.done.entries - pt0.entries, dS = rel(t) - pt0.rel
  const g = k => t.page[k].ms - (pt0.page ? pt0.page[k].ms : 0)
  const row = { toS: r2(rel(t), 1), durS: r2(dS, 1), entries: dE, filesPerS: r2(dE / dS, 1), srcPerSliceMs: dE ? r2(g('sourceRead') / (dE * 3), 3) : null, addWaitPerEntryMs: dE ? r2(g('addWait') / dE, 3) : null, crcPerEntryMs: dE ? r2(g('crc') / dE, 3) : null, flightWaitMs: r2(g('flightWait'), 1), batchPerCallMs: r2(g('batchCall') / ((t.page.batchCall.n - (pt0.page ? pt0.page.batchCall.n : 0)) || 1), 1), dueLateMs: t.pt - t.dueAt, skippedTicks: t.skippedTicks }
  pt0 = { rel: rel(t), entries: t.done.entries, page: t.page }; return row
})
// the cumulative-mean trap: per-call mean of sourceRead at the ticks versus the interval value
out.cumSrcMeanPerSliceMs = ticks.map(t => ({ entries: t.done.entries, cumMeanMs: r2(t.page.sourceRead.ms / t.page.sourceRead.n, 3) })).concat([{ entries: n, cumMeanMs: r2(end.page.sourceRead.ms / end.page.sourceRead.n, 3) }])
// one-call stall: where the maxMs of sourceRead first jumps
out.maxSrcFirstSeen = series.find(s => s.totals.sourceRead.maxMs > 10000) && { entries: series.find(s => s.totals.sourceRead.maxMs > 10000).entries, atS: rel(series.find(s => s.totals.sourceRead.maxMs > 10000)), maxMs: series.find(s => s.totals.sourceRead.maxMs > 10000).totals.sourceRead.maxMs }
out.maxSrcFirstSeenTick = ticks.find(t => t.page.sourceRead.maxMs > 10000) && { entries: ticks.find(t => t.page.sourceRead.maxMs > 10000).done.entries, atS: rel(ticks.find(t => t.page.sourceRead.maxMs > 10000)) }
out.maxOthers = { addWaitMaxMs: end.page.addWait.maxMs, batchMaxMs: end.page.batchCall.maxMs, invokeMaxMs: end.page.invoke.maxMs, crcMaxMs: end.page.crc.maxMs, sinkMaxMs: end.page.sink.maxMs, yieldMaxMs: end.page.yield.maxMs, flightWait: end.page.flightWait }
// excluding the single largest source-read call
out.srcExclMax = { totalS: (end.page.sourceRead.ms - end.page.sourceRead.maxMs) / 1000, perSliceMs: (end.page.sourceRead.ms - end.page.sourceRead.maxMs) / (end.page.sourceRead.n - 1) }
// post-resume windows only (after the big hidden span): aggregate per-slice, per-entry
const after = wins.filter(w => w.fromS >= big.toS)
out.afterWindows = { count: after.length, first: after[0], last: after.at(-1) }
// native
const nat = natives.filter(r => r.totals)
const fin = nat.filter(r => r.final).at(-1) ?? nat.at(-1)
const stages = ['create', 'write', 'sync', 'rename', 'dirSync']
out.nativeFinal = { elapsedMs: fin.elapsedMs, sumsS: Object.fromEntries(stages.map(k => [k, fin.totals[k].us / 1e6])), perCallUs: Object.fromEntries(stages.map(k => [k, fin.totals[k].us / fin.totals[k].n])), n: Object.fromEntries(stages.map(k => [k, fin.totals[k].n])), maxMs: Object.fromEntries(stages.map(k => [k, fin.totals[k].maxUs / 1000])) }
out.nativeFinal.stageSumS = stages.reduce((s, k) => s + fin.totals[k].us / 1e6, 0)
out.nativeFinal.syncSumOverWall = fin.totals.sync.us / 1e6 / wallT
out.nativeFinal.syncSumOverActiveWall = fin.totals.sync.us / 1e6 / (wallPt - big.durS)
out.nativeRowsWithTotals = nat.length
let pn = null
const natIntervals = nat.filter(r => !(r.final && pn && r.totals.create.n === pn.totals.create.n)).map(r => {
  const cur = r, d = k => cur.totals[k].us - (pn ? pn.totals[k].us : 0), dn = k => cur.totals[k].n - (pn ? pn.totals[k].n : 0)
  const row = { toS: r2(rel(r), 1), durS: r2(rel(r) - (pn ? rel(pn) : 0), 1), files: dn('create'), filesPerS: r2(dn('create') / (rel(r) - (pn ? rel(pn) : 0)), 1), ...Object.fromEntries(stages.map(k => [k + 'Us', dn(k) ? r2(d(k) / dn(k), 1) : null])), dirSyncCalls: dn('dirSync') }
  pn = r; return row
})
out.nativeIntervals = natIntervals
// cumulative per-file native means at the first row and at the final row (the 50k comparison)
out.nativeCumAtRows = nat.filter((r, i) => [0, 1, 2].includes(i) || r.final).map(r => ({ toS: r2(rel(r), 1), files: r.totals.create.n, createUs: r2(r.totals.create.us / r.totals.create.n, 1), renameUs: r2(r.totals.rename.us / r.totals.rename.n, 1), syncUs: r2(r.totals.sync.us / r.totals.sync.n, 1) }))
// bands of the series: aggregate cumulative totals between two series rows (a = 0 means the start)
const rowAt = e => (e === 0 ? { entries: 0, at: hdr.pt, totals: null } : series.find(s => s.entries === e))
const band = (a, b) => {
  const A = rowAt(a), B = rowAt(b), dE = b - a, dS = (B.at - A.at) / 1000
  const g = k => B.totals[k].ms - (A.totals ? A.totals[k].ms : 0)
  return { fromEntries: a, toEntries: b, fromS: r2((A.at - hdr.pt) / 1000, 1), toS: r2((B.at - hdr.pt) / 1000, 1), filesPerS: r2(dE / dS, 1), srcPerSliceMs: r2(g('sourceRead') / (dE * 3), 3), crcPerEntryMs: r2(g('crc') / dE, 3), addWaitPerEntryMs: r2(g('addWait') / dE, 3), sinkPerEntryMs: r2(g('sink') / dE, 3), entryPerEntryMs: r2(g('entry') / dE, 3), pageLoopPerEntryMs: r2((g('entry') + g('addWait') + g('yield')) / dE, 3), wallPerEntryMs: r2(dS * 1000 / dE, 3) }
}
out.bands = { start_5k_20k: band(5000, 20000), pre_hidden_50k_70k: band(50000, 70000), ramp_80k_95k_incl_stall: band(80000, 95000), resume_first_100k_120k: band(95000, 120000), plateau_125k_215k: band(120000, 215000), late_300k_400k: band(300000, 400000), all_5k_400k: band(5000, 400000) }
const ratio = (x, y) => ({ crc: r2(y.crcPerEntryMs / x.crcPerEntryMs), src: r2(y.srcPerSliceMs / x.srcPerSliceMs), addWait: r2(y.addWaitPerEntryMs / x.addWaitPerEntryMs), sink: r2(y.sinkPerEntryMs / x.sinkPerEntryMs), wallPerEntry: r2(y.wallPerEntryMs / x.wallPerEntryMs) })
out.ratios = { late_over_start: ratio(out.bands.start_5k_20k, out.bands.late_300k_400k), plateau_over_start: ratio(out.bands.start_5k_20k, out.bands.plateau_125k_215k), resumeFirst_over_start: ratio(out.bands.start_5k_20k, out.bands.resume_first_100k_120k) }
// the hidden span in numbers: entries by bracket, rate range, slowdown factors
{
  const lo = 75000, hi = 80000, tv = ticks.find(t => Math.abs(rel(t) - big.toS) < 0.1), endE = tv.done.entries
  const wStall = wins.find(w => w.entries === 95000)
  out.hiddenSpan = { entriesAtResume: endE, entriesDuringRange: [endE - hi, endE - lo], filesPerSRange: [(endE - hi) / big.durS, (endE - lo) / big.durS], interpFilesPerS: out.phases.during.filesPerS, ratiosVsPreHidden: [out.bands.pre_hidden_50k_70k.filesPerS / ((endE - lo) / big.durS), out.bands.pre_hidden_50k_70k.filesPerS / ((endE - hi) / big.durS)], ratiosVsPlateau: [out.bands.plateau_125k_215k.filesPerS / ((endE - lo) / big.durS), out.bands.plateau_125k_215k.filesPerS / ((endE - hi) / big.durS)], stallWindow95k: wStall, stallWindowRatioVsPre: out.bands.pre_hidden_50k_70k.filesPerS / wStall.filesPerS }
}
// the stalled call: when it ended relative to the visible event, and the window without it
{
  const w = series.find(s => s.entries === 95000), pw = series.find(s => s.entries === 90000), tv = ticks.find(t => Math.abs(rel(t) - big.toS) < 0.1)
  const dE = 5000, srcWinMs = w.totals.sourceRead.ms - pw.totals.sourceRead.ms, maxMs = w.totals.sourceRead.maxMs, winS = (w.at - pw.at) / 1000
  out.stall = { maxSourceReadMs: maxMs, maxSourceReadS: maxMs / 1000, maxInTickAtVisibleMs: tv.page.sourceRead.maxMs, windowFromS: rel(pw), windowEndS: rel(w), visibleS: big.toS, windowEndAfterVisibleS: rel(w) - big.toS, windowDurS: winS, windowDurExclStallS: winS - maxMs / 1000, windowFilesPerSExclStall: dE / (winS - maxMs / 1000), windowSrcPerSliceExclStallMs: (srcWinMs - maxMs) / (dE * 3 - 1), stallShareOfHiddenSpan: maxMs / 1000 / big.durS, impliedStartIfEndedAtVisibleS: big.toS - maxMs / 1000, impliedStartIfEndedAtWindowEndS: rel(w) - maxMs / 1000 }
}
// timer rows inside the hidden span
{
  const inside = r => rel(r) > big.fromS && rel(r) < big.toS - 0.5
  const tin = ticks.filter(inside).map(t => r2(rel(t), 1)), nin = natives.filter(inside).map(r => r2(rel(r), 1)), tr = ticks.find(t => rel(t) >= big.toS - 0.5)
  out.silence = { ticksInsideHidden: tin, nativeRowsInsideHidden: nin.length, lastNativeBeforeResumeS: nin.at(-1), firstTickAtResumeS: r2(rel(tr), 1), dueLateAtResumeTickMs: tr.pt - tr.dueAt }
}
// cumulative source-read means (the cumulative-mean trap)
{
  const s95 = series.find(s => s.entries === 95000)
  out.cumSrc = { at95kPerEntryMs: s95.totals.sourceRead.ms / 95000, atEndPerEntryMs: end.page.sourceRead.ms / n, at95kPerSliceMs: s95.totals.sourceRead.ms / (95000 * 3), atEndPerSliceMs: end.page.sourceRead.ms / (n * 3) }
}
// native cumulative per-file means with the span from the last row at or before 90.7 s to the first row at or after 509.9 s removed
{
  const b = nat.filter(r => rel(r) <= 90.7).at(-1), a = nat.find(r => rel(r) >= 509.9), ex = {}
  for (const k of ['create', 'write', 'sync', 'rename']) ex[k + 'Us'] = r2(((fin.totals[k].us - a.totals[k].us) + b.totals[k].us) / ((fin.totals[k].n - a.totals[k].n) + b.totals[k].n), 1)
  out.nativeExclSpan = { excludedFromS: r2(rel(b), 1), excludedToS: r2(rel(a), 1), filesExcluded: a.totals.create.n - b.totals.create.n, ...ex }
  const h = nat.find(r => rel(r) >= 497.0), span = {}
  for (const k of ['create', 'write', 'sync', 'rename', 'dirSync']) span[k] = { calls: h.totals[k].n - b.totals[k].n, sumS: (h.totals[k].us - b.totals[k].us) / 1e6 }
  out.nativeInHiddenSpan = { fromS: r2(rel(b), 1), toS: r2(rel(h), 1), ...span }
}
out.pageLoop = { sumS: (end.page.entry.ms + end.page.addWait.ms + end.page.yield.ms) / 1000, overWall: (end.page.entry.ms + end.page.addWait.ms + end.page.yield.ms) / 1000 / wallPt }
console.log(JSON.stringify(out, null, 1))
