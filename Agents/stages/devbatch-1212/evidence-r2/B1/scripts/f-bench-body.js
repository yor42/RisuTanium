// DV-f2 (RS): the Rust wait. Positive leg: BENCH.commit(.., waitMs) is invoked first, the frame is staged CFG.delayMs later (BENCH.stage), the commit answers ok.
// Control leg: the same commit without waitMs and no frame rejects at once with the missing-stage fault. The key is read back in the page and removed.
// DESIGNED, NOT DEMONSTRATED: the bench registers the stage slot after the ack, so it may orphan for the 70 s hold (no page budget assertion here).
// CFG: { seed, bytes, key, ctlKey, waitMs, delayMs }
const st0 = await waitOn(45000);
if (!isOn(st0)) { return { completed: false, notOn: true, state: st0 }; }
const piece = buf(CFG.seed, CFG.bytes); const want = sha256Of(piece);
const settleOf = (p) => p.then((r) => ({ ok: true, r }), (e) => ({ ok: false, error: errText(e) }));
const out = { state0: st0, waitMs: CFG.waitMs, delayMs: CFG.delayMs, pos: null, ctl: null };
{
  const id = BENCH.newWriteId(); const s0 = await fStatus();
  const t0 = performance.now();
  const cp = settleOf(BENCH.commit(CFG.key, id, 0, CFG.bytes, true, true, undefined, CFG.waitMs));
  await sleep(Math.min(250, CFG.delayMs / 2));
  const mid = await fStatus();
  await sleep(Math.max(0, CFG.delayMs + 20 - (performance.now() - t0)));  // 20 ms of margin so the commit has waited at least delayMs
  let stage; try { const s = await BENCH.stage(id, 0, piece, 20000); stage = { ok: true, seq: s.seq }; } catch (e) { stage = { ok: false, error: errText(e) }; }
  const commit = await cp;
  const s1 = await fStatus();
  const rd = await readHash(CFG.key);
  out.pos = { commit, stage, wallMs: Math.round(performance.now() - t0), waitersMid: mid.waiters === undefined ? null : mid.waiters, waitedDelta: fDelta(s0, s1, 'waited'), waitTimeoutsDelta: fDelta(s0, s1, 'waitTimeouts'),
    waitersAfter: s1.waiters === undefined ? null : s1.waiters, entriesAfter: s1.entries === undefined ? null : s1.entries, status0: s0, statusMid: mid, status1: s1,
    exact: !rd.missing && rd.size === CFG.bytes && rd.sha === want, size: rd.missing ? null : rd.size, removed: await removeKey(CFG.key) };
}
{
  const id = BENCH.newWriteId(); const t0 = performance.now();
  const c = await settleOf(BENCH.commit(CFG.ctlKey, id, 0, CFG.bytes, true, true, undefined));
  const ms = Math.round(performance.now() - t0);
  out.ctl = { commit: c, ms, status: await fStatus(), keySize: await statSize(CFG.ctlKey), state: STATE() };
}
out.completed = true;
return out;
