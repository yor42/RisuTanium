// Judges the #1709 S5 rows from the host-recorded marks and the page read-backs. Pure functions + a small CLI.
//   node verdict-s5.mjs --kind kill --row t1|t2 --drive d.json --post p.json --pid-before P --pid-after P --out v.json
//   node verdict-s5.mjs --kind late --drive d.json --late l.json --pid-before P --pid-after P --out v.json
//   node verdict-s5.mjs --kind m --staged s.json --base64 b.json --out v.json
//   node verdict-s5.mjs --kind h --start s.json --write w.json --final f.json --home-ms N --write-ms N --out v.json
//   node verdict-s5.mjs --kind pickunits --capture cap.json --out units.json
//   node verdict-s5.mjs --kind u --capture cap.json [--after after.json] [--build pr|rs] --out v.json
//   node verdict-s5.mjs --kind d --captures a.json,b.json [--stats s.json] --out v.json
// Statuses (row level): PASS, FAIL, NOT RUN, INCOMPLETE. Attempt outcomes of the kill rows: HIT-PASS, HIT-FAIL, MISS, SAFETY-FAIL, NO-DATA.
import { readFileSync, writeFileSync } from 'node:fs'
const MIB = 1048576
const jr = (p) => JSON.parse(readFileSync(p, 'utf8').replace(new RegExp('^' + String.fromCharCode(0xFEFF)), ''))
export const WANT_MISSING = 'no staged chunk for this write id and offset'
export const median = (xs) => { const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2 }
const parseMark = (marks, prefix) => { const m = marks.find((x) => x.startsWith(prefix)); if (!m) return null; try { return JSON.parse(m.slice(prefix.length)) } catch (e) { return null } }

// R-T1 (hold in beforeCommit, 'commit 1 sent' mark, kill) and R-T2 (hold in onCommitAnswered, kill).
export function judgeKill(row, drive, post, pidBefore, pidAfter) {
  const marks = drive.marks.map((m) => m.text)
  const has = (t) => marks.includes(t)
  const notes = []
  const old = parseMark(marks, 'old ')
  const act = drive.actions.find((x) => x.label === 'kill')
  let landing = has('ack 1') && has('commit 1 sent') && marks.some((m) => m.startsWith('meta '))
  if (row === 't1') landing = landing && !has('commit 1 answered')
  if (row === 't2') landing = landing && has('commit 1 answered')
  // The one frame must be the store2 batch frame itself: its length is the length encodeStore2PutFrames gives.
  const routeOk = !!old && typeof old.expect === 'number' && old.length === old.expect && old.offset === 0
  if (!routeOk) { landing = false; notes.push('the posted frame is not the store2 batch frame (length ' + (old ? old.length : 'no old mark') + ', expected ' + (old ? old.expect : '?') + ')') }
  if (!act) { landing = false; notes.push('no kill was issued: the trigger mark never arrived') }
  else if (act.exit !== 0) { landing = false; notes.push('guard force-stop exit ' + act.exit) }
  if (drive.disconnectedAt === null) { landing = false; notes.push('no CDP disconnect: the page was still connected') }
  if (drive.timedOut) { landing = false; notes.push('driver timeout') }
  const keys = post && post.keys ? post.keys : null
  const unread = !keys || !keys.length
  const wrong = !unread && keys.some((k) => k.present && !k.exact)
  const anyPresent = !unread && keys.some((k) => k.present)
  const allExact = !unread && keys.every((k) => k.exact)
  const tmpPresent = !!(post && post.tmpPresent)
  let outcome
  if (unread) outcome = 'NO-DATA'
  else if (wrong) outcome = 'SAFETY-FAIL'
  else if (!landing) outcome = 'MISS'
  else if (row === 't1') outcome = (anyPresent || tmpPresent) ? 'HIT-FAIL' : 'HIT-PASS'
  else outcome = allExact ? 'HIT-PASS' : 'HIT-FAIL'
  const meta = (drive.marks.find((m) => m.text.startsWith('meta ')) || null)
  return { row: 'R-' + row.toUpperCase(), outcome, landing, routeOk, ackedZeroBeforeKill: has('ack 1'), keysPresent: keys ? keys.filter((k) => k.present).length : null, keysExact: keys ? keys.filter((k) => k.exact).length : null,
    keyCount: keys ? keys.length : null, tmpPresent, tmpProbe: post ? post.tmp : null, stageStatusAfter: post ? post.stageStatus : null, pidChanged: pidBefore !== pidAfter, pidBefore, pidAfter,
    id: meta ? JSON.parse(meta.text.slice(5)).id : null, frameLength: old ? old.length : null, killIssuedAt: act ? act.issuedAt : null, disconnectedAt: drive.disconnectedAt,
    marks: drive.marks.map((m) => m.hostT + ' ' + m.text), notes }
}

// R-T3: hold in beforeCommit, reload, then the late commit.
export function judgeLate(drive, late, pidBefore, pidAfter) {
  const marks = drive.marks.map((m) => m.text)
  const has = (t) => marks.includes(t)
  const notes = []
  const old = parseMark(marks, 'old ')
  let landing = has('ack 1') && has('commit 1 sent') && !has('commit 1 answered') && !!old
  if (old && !(typeof old.expect === 'number' && old.length === old.expect)) { landing = false; notes.push('the posted frame is not the store2 batch frame') }
  if (drive.reloadAt === null) { landing = false; notes.push('no reload was issued') }
  else if (drive.reloadAnswer !== 'ok') { landing = false; notes.push('reload answer was ' + drive.reloadAnswer) }
  if (drive.timedOut) { landing = false; notes.push('driver timeout') }
  const samePid = pidBefore !== 'none' && pidBefore === pidAfter
  const unread = !late || !late.late
  const wrong = !unread && late.keys && late.keys.some((k) => k.present && !k.exact)
  let outcome
  if (unread) outcome = 'NO-DATA'
  else if (wrong) outcome = 'SAFETY-FAIL'
  else if (!landing) outcome = 'MISS'
  else outcome = (late.pass && samePid) ? 'HIT-PASS' : 'HIT-FAIL'
  return { row: 'R-T3', outcome, landing, samePid, pidBefore, pidAfter, lateRejected: late && late.late ? late.late.rejected : null, lateError: late && late.late ? late.late.error || null : null,
    lateTextExact: late && late.late ? !!late.late.exact : null, anyKeyPresent: late ? late.anyPresent : null, stageStatusAfter: late ? late.stageStatus : null,
    marks: drive.marks.map((m) => m.hostT + ' ' + m.text), notes }
}

// Row summary of a hit row: PASS only with `want` hits and no failure; FAIL on any HIT-FAIL / SAFETY-FAIL; otherwise INCOMPLETE.
export function summarizeHits(row, want, outcomes) {
  const got = outcomes.filter((o) => o === 'HIT-PASS' || o === 'HIT-FAIL').length
  const failed = outcomes.some((o) => o === 'HIT-FAIL' || o === 'SAFETY-FAIL')
  const unread = outcomes.some((o) => o === 'NO-DATA-UNREAD')
  const status = failed ? 'FAIL' : (got >= want && outcomes.filter((o) => o === 'HIT-PASS').length >= want) ? 'PASS' : 'INCOMPLETE'
  return { row, want, hits: got, attempts: outcomes.length, outcomes, failed, unread, status, safety: true }
}

// DV-s5m: per arm and size the medians; per size whether the staged arm was slower than the base64 arm (page wall median).
export function summarizeArm(arm) {
  return (arm && arm.sizes ? arm.sizes : []).map((z) => {
    const a = z.accepted
    return { label: z.label, bytes: z.bytes, frameBytes: z.frameBytes, n: a.length, tries: a.length + z.discarded.length,
      shareMedian: median(a.map((x) => x.share)), shareMin: a.length ? Math.min(...a.map((x) => x.share)) : null, shareMax: a.length ? Math.max(...a.map((x) => x.share)) : null,
      wallMedianMs: median(a.map((x) => x.wallMs)), commandMedianMs: median(a.map((x) => x.commandUs / 1000)), bridgeMedianMs: median(a.map((x) => x.bridgeMs)),
      rafMedianMs: median(a.map((x) => x.raf.maxGapMs)), rafMaxMs: a.length ? Math.max(...a.map((x) => x.raf.maxGapMs)) : null }
  })
}
export function judgeM(staged, base64, wantN) {
  const s = summarizeArm(staged), b = summarizeArm(base64)
  const sizes = s.map((z) => {
    const o = b.find((x) => x.label === z.label) || null
    return { label: z.label, staged: z, base64: o, stagedSlower: o && z.wallMedianMs !== null && o.wallMedianMs !== null ? z.wallMedianMs > o.wallMedianMs : null }
  })
  const complete = sizes.length > 0 && sizes.every((z) => z.staged.n >= wantN && z.base64 && z.base64.n >= wantN)
  const slower = sizes.filter((z) => z.stagedSlower === true).map((z) => z.label)
  return { row: 'DV-s5m', soft: true, status: complete ? 'PASS' : 'INCOMPLETE', n: wantN, sizes, slowerSizes: slower,
    note: 'staged command.us holds no decode: its share is not a lower bound; a size where staged is slower than base64 goes to the maintainer (O-1)' }
}

// DV-s5h
export function judgeH(start, write, final, homeMs, writeMs) {
  const notes = []
  const rec = final && final.rec ? final.rec : null
  if (!rec) return { row: 'DV-s5h', status: 'INCOMPLETE', notes: ['no final recorder read'], pass: false, safety: true }
  if (!start || start.on !== true) notes.push('the probe was not on before the hide: the row proves nothing')
  const wroteHidden = rec.writeVis === 'hidden'
  if (!wroteHidden) notes.push('the page was not hidden at the call (' + rec.writeVis + ')')
  const within = typeof homeMs === 'number' && typeof writeMs === 'number' ? (writeMs - homeMs) <= 30000 && writeMs >= homeMs : null
  if (within === false) notes.push('the write was issued more than 30 s after HOME')
  const postsAfterWrite = rec.posts.slice(rec.postsBeforeWrite || 0).length
  const hiddenPosts = rec.posts.filter((p) => p.vis === 'hidden').length
  const dStaged = rec.statsBefore && rec.statsAfter ? rec.statsAfter.staged - rec.statsBefore.staged : null
  const dCalls = rec.statsBefore && rec.statsAfter ? rec.statsAfter.calls - rec.statsBefore.calls : null
  const results = Array.isArray(rec.result) ? rec.result : null
  const allOk = !!results && results.length > 0 && results.every((r) => r === 'ok')
  const base64Calls = dCalls !== null && dStaged !== null ? dCalls - dStaged : null
  const exact = !!final.allExact
  const wrongBytes = (final.keys || []).some((k) => k.present && !k.exact)
  const pass = !!start && start.on === true && wroteHidden && within !== false && postsAfterWrite === 0 && hiddenPosts === 0 && dStaged === 0 && base64Calls === 1 && allOk && exact && !rec.error
  const status = wrongBytes ? 'FAIL' : pass ? 'PASS' : (wroteHidden && rec.done ? 'FAIL' : 'INCOMPLETE')
  return { row: 'DV-s5h', status, pass, safety: true, wroteHidden, within30s: within, framesAfterHide: postsAfterWrite, framesPostedHidden: hiddenPosts, stagedDelta: dStaged, base64Calls, outcomes: results, allOk, unitsExact: exact,
    error: rec.error, uiBulkSave: 'NOT RUN: the runner cannot drive a UI bulk save requested by the hide', notes }
}

// DV-s5u / DV-s5d: from the capture
export function s2Frames(cap) {
  const c = cap && cap.capture ? cap.capture : cap
  if (!c) return []
  const acks = new Map(); for (const a of c.acks || []) { if (!acks.has(a.seq)) acks.set(a.seq, a.status) }
  const inv = c.invokes || []
  const wrapped = !!(c.wrapped && c.wrapped.invoke)
  return (c.posts || []).filter((p) => p.s2).map((p) => {
    const ack = acks.has(p.seq) ? acks.get(p.seq) : null
    const commit = wrapped ? inv.find((i) => i.c === 'stage_commit_store2_units' && i.length === p.len) : null
    return { seq: p.seq, len: p.len, nUnits: p.nUnits, vis: p.vis, ack, acked0: ack === 0, commitSent: wrapped ? !!commit : null, commitOk: wrapped ? !!(commit && commit.phase === 'answered' && commit.ok === true) : null }
  })
}
// Units to read back after the restart: those of frames acked 0 and (when the invoke wrap worked) committed ok.
export function pickUnits(cap) {
  const c = cap && cap.capture ? cap.capture : cap
  const good = new Set(s2Frames(cap).filter((f) => f.acked0 && (f.commitOk === null || f.commitOk === true)).map((f) => f.seq))
  const out = []; const seen = new Set()
  for (const u of (c && c.units) || []) { if (good.has(u.seq) && !seen.has(u.key)) { seen.add(u.key); out.push({ key: u.key, bytes: u.bytes, sha: u.sha || null }) } }
  return out
}
export const BUCKETS = [[0, 65536, '<64K'], [65536, 262144, '64K-256K'], [262144, MIB, '256K-1M'], [MIB, 2 * MIB, '1M-2M'], [2 * MIB, 4 * MIB, '2M-4M'], [4 * MIB, 8 * MIB, '4M-8M'], [8 * MIB, Infinity, '>=8M']]
export function histogram(lens) { return BUCKETS.map(([lo, hi, label]) => ({ label, count: lens.filter((n) => n >= lo && n < hi).length })) }
export function judgeU(cap, after, build) {
  const c = cap && cap.capture ? cap.capture : null
  const notes = []
  if (!c) return { row: 'DV-s5u', status: 'INCOMPLETE', pass: false, safety: true, notes: ['no capture'] }
  const frames = s2Frames(cap)
  const wrapped = !!(c.wrapped && c.wrapped.invoke)
  if (build && build !== 'pr') notes.push('build is ' + build + ': the row is defined for the PR build')
  if (!wrapped) notes.push('invoke could not be wrapped: commits are not observed; the data check after the restart stands for the commit')
  if (frames.length === 0) return { row: 'DV-s5u', status: 'NOT RUN', pass: false, safety: true, reason: 'no store2 frame was posted by the UI action (O-1 evidence: batches stayed on base64 or below the floor)', frames: 0, base64Batches: wrapped ? (c.invokes || []).filter((i) => i.c === 'put_store2_units_b64').length : null, notes }
  const acked0 = frames.filter((f) => f.acked0)
  const committed = frames.filter((f) => f.acked0 && (f.commitOk === null || f.commitOk === true))
  const afterOk = after && after.units ? after.units : null
  const wrongBytes = !!afterOk && afterOk.some((u) => u.present && !u.exact)
  const exact = !!afterOk && afterOk.length > 0 && afterOk.every((u) => u.exact)
  const pass = acked0.length >= 1 && committed.length >= 1 && exact
  const status = wrongBytes || (afterOk && !exact && committed.length > 0) ? 'FAIL' : pass ? 'PASS' : acked0.length === 0 ? 'FAIL' : 'INCOMPLETE'
  if (!after) notes.push('no read-back after the restart')
  return { row: 'DV-s5u', status, pass, safety: true, frames: frames.length, framesAcked0: acked0.length, framesCommitted: wrapped ? committed.length : 'NOT OBSERVED', commitObserved: wrapped,
    unitsChecked: afterOk ? afterOk.length : 0, unitsExact: afterOk ? afterOk.filter((u) => u.exact).length : 0, shaChecked: after ? after.shaChecked : null, acks: (c.acks || []).map((a) => a.status), notes }
}
export function judgeD(caps, stats) {
  const lens = [], b64 = []
  const per = []
  for (const cap of caps) {
    const c = cap && cap.capture ? cap.capture : null
    if (!c) continue
    const fr = s2Frames(cap).map((f) => f.len)
    const wrapped = !!(c.wrapped && c.wrapped.invoke)
    const bs = wrapped ? (c.invokes || []).filter((i) => i.c === 'put_store2_units_b64' && i.phase !== undefined).map((i) => Math.floor((i.n || 0) * 3 / 4)) : null
    lens.push(...fr); if (bs) b64.push(...bs)
    per.push({ frames: fr.length, base64Observed: wrapped, base64: bs ? bs.length : null })
  }
  // The restore ends with a page reload: counts read afterwards belong to the reloaded page and are not used.
  const reloaded = caps.some((x) => x && x.capture && x.capture.loads > 1)
  const st = !reloaded && stats && stats.stats ? stats.stats : null
  return { row: 'DV-s5d', diagnostic: true, status: caps.length ? 'PASS' : 'NOT RUN', captures: per, frameHistogram: histogram(lens), frameCount: lens.length, base64Histogram: per.some((p) => p.base64Observed) ? histogram(b64) : null,
    base64Count: per.some((p) => p.base64Observed) ? b64.length : 'NOT OBSERVED (invoke not wrappable on this build)', stats: st ? { calls: st.calls, staged: st.staged, base64Calls: st.calls - st.staged, units: st.units } : null,
    note: 'a histogram for O-1; frame length = bytes after the 32-byte header; base64 length = decoded bytes of the body text' }
}

function cli() {
  const a = process.argv.slice(2); const o = {}
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1]
  const save = (v) => writeFileSync(o.out, JSON.stringify(v, null, 1))
  const k = o.kind
  if (k === 'kill') save(judgeKill(o.row, jr(o.drive), jr(o.post), o['pid-before'], o['pid-after']))
  else if (k === 'late') save(judgeLate(jr(o.drive), jr(o.late), o['pid-before'], o['pid-after']))
  else if (k === 'm') save(judgeM(jr(o.staged), jr(o.base64), Number(o.n || 5)))
  else if (k === 'h') save(judgeH(jr(o.start), jr(o.write), jr(o.final), Number(o['home-ms']), Number(o['write-ms'])))
  else if (k === 'pickunits') save(pickUnits(jr(o.capture)))
  else if (k === 'u') save(judgeU(jr(o.capture), o.after ? jr(o.after) : null, o.build))
  else if (k === 'd') save(judgeD(o.captures.split(',').filter(Boolean).map(jr), o.stats ? jr(o.stats) : null))
  else { console.error('unknown --kind ' + k); process.exit(2) }
}
if (process.argv[1] && process.argv[1].endsWith('verdict-s5.mjs')) cli()
