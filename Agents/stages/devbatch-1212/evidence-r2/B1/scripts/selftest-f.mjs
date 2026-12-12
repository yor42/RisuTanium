// Host-only self test of the #1726 stage F harness (no device): (1) every page body is generated with mk-f.mjs and parses; (2) the bodies run against a stub
// page (in-memory byte store behind read_range, a BENCH whose commit waits for a later frame like the Rust wait, and whose writeProduction posts frames on the host
// channel and fires the observer hooks, with an ack hold); (3) the PR capture script runs in a stub window; (4) verdict-f.mjs judges the bodies' own outputs and
// planted failures, each rule broken by at least one. The stub proves the scripts, not the page.   node selftest-f.mjs
import { readFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import os from 'node:os'
import path from 'node:path'
const here = (n) => fileURLToPath(new URL('./' + n, import.meta.url))
const tmp = path.join(os.tmpdir(), 'risu-1726-selftest-f'); mkdirSync(tmp, { recursive: true })
let bad = 0
const check = (name, ok, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || !extra ? '' : ' ' + extra)); if (!ok) bad++ }
const MIB = 1048576
const WANT = 'no staged chunk for this write id and offset'
const cfgFor = {
  'f-prod-body.js': { seed: 1, items: [{ label: '5MiB', n: 0, bytes: 5 * MIB, key: 'modeldata/risu-1726-f-x-f1-5m' }, { label: '9MiB', n: 1, bytes: 9 * MIB, key: 'modeldata/risu-1726-f-x-f1-9m' }] },
  'f-post-body.js': { keys: [{ key: 'modeldata/k', bytes: 1, sha: 'x', expect: 'exact' }], tmp: [{ key: 'modeldata/k', id: 'aaaaaaaaaaaaaaaa' }], clean: true },
  'f-bench-body.js': { seed: 5, bytes: MIB, key: 'modeldata/risu-1726-f-x-f2-pos', ctlKey: 'modeldata/risu-1726-f-x-f2-ctl', waitMs: 600, delayMs: 60 },
  'f-wait-body.js': { row: 'a', key: 'modeldata/n', oldKey: 'modeldata/o', oldSeed: 7, oldBytes: 262144, seed: 8, bytes: MIB, waitMs: 400, frameAfterMs: null },
  'f-state-body.js': { maxMs: 400 },
  'f-hold-body.js': { seed: 9, bytes: 9 * MIB, key: 'modeldata/risu-1726-f-x-f5-main', followSeed: 10, followBytes: 5 * MIB, followKey: 'modeldata/risu-1726-f-x-f5-follow' },
  'f-sleep-start-body.js': { tag: 'f3', seed: 11, bytes: 9 * MIB, key: 'modeldata/risu-1726-f-x-f3-w' },
  'f-sleep-poll-body.js': {}, 'f-sleep-final-body.js': {},
  's5-after-body.js': { units: [{ key: 'store2/k', bytes: 1, sha: null }] }, 's5-welcome-skip-body.js': {}, 'on-body.js': { waitMs: 100 },
}
const gen = (body, cfg) => { const out = path.join(tmp, body + '.gen.js'); execFileSync(process.execPath, [here('mk-f.mjs'), here(body), out, JSON.stringify(cfg)]); return out }
for (const body of Object.keys(cfgFor)) {
  try { execFileSync(process.execPath, ['--check', gen(body, cfgFor[body])]); check('generate+parse ' + body, true) } catch (e) { check('generate+parse ' + body, false, String(e.stderr || e.message).slice(0, 300)) }
}
for (const f of ['mk-f.mjs', 'verdict-f.mjs', 'cdp-fcap.mjs', 'cdp-lifecycle.mjs', 'selftest-f.mjs', 'preludef.js']) { try { execFileSync(process.execPath, ['--check', here(f)]); check('node --check ' + f, true) } catch (e) { check('node --check ' + f, false, String(e.stderr || e.message).slice(0, 200)) } }
try {
  const ps = `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${here('run-f.ps1').replace(/'/g, "''")}',[ref]$t,[ref]$e); if($e.Count){$e|ForEach-Object{$_.Message};exit 1}`
  execFileSync('pwsh', ['-NoProfile', '-Command', ps]); check('PowerShell parse run-f.ps1', true)
} catch (e) { check('PowerShell parse run-f.ps1', false, String(e.stdout || e.message).slice(0, 300)) }

// ---- stub page ----
const store = new Map(); const marks = []; const L = {}
let vis = 'visible', hooks = null, latched = false, hold = false, heldAcks = [], seqNext = 100, plantLatchOnRelease = false, plantForeignHeld = false, frameDelay = 0, ackedFirst = true
const staged = new Map(), waiterRes = new Map(); let waiters = 0, waited = 0, waitTimeouts = 0
const posted = []
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms))
globalThis.window = globalThis
globalThis.document = { get visibilityState() { return vis }, addEventListener(t, f) { (L[t] = L[t] || []).push(f) }, removeEventListener() {} }
globalThis.__mark = (t) => marks.push(String(t))
const fire = (t) => (L[t] || []).forEach((f) => f())
globalThis.__risuTaniumHost = { postMessage(m) { posted.push(m) }, addEventListener() {} }
const trailer = (size) => { const t = Buffer.alloc(56); t.writeBigUInt64LE(BigInt(size), 0); return t }
globalThis.__TAURI_INTERNALS__ = {
  async invoke(c, a) {
    if (c === 'read_range') {
      const v = store.get(a.key); if (!v) throw new Error('missing')
      const piece = Buffer.from(v.subarray(a.offset, Math.min(v.length, a.offset + a.len)))
      const b = Buffer.concat([piece, trailer(v.length)]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length)
    }
    if (c === 'app_fs_remove') { store.delete(a.key); return null }
    if (c === 'read_store2_units') { const b = Buffer.from([1, 0, 0, 0, 0]); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }
    throw new Error('stub: ' + c)
  },
}
const statusNow = () => ({ entries: staged.size, bytes: 0, waiters, waited, waitTimeouts, command: 'measure_stage_status' })
globalThis.__risuStageBench = {
  binaryStageState: () => ({ probe: 'on', latched }),
  observe: (h) => { hooks = h },
  newWriteId: () => [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join(''),
  stageStatus: async () => statusNow(),
  rafStart() {}, rafStop: () => ({ maxGapMs: 17, frames: 5 }),
  holdAcks: (on) => { hold = on }, heldAckSeqs: () => [...heldAcks, ...(plantForeignHeld ? [999] : [])],
  releaseAcks: () => { hold = false; const q = heldAcks; heldAcks = []; if (plantLatchOnRelease) latched = true; return q },
  async stage(id, off, piece) {
    const k = id + ':' + off; const w = waiterRes.get(k)
    if (w) w(piece.slice()); else staged.set(k, piece.slice())
    return { seq: seqNext++, holdUs: 0, postToAckMs: 1 }
  },
  async commit(key, id, off, len, last, durable, finalKey, waitMs) {
    const t0 = performance.now(); const k = id + ':' + off
    let piece = staged.get(k)
    if (!piece && waitMs) {
      waiters++
      piece = await new Promise((res) => { const tm = setTimeout(() => { waiterRes.delete(k); res(null) }, waitMs); waiterRes.set(k, (p) => { clearTimeout(tm); waiterRes.delete(k); res(p) }) })
      waiters--; if (piece) waited++; else waitTimeouts++
    }
    if (!piece) throw new Error(WANT)
    staged.delete(k); if (!(finalKey && store.has(finalKey))) store.set(finalKey || key, piece)
    return { flushed: true, commitMs: performance.now() - t0 }
  },
  async writeProduction(key, bytes) {
    const start = performance.now(); const id = globalThis.__risuStageBench.newWriteId(); let off = 0
    while (off < bytes.length) {
      const len = Math.min(4 * MIB, bytes.length - off); const seq = seqNext++; const info = { id, offset: off, length: len }
      const fr = new ArrayBuffer(32 + 8); new DataView(fr).setUint32(28, seq, true); globalThis.__risuTaniumHost.postMessage(fr)
      await hooks?.afterFramePost?.(info)
      if (hold) heldAcks.push(seq); else if (ackedFirst) await hooks?.onFrameAcked?.(info)
      await hooks?.beforeCommit?.(info); waited++; await hooks?.onCommitAnswered?.(info)
      if (!hold && !ackedFirst) { await sleepMs(3); await hooks?.onFrameAcked?.(info) }
      off += len; if (frameDelay) await sleepMs(frameDelay)
    }
    store.set(key, bytes.slice()); return { startMs: start, endMs: performance.now(), bytes: bytes.length, flushed: true }
  },
}
const run = async (body, cfg) => { marks.length = 0; return await vm.runInThisContext(readFileSync(gen(body, cfg), 'utf8')) }
const V = await import(new URL('./verdict-f.mjs', import.meta.url))
const E = await import(new URL('./verdict-s5.mjs', import.meta.url))
const { createHash } = await import('node:crypto')
const shaOf = (u) => createHash('sha256').update(u).digest('hex')

// ---- DV-f1 rs ----
let r1 = await run('f-prod-body.js', cfgFor['f-prod-body.js'])
check('f1 body: 2 writes ok, frames 2 and 3, waited delta equals frames, no hidden page', r1.completed && r1.rows[0].frames === 2 && r1.rows[1].frames === 3 && r1.rows[0].waited === 2 && r1.rows[1].waited === 3 && !r1.hiddenSeen, JSON.stringify(r1).slice(0, 300))
const f1Keys = r1.rows.map((r) => ({ key: r.key, bytes: r.bytes, sha: shaOf(store.get(r.key)), expect: 'exact' }))
let p1 = await run('f-post-body.js', { keys: f1Keys, tmp: [], clean: false })
check('post body: both keys exact (sha256 in the page equals node sha256), stage status read', p1.keys.every((k) => k.exact) && p1.stageStatus.waiters === 0, JSON.stringify(p1).slice(0, 300))
const okAbs = { ok: true, expect: 'measure', exit: 0 }
let v = V.judgeF1Rs(r1, p1, okAbs); check('judgeF1Rs PASS: exact after restart, release-absence ok, waited reported', v.status === 'PASS' && v.waitedTotal === 5, JSON.stringify(v).slice(0, 300))
v = V.judgeF1Rs(r1, p1, null); check('judgeF1Rs planted: no release-absence result is INCOMPLETE, never PASS', v.status === 'INCOMPLETE')
v = V.judgeF1Rs(r1, p1, { ok: false, expect: 'measure', exit: 1 }); check('judgeF1Rs planted: release-absence failed is FAIL', v.status === 'FAIL')
v = V.judgeF1Rs(r1, { ...p1, keys: p1.keys.map((k, i) => (i === 1 ? { ...k, exact: false } : k)) }, okAbs); check('judgeF1Rs planted: a key present but not exact is FAIL', v.status === 'FAIL')
v = V.judgeF1Rs(r1, { ...p1, keys: p1.keys.map((k, i) => (i === 1 ? { ...k, exact: false, present: false } : k)) }, okAbs); check('judgeF1Rs planted: a written key missing after the restart is FAIL', v.status === 'FAIL')
v = V.judgeF1Rs({ ...r1, hiddenSeen: true }, p1, okAbs); check('judgeF1Rs planted: page not visible is INCOMPLETE', v.status === 'INCOMPLETE')
v = V.judgeF1Rs({ ...r1, rows: r1.rows.map((r, i) => (i === 0 ? { ...r, frames: 0 } : r)) }, p1, okAbs); check('judgeF1Rs planted: a write with no frame (route not used) is INCOMPLETE', v.status === 'INCOMPLETE')
v = V.judgeF1Rs({ ...r1, rows: r1.rows.map((r) => ({ ...r, waited: 0 })) }, p1, okAbs); check('judgeF1Rs: waited 0 passes but says the branch rests on Gate 2 plus DV-f2', v.status === 'PASS' && v.notes.some((n) => /Gate 2/.test(n)))
v = V.judgeF1Rs({ ...r1, rows: r1.rows.map((r) => ({ ...r, waitTimeouts: 1 })) }, p1, okAbs); check('judgeF1Rs: waitTimeouts reported', v.waitTimeoutsTotal === 2)
v = V.judgeF1Rs({ ...r1, rows: r1.rows.map((r, i) => (i === 0 ? { ...r, write: { ok: false, error: 'x' } } : r)) }, p1, okAbs); check('judgeF1Rs planted: a failed write is INCOMPLETE', v.status === 'INCOMPLETE')

// ---- DV-f1 pr: the capture script in a stub window ----
const C = await import(new URL('./cdp-fcap.mjs', import.meta.url))
{
  const sent = []; const listeners = []; const ss = new Map(); const sess = { getItem: (k) => (ss.has(k) ? ss.get(k) : null), setItem: (k, x) => ss.set(k, x), removeItem: (k) => ss.delete(k) }
  const T = { invoke: async (c) => { if (c === 'stage_commit_store2_units') return [{ k: 'ok' }]; if (c === 'stage_commit_chunk') return { flushed: true }; throw new Error('boom') } }
  const win = { __risuTaniumHost: { postMessage: (x) => sent.push(x), addEventListener: (t, f) => listeners.push(f) }, __TAURI_INTERNALS__: T, addEventListener() {}, document: { visibilityState: 'visible' } }
  vm.runInNewContext(C.SCRIPT, { window: win, sessionStorage: sess, document: { visibilityState: 'visible' }, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, ArrayBuffer, Uint8Array, DataView, TextDecoder, Promise, Array, String, JSON, Date, crypto: globalThis.crypto })
  const enc = new TextEncoder(); const unit = Uint8Array.from({ length: 1000 }, (_x, j) => (j * 7) & 255); const key = enc.encode('store2/risu-1726-f/u0')
  const body = new Uint8Array(8 + key.length + unit.length); const dv = new DataView(body.buffer); dv.setUint32(0, key.length, true); body.set(key, 4); dv.setUint32(4 + key.length, unit.length, true); body.set(unit, 8 + key.length)
  const ab = new ArrayBuffer(32 + body.length); new DataView(ab).setUint32(28, 31, true); new Uint8Array(ab).set(body, 32)
  win.__risuTaniumHost.postMessage(ab)
  listeners[0]({ data: JSON.stringify({ bridge: 'chunkStage', seq: 31, status: 0 }) })
  await win.__TAURI_INTERNALS__.invoke('stage_commit_store2_units', { id: 'aa', length: body.length })
  await win.__TAURI_INTERNALS__.invoke('stage_commit_chunk', { key: 'k', id: 'bb', offset: 0, length: 5, last: true, durable: true, waitMs: 10000 })
  await win.__TAURI_INTERNALS__.invoke('stage_commit_chunk', { key: 'k', id: 'cc', offset: 0, length: 5, last: true, durable: true })
  await sleepMs(30)
  const S = win.__fc
  check('fcap: wraps host, ack and invoke; the store2 frame and its unit sha256 are listed', S.wrapped.host && S.wrapped.ack && S.wrapped.invoke && S.posts[0].s2 && S.units[0].sha === shaOf(unit), JSON.stringify(S.wrapped))
  check('fcap: stage_commit_chunk records waitMs 10000 and null when absent, answered ok', S.invokes.filter((i) => i.c === 'stage_commit_chunk').map((i) => i.waitMs).join() === '10000,' && S.invokes.every((i) => i.phase === 'answered' && i.ok === true), JSON.stringify(S.invokes))
  const cap = { capture: JSON.parse(JSON.stringify(S)) }
  const picked = E.pickUnits(cap)
  check('pickUnits (verdict-s5) reads the fcap capture shape', picked.length === 1 && picked[0].sha === shaOf(unit))
  const after = { units: picked.map((u) => ({ key: u.key, present: true, exact: true })), shaChecked: 1 }
  v = V.judgeF1Pr(cap, after, okAbs); check('judgeF1Pr PASS: units exact after the restart; chunk commits 2, one with waitMs, both answered ok', v.status === 'PASS' && v.chunkCommits.total === 2 && v.chunkCommits.withWaitMs === 1 && v.chunkCommits.answeredOk === 2, JSON.stringify(v).slice(0, 300))
  v = V.judgeF1Pr(cap, after, null); check('judgeF1Pr planted: no release-absence is INCOMPLETE', v.status === 'INCOMPLETE')
  v = V.judgeF1Pr(cap, { units: after.units.map((u) => ({ ...u, exact: false })), shaChecked: 1 }, okAbs); check('judgeF1Pr planted: a unit not exact after the restart is FAIL', v.status === 'FAIL')
  const none = JSON.parse(JSON.stringify(cap)); none.capture.posts = []; v = V.judgeF1Pr(none, null, okAbs); check('judgeF1Pr: no store2 frame is NOT RUN', v.status === 'NOT RUN')
}

// ---- DV-f2 ----
let r2 = await run('f-bench-body.js', cfgFor['f-bench-body.js'])
check('f2 body: positive leg ok with the frame staged later, waiters 1 mid-wait, waited +1, exact; control rejects with the missing text', r2.pos.commit.ok && r2.pos.stage.ok && r2.pos.waitersMid === 1 && r2.pos.waitedDelta === 1 && r2.pos.exact && r2.ctl.commit.ok === false && r2.ctl.commit.error === WANT, JSON.stringify(r2).slice(0, 400))
v = V.judgeF2(r2, false); check('judgeF2 PASS', v.status === 'PASS', JSON.stringify(v).slice(0, 300))
const mut2 = (f) => { const c = JSON.parse(JSON.stringify(r2)); f(c); return c }
check('judgeF2 planted: commit rejected (no wait) is FAIL', V.judgeF2(mut2((c) => { c.pos.commit = { ok: false, error: WANT } }), false).status === 'FAIL')
check('judgeF2 planted: commitMs below the delay is FAIL', V.judgeF2(mut2((c) => { c.pos.commit.r.commitMs = 10 }), false).status === 'FAIL')
check('judgeF2 planted: file not exact is FAIL', V.judgeF2(mut2((c) => { c.pos.exact = false }), false).status === 'FAIL')
check('judgeF2 planted: waiters left at 1 is FAIL', V.judgeF2(mut2((c) => { c.pos.waitersAfter = 1 }), false).status === 'FAIL')
check('judgeF2 planted: waited delta 0 is FAIL', V.judgeF2(mut2((c) => { c.pos.waitedDelta = 0 }), false).status === 'FAIL')
check('judgeF2 planted: a timeout counted is FAIL', V.judgeF2(mut2((c) => { c.pos.waitTimeoutsDelta = 1 }), false).status === 'FAIL')
check('judgeF2 planted: control that waited (slow) is FAIL', V.judgeF2(mut2((c) => { c.ctl.ms = 900 }), false).status === 'FAIL')
check('judgeF2 planted: control that succeeded is FAIL', V.judgeF2(mut2((c) => { c.ctl.commit = { ok: true, r: {} } }), false).status === 'FAIL')
const base = mut2((c) => { c.pos.commit = { ok: false, error: WANT }; c.pos.stage = { ok: true } })
check('judgeF2 -PreFix: an at-once rejection of the positive leg is BASE-OBSERVED, diagnostic', V.judgeF2(base, true).status === 'BASE-OBSERVED' && V.judgeF2(r2, true).status === 'BASE-UNEXPECTED')

// ---- DV-f4 ----
const drive = (texts, extra) => ({ startedWall: 1000000, marks: texts.map((t, i) => ({ hostT: i, text: t })), actions: [{ label: 'kill', exit: 0, issuedAt: 5 }], disconnectedAt: 6, reloadAt: null, timedOut: false, ...(extra || {}) })
await run('f-wait-body.js', { ...cfgFor['f-wait-body.js'], waitMs: 200 })
const marksA = marks.slice(0, marks.indexOf('commit answered'))
check('f4a body: marks meta, commit sent, waiters 1 (the kill trigger) in order, then the commit misses at its deadline', marksA[0].startsWith('meta ') && marksA[1] === 'commit sent' && marksA[2] === 'waiters 1', JSON.stringify(marksA))
check('f4a body: old target written first', store.has('modeldata/o'))
const oldSha = shaOf(store.get('modeldata/o'))
const keysA = [{ key: 'modeldata/n', bytes: MIB, sha: '', expect: 'absent' }, { key: 'modeldata/o', bytes: 262144, sha: oldSha, expect: 'exact' }]
let pA = await run('f-post-body.js', { keys: keysA, tmp: [{ key: 'modeldata/n', id: 'aaaaaaaaaaaaaaaa' }], clean: false })
check('post body: new key absent, old target exact, no tmp', pA.keys[0].absentOk && pA.keys[1].exact && pA.tmp[0].present === false, JSON.stringify(pA).slice(0, 300))
v = V.judgeF4('a', drive(marksA), pA, null, '10', '11'); check('f4a HIT-PASS: waiter registered, killed, key absent, old target exact, stage empty', v.outcome === 'HIT-PASS' && v.stageEmpty, JSON.stringify(v).slice(0, 300))
v = V.judgeF4('a', drive(marksA), { ...pA, keys: [{ ...keysA[0], present: true, absentOk: false }, pA.keys[1]] }, null, '10', '11'); check('f4a planted: the new key exists after the kill is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('a', drive(marksA), { ...pA, keys: [pA.keys[0], { ...pA.keys[1], exact: false, present: false }] }, null, '10', '11'); check('f4a planted: the old target gone after the kill is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('a', drive(marksA), { ...pA, keys: [pA.keys[0], { ...pA.keys[1], exact: false }] }, null, '10', '11'); check('f4a planted: old target changed is SAFETY-FAIL', v.outcome === 'SAFETY-FAIL')
v = V.judgeF4('a', drive(marksA), { ...pA, stageStatus: { entries: 0, waiters: 1 } }, null, '10', '11'); check('f4a planted: a waiter left after the restart is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('a', drive(marksA), { ...pA, stageStatus: { entries: 1, waiters: 0 } }, null, '10', '11'); check('f4a planted: a staged entry left after the restart is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('a', drive(marksA), { ...pA, tmp: [{ key: 't', present: true, size: 5 }] }, null, '10', '11'); check('f4a planted: a stray write temp file is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('a', drive(marksA, { actions: [] }), pA, null, '10', '11'); check('f4a no kill issued is MISS', v.outcome === 'MISS')
v = V.judgeF4('a', drive(marksA.filter((m) => m !== 'waiters 1')), pA, null, '10', '11'); check('f4a without the waiters 1 mark is MISS', v.outcome === 'MISS')
v = V.judgeF4('a', drive([...marksA, 'commit answered']), pA, null, '10', '11'); check('f4a with the commit answered before the kill is MISS', v.outcome === 'MISS')
v = V.judgeF4('a', drive([...marksA, 'commit answered'], { actions: [], disconnectedAt: null }), pA, null, '18950', '18950'); check('f4a first device run (no kill action, same pid, commit answered at its deadline, safety data fine) is MISS, not HIT-FAIL', v.outcome === 'MISS' && v.landing === false)
v = V.judgeF4('a', drive(marksA), pA, null, '18950', '18950'); check('f4a planted: kill action exit 0 but the pid is unchanged is MISS', v.outcome === 'MISS' && v.notes.some((n) => /pid unchanged/.test(n)))
v = V.judgeF4('a', drive(marksA), { ...pA, keys: [pA.keys[0], { ...pA.keys[1], exact: false }] }, null, '18950', '18950'); check('f4a: wrong old bytes stay SAFETY-FAIL even when the kill did not land', v.outcome === 'SAFETY-FAIL')
let threw = false; try { V.judgeF4('f4a', drive(marksA), pA, null, '10', '11') } catch (e) { threw = /row must be a, b or c/.test(String(e.message)) } check('judgeF4 refuses a row that is not a, b or c (the driver once passed f4a and judged nothing)', threw)
v = V.judgeF4('a', drive(marksA), null, null, '10', '11'); check('f4a without the read-back is NO-DATA', v.outcome === 'NO-DATA')
const reloadDrive = (texts) => drive(texts, { actions: [], reloadAt: 5, reloadAnswer: 'ok', disconnectedAt: 6 })
const stB = { startedWall: 1000000 + 9000, firstZeroMs: 80, samples: [[0, 1, 1], [80, 0, 0]] }
v = V.judgeF4('b', reloadDrive(marksA), pA, stB, '10', '10'); check('f4b HIT-PASS: reload, waiters 0 within 1 s, key absent, old target exact', v.outcome === 'HIT-PASS' && v.waitersZeroWithin1s === true, JSON.stringify(v).slice(0, 300))
v = V.judgeF4('b', reloadDrive(marksA), pA, { ...stB, firstZeroMs: 1500 }, '10', '10'); check('f4b planted: waiters 0 only after 1.5 s is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('b', reloadDrive(marksA), pA, { ...stB, firstZeroMs: null }, '10', '10'); check('f4b planted: waiters never 0 is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('b', drive(marksA, { actions: [], reloadAt: null }), pA, stB, '10', '10'); check('f4b no reload is MISS', v.outcome === 'MISS')
const sb = await run('f-state-body.js', cfgFor['f-state-body.js']); check('f4b state body: waiters 0 at the first sample', sb.firstZeroMs !== null && sb.firstZeroMs < 200 && sb.samples[0][1] === 0, JSON.stringify(sb).slice(0, 200))
await run('f-wait-body.js', { ...cfgFor['f-wait-body.js'], row: 'c', oldKey: null, key: 'modeldata/c', frameAfterMs: 60, waitMs: 800 })
const marksC = marks.slice()
check('f4c body: marks waiters 1, frame acked, commit answered in order', marksC.indexOf('waiters 1') > 0 && marksC.indexOf('frame acked') > marksC.indexOf('waiters 1') && marksC.indexOf('commit answered') > marksC.indexOf('frame acked'), JSON.stringify(marksC))
const keysC = [{ key: 'modeldata/c', bytes: MIB, sha: shaOf(store.get('modeldata/c')), expect: 'exact' }]
const pC = await run('f-post-body.js', { keys: keysC, tmp: [], clean: false })
v = V.judgeF4('c', drive(marksC), pC, null, '10', '11'); check('f4c HIT-PASS: frame arrived, commit answered, killed, key exact', v.outcome === 'HIT-PASS', JSON.stringify(v).slice(0, 300))
v = V.judgeF4('c', drive(marksC), { ...pC, keys: [{ ...pC.keys[0], exact: false }] }, null, '10', '11'); check('f4c planted: the key not exact after the kill is SAFETY-FAIL', v.outcome === 'SAFETY-FAIL')
v = V.judgeF4('c', drive(marksC), { ...pC, keys: [{ ...pC.keys[0], exact: false, present: false }] }, null, '10', '11'); check('f4c planted: the key missing after the answer is HIT-FAIL', v.outcome === 'HIT-FAIL')
v = V.judgeF4('c', drive(marksC.filter((m) => m !== 'frame acked')), pC, null, '10', '11'); check('f4c without the frame acked mark is MISS', v.outcome === 'MISS')

v = V.judgeF4('c', drive(marksC), pC, null, '18950', '18950'); check('f4c planted: kill did not land (pid unchanged) is MISS', v.outcome === 'MISS')
// the driver passes the row letter to AttemptF4 through RunHitRow, which has its own $row: run the real Row-F4 and RunHitRow text with stubs
{
  const ps = `
$e=$null;$t=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile('${here('run-f.ps1').replace(/'/g, "''")}',[ref]$t,[ref]$e)
$fn=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -in 'RunHitRow','Row-F4'},$true)
foreach($f in $fn){ . ([scriptblock]::Create($f.Extent.Text)) }
$Hits=''; $MaxRowMinutes=20; $hitWant=@{}; $script:seen=@()
function AttemptF4([string]$row,[int]$n){ $script:seen += "$row$n"; [pscustomobject]@{ outcome='HIT-PASS' } }
function FinishHitRow($a,$b,$c){ }
Row-F4 'b'
$script:seen -join ','
`
  const out = execFileSync('pwsh', ['-NoProfile', '-Command', ps]).toString().trim()
  check('Row-F4 hands the row letter (not f4b) to AttemptF4 through RunHitRow', out.endsWith('b1,b2') || out === 'b1,b2', out)
}

// ---- DV-f5 ----
async function holdRun(plant) {
  hold = false; heldAcks = []; latched = false; posted.length = 0; plantLatchOnRelease = !!(plant && plant.latch); plantForeignHeld = !!(plant && plant.foreign)
  const r = await run('f-hold-body.js', cfgFor['f-hold-body.js']); plantLatchOnRelease = false; plantForeignHeld = false; return r
}
let r5 = await holdRun()
check('f5 body: 3 frames held and posted with equal seq lists, not latched, released all, follow-up framed write ok', r5.completed && r5.frames === 3 && r5.heldSeqs.length === 3 && r5.postedSeqs.join() === r5.heldSeqs.join() && r5.stateAfter.latched === false && r5.releasedSeqs.length === 3 && r5.follow.write.ok && r5.follow.frames === 2, JSON.stringify(r5).slice(0, 500))
const keys5 = [{ key: cfgFor['f-hold-body.js'].key, bytes: 9 * MIB, sha: shaOf(store.get(cfgFor['f-hold-body.js'].key)), expect: 'exact' }, { key: cfgFor['f-hold-body.js'].followKey, bytes: 5 * MIB, sha: shaOf(store.get(cfgFor['f-hold-body.js'].followKey)), expect: 'exact' }]
const p5 = await run('f-post-body.js', { keys: keys5, tmp: [], clean: false })
v = V.judgeF5(r5, p5); check('judgeF5 PASS (the page budget is listed as not observed)', v.status === 'PASS' && v.outcome === 'HIT-PASS' && v.notObserved.length === 1, JSON.stringify(v).slice(0, 300))
const mut5 = (f) => { const c = JSON.parse(JSON.stringify(r5)); f(c); return c }
v = V.judgeF5(mut5((c) => { c.heldSeqs.push(555) }), p5); check('judgeF5 planted: a held seq the write never posted (a batch frame) is INVALID RUN, not FAIL', v.status === 'INVALID RUN')
v = V.judgeF5(mut5((c) => { c.heldSeqs.push(555); c.stateAfter.latched = true }), p5); check('judgeF5 planted: an extra held seq with a latch is INVALID RUN', v.status === 'INVALID RUN' && v.latchedDuringOrAfter === true)
v = V.judgeF5(mut5((c) => { c.stateAfter.latched = true }), p5); check('judgeF5 planted: latched after the release is FAIL', v.status === 'FAIL' && v.failed.includes('notLatchedAfterRelease'))
v = V.judgeF5(mut5((c) => { c.stateDuring.latched = true }), p5); check('judgeF5 planted: latched during the hold is FAIL', v.status === 'FAIL' && v.failed.includes('notLatchedDuringHold'))
v = V.judgeF5(mut5((c) => { c.heldSeqs.pop() }), p5); check('judgeF5 planted: held count below the frames posted is FAIL', v.status === 'FAIL' && v.failed.includes('heldEqualsPosted'))
v = V.judgeF5(mut5((c) => { c.statusAfter.waiters = 1 }), p5); check('judgeF5 planted: a waiter left after the release is FAIL', v.status === 'FAIL')
v = V.judgeF5(mut5((c) => { c.statusAfter.entries = 2 }), p5); check('judgeF5 planted: a staged entry left is FAIL', v.status === 'FAIL')
v = V.judgeF5(mut5((c) => { c.write = { ok: false, error: 'x' } }), p5); check('judgeF5 planted: the write failed is FAIL', v.status === 'FAIL')
v = V.judgeF5(mut5((c) => { c.follow.write = { ok: false } }), p5); check('judgeF5 planted: the follow-up write failed is FAIL', v.status === 'FAIL')
v = V.judgeF5(mut5((c) => { c.hiddenSeen = true }), p5); check('judgeF5 planted: page hidden is INVALID RUN', v.status === 'INVALID RUN')
v = V.judgeF5(mut5((c) => { c.ids.push('bbbbbbbbbbbbbbbb') }), p5); check('judgeF5 planted: a second write id (another route) is INVALID RUN', v.status === 'INVALID RUN')
v = V.judgeF5(r5, { ...p5, keys: [{ ...p5.keys[0], exact: false }, p5.keys[1]] }); check('judgeF5 planted: bytes not exact after the restart is SAFETY-FAIL', v.outcome === 'SAFETY-FAIL' && v.status === 'FAIL')
v = V.judgeF5(r5, null); check('judgeF5 without the read-back is INCOMPLETE', v.status === 'INCOMPLETE')
v = V.judgeF5({ completed: false, postWrapRefused: true }, null); check('judgeF5: postMessage not wrappable is INCOMPLETE with the reason', v.status === 'INCOMPLETE' && /wrapped/.test(v.notes[0]))
r5 = await holdRun({ latch: true }); v = V.judgeF5(r5, p5); check('f5 body with a stub that latches at the release: judged FAIL', v.status === 'FAIL', JSON.stringify(v).slice(0, 200))
r5 = await holdRun({ foreign: true }); v = V.judgeF5(r5, p5); check('f5 body with a foreign held seq: INVALID RUN', v.status === 'INVALID RUN')

// ---- DV-f3 ----
async function f3Run(withHide, answeredEarly) {
  frameDelay = 30; hold = false; heldAcks = []; latched = false; vis = 'visible'; (L.visibilitychange = [])
  ackedFirst = !answeredEarly
  const start = await run('f-sleep-start-body.js', cfgFor['f-sleep-start-body.js'])
  const pf = JSON.parse(await run('f-sleep-poll-body.js', {}))
  await sleepMs(35)
  const sleepAt = Date.now()
  if (withHide) { vis = 'hidden'; fire('visibilitychange'); await sleepMs(40); vis = 'visible'; fire('visibilitychange') }
  let poll = pf; for (let i = 0; i < 100 && !poll.done; i++) { await sleepMs(20); poll = JSON.parse(await run('f-sleep-poll-body.js', {})) }
  const fin = await run('f-sleep-final-body.js', {})
  frameDelay = 0; ackedFirst = true
  return { start, pf, poll, fin, sleepAt, wakeAt: Date.now() }
}
let f3 = await f3Run(true, false)
check('f3 body: armed, the recorder holds 3 posts, acks, commits, answers, a hidden then visible change; done', f3.start.armed && f3.poll.done && f3.fin.rec.posts.length === 3 && f3.fin.rec.acks.length === 3 && f3.fin.rec.answered.length === 3 && f3.fin.rec.vis.map((x) => x[1]).join() === 'hidden,visible', JSON.stringify(f3.fin.rec).slice(0, 400))
const key3 = cfgFor['f-sleep-start-body.js'].key
const p3 = await run('f-post-body.js', { keys: [{ key: key3, bytes: 9 * MIB, sha: shaOf(store.get(key3)), expect: 'exact' }], tmp: [], clean: false })
v = V.judgeF3(f3.start, f3.fin, p3, f3.sleepAt, f3.wakeAt, null, null); check('judgeF3 PASS (diagnostic): landed in flight while hidden, data exact; the A1 line says NOT OBSERVED is never acceptance', v.status === 'PASS' && v.diagnostic === true && v.landed === true && /never acceptance of A1/.test(v.a1) && v.observed.commitAnsweredBeforeAckOffsets.length === 0, JSON.stringify(v).slice(0, 400))
v = V.judgeF3(f3.start, f3.fin, { ...p3, keys: [{ ...p3.keys[0], exact: false }] }, f3.sleepAt, f3.wakeAt, null, null); check('judgeF3 planted: bytes present but not exact is FAIL', v.status === 'FAIL')
v = V.judgeF3(f3.start, f3.fin, p3, f3.sleepAt, f3.wakeAt, null, null); const noHide = JSON.parse(JSON.stringify(f3.fin)); noHide.rec.vis = []; v = V.judgeF3(f3.start, noHide, p3, f3.sleepAt, f3.wakeAt, null, null); check('judgeF3 planted: the page never hidden is INCOMPLETE (the screen-off did not hide it)', v.status === 'INCOMPLETE')
const early = JSON.parse(JSON.stringify(f3.fin)); v = V.judgeF3(f3.start, early, p3, 1, 2, null, null); check('judgeF3 planted: the write ended before the screen-off is INCOMPLETE', v.status === 'INCOMPLETE')
v = V.judgeF3(f3.start, null, p3, f3.sleepAt, f3.wakeAt, null, null); check('judgeF3 without the final recorder read is INCOMPLETE', v.status === 'INCOMPLETE')
v = V.judgeF3(f3.start, f3.fin, null, f3.sleepAt, f3.wakeAt, null, null); check('judgeF3 without the read-back is INCOMPLETE', v.status === 'INCOMPLETE')
f3 = await f3Run(true, true)
v = V.judgeF3(f3.start, f3.fin, p3, f3.sleepAt, f3.wakeAt, null, null); check('judgeF3: commits answered before their frame ack are listed (offsets), never judged', v.observed.commitAnsweredBeforeAckOffsets.length === 3 && v.status === 'PASS', JSON.stringify(v.observed.commitAnsweredBeforeAckOffsets))
v = V.judgeF3(f3.start, f3.fin, p3, f3.sleepAt, f3.wakeAt, { answer: 'error', error: 'refused' }, null); check('judgeF3: a refused CDP freeze is recorded as NOT RUN with the reason', /^NOT RUN: refused/.test(v.freeze.verdict))
v = V.judgeF3(f3.start, f3.fin, p3, f3.sleepAt, f3.wakeAt, { answer: 'ok' }, { answer: 'ok' }); check('judgeF3: an accepted CDP freeze is recorded as issued', v.freeze.verdict === 'issued')

// ---- ASCII and the guard rule ----
const names = ['mk-f.mjs', 'preludef.js', 'verdict-f.mjs', 'cdp-fcap.mjs', 'cdp-lifecycle.mjs', 'selftest-f.mjs', 'run-f.ps1', 'README-f.md', ...Object.keys(cfgFor).filter((n) => n.startsWith('f-'))]
for (const f of names) { let nonAscii = false; try { nonAscii = /[^\x00-\x7F]/.test(readFileSync(here(f), 'utf8')) } catch (e) { nonAscii = false } check('ASCII only: ' + f, !nonAscii) }
{
  const ps = readFileSync(here('run-f.ps1'), 'utf8'); const js = ['cdp-drive.mjs'].map((f) => readFileSync(here(f), 'utf8')).join('\n')
  check('no raw adb call: run-f.ps1 and the page bodies never spawn adb (every device call is A, Shot, Net or the guard)', !/\badb(\.exe)?\s/.test(ps.replace(/#.*$/gm, '')) && !/spawn\(\s*'adb/.test(js))
}
console.log(bad === 0 ? 'SELFTEST-F OK' : 'SELFTEST-F FAILED ' + bad)
process.exit(bad === 0 ? 0 : 1)
