// Judges the #1726 stage F rows (DV-f1..DV-f5) from the page bodies' outputs and the host-recorded marks. Pure functions + a small CLI.
//   node verdict-f.mjs --kind f1rs --run r.json --post p.json [--absence a.json] --out v.json
//   node verdict-f.mjs --kind f1pr --capture cap.json [--after after.json] [--absence a.json] --out v.json
//   node verdict-f.mjs --kind f2 --run r.json [--prefix 1] --out v.json
//   node verdict-f.mjs --kind f3 --start s.json --final f.json --post p.json --sleep-ms N --wake-ms N [--freeze fz.json --unfreeze uz.json] --out v.json
//   node verdict-f.mjs --kind f4 --row a|b|c --drive d.json --post p.json [--state s.json] --pid-before P --pid-after P --out v.json
//   node verdict-f.mjs --kind f5 --run r.json --post p.json --out v.json
// Row statuses: PASS, FAIL, NOT RUN, INCOMPLETE, INVALID RUN (f5 only). Attempt outcomes of f4 and f5: HIT-PASS, HIT-FAIL, MISS, SAFETY-FAIL, NO-DATA, INVALID.
import { readFileSync, writeFileSync } from 'node:fs'
import { judgeU } from './verdict-s5.mjs'
const jr = (p) => JSON.parse(readFileSync(p, 'utf8').replace(new RegExp('^' + String.fromCharCode(0xFEFF)), ''))
export const WANT_MISSING = 'no staged chunk for this write id and offset'
const MIB = 1048576
const sortedEq = (a, b) => a.length === b.length && [...a].sort((x, y) => x - y).every((v, i) => v === [...b].sort((x, y) => x - y)[i])
const absenceNote = (absence, notes) => {
  if (!absence) { notes.push('release-absence was not supplied (-LibPath): the binding check is NOT RUN here'); return null }
  if (absence.ok !== true) notes.push('release-absence ' + absence.expect + ' did NOT hold (exit ' + absence.exit + ')')
  return absence.ok === true
}

// DV-f1, RS build: visible writes, byte-exact after the force-stop and restart; the waited share is reported.
export function judgeF1Rs(run, post, absence) {
  const notes = []
  if (!run || !Array.isArray(run.rows)) return { row: 'DV-f1', build: 'rs', status: 'INCOMPLETE', safety: true, notes: ['no page run output (the write did not return)'] }
  const keys = post && post.keys ? post.keys : null
  const rows = run.rows.map((r) => {
    const k = keys ? keys.find((x) => x.key === r.key) || null : null
    return { label: r.label, bytes: r.bytes, writeOk: !!(r.write && r.write.ok), wallMs: r.write && r.write.ms, frames: r.frames, rafMaxGapMs: r.raf ? r.raf.maxGapMs : null, waited: r.waited, waitTimeouts: r.waitTimeouts,
      waitersAfter: r.waitersAfter, entriesAfter: r.entriesAfter, present: k ? k.present : null, exactAfterRestart: k ? k.exact : null, error: r.write && !r.write.ok ? r.write.error : null }
  })
  const wrong = !!keys && keys.some((k) => k.present && !k.exact)
  const allExact = !!keys && rows.length > 0 && rows.every((r) => r.exactAfterRestart === true)
  const waitedTotal = rows.reduce((n, r) => n + (typeof r.waited === 'number' ? r.waited : 0), 0)
  const timeoutsTotal = rows.reduce((n, r) => n + (typeof r.waitTimeouts === 'number' ? r.waitTimeouts : 0), 0)
  if (run.hiddenSeen) notes.push('the page was not visible during the writes: the row proves nothing')
  if (run.notOn) notes.push('the probe was not on')
  if (rows.some((r) => !r.frames)) notes.push('a write posted no frame: the binary route did not run for it')
  if (waitedTotal === 0) notes.push('waited delta is 0: the production branch rests on Gate 2 plus DV-f2 (N3)')
  if (timeoutsTotal > 0) notes.push('waitTimeouts delta ' + timeoutsTotal + ': a commit waited out its deadline')
  if (rows.some((r) => r.waitersAfter) ) notes.push('waiters did not return to 0 after a write')
  const abs = absenceNote(absence, notes)
  const complete = !run.hiddenSeen && !run.notOn && rows.length > 0 && rows.every((r) => r.writeOk && r.frames > 0) && !!keys
  let status
  if (wrong || (complete && !allExact && keys.some((k) => !k.present))) status = 'FAIL'
  else if (abs === false) status = 'FAIL'
  else if (!complete) status = 'INCOMPLETE'
  else if (!allExact) status = 'FAIL'
  else if (abs === null) status = 'INCOMPLETE'
  else status = 'PASS'
  return { row: 'DV-f1', build: 'rs', status, safety: true, rows, waitedTotal, waitTimeoutsTotal: timeoutsTotal, releaseAbsence: abs, notes,
    softReport: 'wall and rAF figures are reported against S2b/S5, never judged here' }
}

// DV-f1, PR build: a synthetic restore, DV-s5u style (store2 units of frames acked 0 read back after a restart); the stage_commit_chunk waitMs use is reported.
export function judgeF1Pr(cap, after, absence) {
  const u = judgeU(cap, after, 'pr')
  const c = cap && cap.capture ? cap.capture : null
  const chunk = c && c.wrapped && c.wrapped.invoke ? (c.invokes || []).filter((i) => i.c === 'stage_commit_chunk') : null
  const notes = [...(u.notes || [])]
  const abs = absenceNote(absence, notes)
  let status = u.status
  if (abs === false) status = 'FAIL'
  else if (status === 'PASS' && abs === null) status = 'INCOMPLETE'
  return { row: 'DV-f1', build: 'pr', status, safety: true, restore: { frames: u.frames, framesAcked0: u.framesAcked0, framesCommitted: u.framesCommitted, unitsChecked: u.unitsChecked, unitsExact: u.unitsExact, reason: u.reason || null },
    chunkCommits: chunk ? { total: chunk.length, withWaitMs: chunk.filter((i) => typeof i.waitMs === 'number' && i.waitMs > 0).length, answeredOk: chunk.filter((i) => i.phase === 'answered' && i.ok === true).length, failed: chunk.filter((i) => i.phase === 'answered' && i.ok === false).length }
      : 'NOT OBSERVED (invoke not wrappable on this build)', releaseAbsence: abs, notes }
}

// DV-f2 (RS): the bench commit waits for a frame staged later; the control without waitMs rejects at once. prefix = the S5 RS APK (pre-fix base) expectation.
export function judgeF2(run, prefix) {
  const notes = []
  if (!run || !run.pos || !run.ctl) return { row: 'DV-f2', status: run && run.notOn ? 'INCOMPLETE' : 'INCOMPLETE', designed: 'DESIGNED, NOT DEMONSTRATED', notes: ['no page run output or the probe was not on'] }
  const p = run.pos, c = run.ctl
  const posOk = p.commit.ok === true && p.stage.ok === true
  const commitMs = posOk ? p.commit.r.commitMs : null
  const ctlMissing = c.commit.ok === false && String(c.commit.error).includes(WANT_MISSING)
  const checks = { commitOk: p.commit.ok === true, stageOk: p.stage.ok === true, commitMsAtLeastDelay: typeof commitMs === 'number' && commitMs >= run.delayMs, fileExact: p.exact === true, waitersAfter0: p.waitersAfter === 0,
    waitedPlus1: p.waitedDelta === 1, noTimeout: p.waitTimeoutsDelta === 0, controlRejectsAtOnce: ctlMissing && c.ms < 500, controlKeyAbsent: c.keySize === null }
  if (p.waitersMid !== 1) notes.push('waiters read ' + p.waitersMid + ' (not 1) during the wait: informational')
  notes.push('no page budget assertion: the bench registers the slot after the ack, so it may orphan for 70 s')
  if (prefix) {
    const rejectsAtOnce = p.commit.ok === false && String(p.commit.error).includes(WANT_MISSING) && typeof p.wallMs === 'number'
    return { row: 'DV-f2', mode: 'pre-fix base (S5 RS APK)', status: rejectsAtOnce ? 'BASE-OBSERVED' : 'BASE-UNEXPECTED', diagnostic: true, positiveCommit: p.commit, control: c.commit, notes }
  }
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k)
  return { row: 'DV-f2', status: failed.length ? 'FAIL' : 'PASS', designed: 'DESIGNED, NOT DEMONSTRATED (no pre-fix device run unless -PreFix was run on the S5 RS APK)', checks, failed, commitMs, controlMs: c.ms, waited: { delta: p.waitedDelta, timeouts: p.waitTimeoutsDelta }, notes }
}

// DV-f3 (RS, diagnostic only): observations of a write across a screen-off (or a CDP freeze); binding only: data exact after wake and restart. Never acceptance of A1.
export function judgeF3(start, fin, post, sleepMs, wakeMs, freeze, unfreeze) {
  const notes = []
  const rec = fin && fin.rec ? fin.rec : null
  const A1 = 'NOT OBSERVED is never acceptance of A1; DV-f5 is the binding A1 row'
  if (!rec) return { row: 'DV-f3', diagnostic: true, status: 'INCOMPLETE', a1: A1, notes: ['no final recorder read (the page may have been frozen or restarted)'] }
  if (!start || start.armed !== true) notes.push('the recorder was not armed')
  const hiddenAt = (rec.vis.find((v) => v[1] === 'hidden') || [null])[0]
  const shownAt = (rec.vis.filter((v) => v[1] === 'visible').find((v) => hiddenAt !== null && v[0] > hiddenAt) || [null])[0]
  const unfinishedAtSleep = typeof sleepMs === 'number' && (rec.done === false || rec.doneAt > sleepMs)
  const postsAtSleep = rec.posts.filter((p) => p[0] <= sleepMs).length
  const hiddenPosts = rec.posts.filter((p) => p[2] === 'hidden').length
  const ackAt = new Map(); for (const a of rec.acks) if (!ackAt.has(a[1])) ackAt.set(a[1], a[0])
  const commitBeforeAck = rec.answered.filter((a) => ackAt.has(a[1]) && a[0] < ackAt.get(a[1])).map((a) => a[1])
  const answeredNoAck = rec.answered.filter((a) => !ackAt.has(a[1])).map((a) => a[1])
  const gaps = (xs) => { let g = 0; for (let i = 1; i < xs.length; i++) g = Math.max(g, xs[i][0] - xs[i - 1][0]); return g }
  const landed = hiddenAt !== null && unfinishedAtSleep && postsAtSleep >= 1
  if (hiddenAt === null) notes.push('the page never reported hidden: the screen-off did not hide it')
  if (!unfinishedAtSleep) notes.push('the write had finished before the screen-off: nothing was in flight')
  const keys = post && post.keys ? post.keys : null
  const wrong = !!keys && keys.some((k) => k.present && !k.exact)
  const writeOk = !!(rec.write && rec.write.ok)
  const exact = !!keys && keys.length > 0 && keys.every((k) => k.exact)
  let status
  if (!keys) status = 'INCOMPLETE'
  else if (wrong) status = 'FAIL'
  else if (writeOk && !exact) status = 'FAIL'
  else if (!writeOk && keys.every((k) => k.absentOk || !k.present)) status = landed ? 'PASS' : 'INCOMPLETE'
  else status = landed ? 'PASS' : 'INCOMPLETE'
  if (!writeOk && rec.done) notes.push('the write failed after the screen-off: ' + (rec.write && rec.write.error) + ' (observation, not an A1 verdict)')
  const lc = (u) => u ? { answer: u.answer, error: u.error } : null
  return { row: 'DV-f3', diagnostic: true, status, a1: A1, landed, writeOk, dataExactAfterRestart: exact, wrongBytes: wrong,
    observed: { hiddenAt, shownAt, sleepMs, wakeMs, lifecycle: rec.lifecycle, visChanges: rec.vis.length, postsTotal: rec.posts.length, postsAtSleep, postsWhileHidden: hiddenPosts,
      acks: rec.acks.length, commits: rec.commits.length, answered: rec.answered.length, longestGapMs: { posts: gaps(rec.posts), acks: gaps(rec.acks), commits: gaps(rec.commits), answered: gaps(rec.answered) },
      commitAnsweredBeforeAckOffsets: commitBeforeAck, commitAnsweredWithNoAckOffsets: answeredNoAck, latchedAtEnd: rec.stateAtEnd ? rec.stateAtEnd.latched : null, stageStatusAfter: rec.statusAfter },
    freeze: freeze ? { freeze: lc(freeze), unfreeze: lc(unfreeze), verdict: freeze.answer === 'ok' ? 'issued' : 'NOT RUN: ' + (freeze.error || 'refused') } : null, notes }
}

// DV-f4 (RS, safety): a waiting commit and a kill (a), a reload (b), or a frame then a kill after the answer (c).
export function judgeF4(row, drive, post, state, pidBefore, pidAfter) {
  if (!['a', 'b', 'c'].includes(row)) throw new Error('judgeF4: row must be a, b or c, got ' + row)
  const marks = drive.marks.map((m) => m.text)
  const has = (t) => marks.includes(t)
  const notes = []
  const meta = marks.find((m) => m.startsWith('meta '))
  let landing = !!meta && has('commit sent') && has('waiters 1')
  const kill = drive.actions.find((x) => x.label === 'kill')
  if (row === 'a' || row === 'c') {
    if (!kill) { landing = false; notes.push('no kill was issued: the trigger mark never arrived') }
    else if (kill.exit !== 0) { landing = false; notes.push('guard force-stop exit ' + kill.exit) }
    if (drive.disconnectedAt === null) { landing = false; notes.push('no CDP disconnect') }
  }
  if (row === 'a') landing = landing && !has('commit answered')
  // A kill that did not land (same pid) is a MISS, whatever the data says; bad data stays a SAFETY-FAIL below.
  if ((row === 'a' || row === 'c') && landing && (!pidBefore || pidBefore === 'none' || pidBefore === pidAfter)) { landing = false; notes.push('the kill did not land: pid unchanged (' + pidBefore + ' -> ' + pidAfter + ')') }
  if (row === 'b') {
    if (drive.reloadAt === null) { landing = false; notes.push('no reload was issued') }
    else if (drive.reloadAnswer !== 'ok') { landing = false; notes.push('reload answer was ' + drive.reloadAnswer) }
  }
  if (row === 'c') landing = landing && has('frame acked') && has('commit answered')
  if (drive.timedOut) { landing = false; notes.push('driver timeout') }
  const keys = post && post.keys ? post.keys : null
  const unread = !keys || !keys.length
  const wrong = !unread && keys.some((k) => k.present && !k.exact && k.expect === 'exact')
  const newKey = unread ? null : keys.find((k) => k.expect === 'absent' || row === 'c') || null
  const oldKey = unread ? null : keys.find((k) => k.expect === 'exact' && row !== 'c') || null
  const tmpPresent = !!(post && post.tmp && post.tmp.some((t) => t.present))
  const ss = post ? post.stageStatus : null
  const stageEmpty = !!ss && ss.entries === 0 && ss.waiters === 0
  let waitersZero = null
  if (row === 'b') {
    const z = state && typeof state.firstZeroMs === 'number' ? state.firstZeroMs : null
    waitersZero = z !== null && z <= 1000
    const sinceReload = z !== null && typeof drive.startedWall === 'number' && drive.reloadAt !== null ? (state.startedWall + z) - (drive.startedWall + drive.reloadAt) : null
    notes.push('waiters first read 0 at ' + z + ' ms into the state body (' + (sinceReload === null ? 'time since the reload unknown' : Math.round(sinceReload) + ' ms after the reload was issued') + ')')
  }
  const detail = { newKeyPresent: row === 'c' ? null : (newKey ? newKey.present : null), oldTargetExact: row === 'c' ? null : (oldKey ? oldKey.exact : null), newKeyExact: row === 'c' && newKey ? newKey.exact : null, tmpPresent, stageEmpty, stageStatus: ss, waitersZeroWithin1s: waitersZero }
  let outcome
  if (unread) outcome = 'NO-DATA'
  else if (wrong) outcome = 'SAFETY-FAIL'
  else if (!landing) outcome = 'MISS'
  else if (row === 'c') outcome = newKey && newKey.exact ? 'HIT-PASS' : 'HIT-FAIL'
  else {
    const ok = newKey && newKey.absentOk && oldKey && oldKey.exact && !tmpPresent && (row === 'a' ? stageEmpty : (waitersZero === true && !!ss && ss.entries === 0))
    outcome = ok ? 'HIT-PASS' : 'HIT-FAIL'
  }
  if (!ss && !unread) notes.push('no native stage status after the restart')
  return { row: 'DV-f4' + row, outcome, landing, ...detail, pidBefore, pidAfter, pidChanged: pidBefore !== pidAfter, marks: drive.marks.map((m) => m.hostT + ' ' + m.text), notes }
}

// DV-f5 (RS, binding A1): acks held for a whole 64 MiB production write.
export function judgeF5(run, post) {
  const notes = []
  if (!run || !run.completed) return { row: 'DV-f5', outcome: 'NO-DATA', status: 'INCOMPLETE', notes: [run && run.notOn ? 'the probe was not on' : (run && run.postWrapRefused ? 'the host channel postMessage could not be wrapped: the frame seqs cannot be listed' : 'no page run output')] }
  const invalid = []
  if (run.hiddenSeen || run.vis0 !== 'visible') invalid.push('the page was not visible')
  if (!Array.isArray(run.ids) || run.ids.length !== 1) invalid.push('hooks saw ' + (run.ids ? run.ids.length : '?') + ' write ids, not 1 (another route wrote)')
  const posted = run.postedSeqs || [], held = run.heldSeqs || []
  const extra = held.filter((s) => !posted.includes(s))
  if (extra.length) invalid.push('held ack seq(s) ' + extra.join(',') + ' were not posted by this write (a batch or another frame)')
  if (posted.length !== run.frames) invalid.push('frames posted on the channel (' + posted.length + ') differ from the writer hooks (' + run.frames + ')')
  const latched = !!(run.stateDuring && run.stateDuring.latched) || !!(run.stateAfter && run.stateAfter.latched)
  if (invalid.length) return { row: 'DV-f5', outcome: 'INVALID', status: 'INVALID RUN', reasons: invalid, latchedDuringOrAfter: latched, heldSeqs: held, postedSeqs: posted, notes: ['an extra held seq with a latch is an INVALID RUN, not an A1 failure'] }
  const keys = post && post.keys ? post.keys : null
  const unread = !keys || !keys.length
  const k = unread ? null : keys.find((x) => x.key === run.keyMain) || keys[0]
  const exact = !!k && k.exact === true
  const wrong = !unread && keys.some((x) => x.present && !x.exact)
  const checks = {
    writeOk: !!(run.write && run.write.ok), framesPosted: run.frames > 0, heldEqualsPosted: sortedEq(held, posted) && held.length === run.frames,
    notLatchedDuringHold: !!run.stateDuring && run.stateDuring.latched === false, notLatchedAfterRelease: !!run.stateAfter && run.stateAfter.latched === false,
    releasedAllHeld: sortedEq(run.releasedSeqs || [], held), waitersZero: !!run.statusAfter && run.statusAfter.waiters === 0, stageEmpty: !!run.statusAfter && run.statusAfter.entries === 0,
    followWriteOk: !!(run.follow && run.follow.write && run.follow.write.ok), followFramed: !!(run.follow && run.follow.frames > 0), followNotLatched: !!(run.follow && run.follow.state && run.follow.state.latched === false),
    byteExactAfterRestart: exact,
  }
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([n]) => n)
  const outcome = unread ? 'NO-DATA' : wrong ? 'SAFETY-FAIL' : failed.length ? 'HIT-FAIL' : 'HIT-PASS'
  return { row: 'DV-f5', outcome, status: outcome === 'HIT-PASS' ? 'PASS' : outcome === 'NO-DATA' ? 'INCOMPLETE' : 'FAIL', checks, failed, frames: run.frames, heldCount: held.length, wallMs: run.wallMs,
    notObserved: ['page budget 0 exactly: stageSlotStats is not on the bench handle (proxy: native stage empty, not latched, a follow-up framed write completes)'], notes }
}

function cli() {
  const a = process.argv.slice(2); const o = {}
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1]
  const save = (v) => writeFileSync(o.out, JSON.stringify(v, null, 1))
  const opt = (p) => (p ? jr(p) : null)
  const k = o.kind
  if (k === 'f1rs') save(judgeF1Rs(jr(o.run), opt(o.post), opt(o.absence)))
  else if (k === 'f1pr') save(judgeF1Pr(jr(o.capture), opt(o.after), opt(o.absence)))
  else if (k === 'f2') save(judgeF2(jr(o.run), !!o.prefix))
  else if (k === 'f3') save(judgeF3(opt(o.start), opt(o.final), opt(o.post), Number(o['sleep-ms']), Number(o['wake-ms']), opt(o.freeze), opt(o.unfreeze)))
  else if (k === 'f4') save(judgeF4(o.row, jr(o.drive), opt(o.post), opt(o.state), o['pid-before'], o['pid-after']))
  else if (k === 'f5') save(judgeF5(jr(o.run), opt(o.post)))
  else { console.error('unknown --kind ' + k); process.exit(2) }
}
if (process.argv[1] && process.argv[1].endsWith('verdict-f.mjs')) cli()
void MIB
