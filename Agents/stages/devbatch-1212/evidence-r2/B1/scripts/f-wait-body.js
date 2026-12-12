// DV-f4 (RS, safety): a bench commit with waitMs and no frame, so Rust holds one waiter. Marks for the host (cdp-drive.mjs): 'meta {...}', 'commit sent',
// 'waiters 1' (measure_stage_status read waiters == 1: the kill (a) or reload (b) lands here), and for (c) 'frame acked' and 'commit answered' (the kill lands there).
// (a)/(b): CFG.oldKey holds an old target written first; the commit names it as finalKey, so a kill must leave the new key absent and the old target untouched.
// (c): no oldKey; the frame is staged CFG.frameAfterMs after the commit, the commit answers ok, the new key must read back exact after the kill.
// CFG: { row, key, oldKey: string|null, oldSeed, oldBytes, seed, bytes, waitMs, frameAfterMs: number|null }
const st0 = await waitOn(45000);
if (!isOn(st0)) { mark('error probe not on'); return { completed: false, notOn: true, state: st0 }; }
let old = null;
if (CFG.oldKey) { old = await prodWrite(CFG.oldKey, buf(CFG.oldSeed, CFG.oldBytes), {}); if (!old.ok) { mark('error old target write failed'); return { completed: false, old }; } }
const id = BENCH.newWriteId();
const piece = buf(CFG.seed, CFG.bytes);
mark('meta ' + JSON.stringify({ id, key: CFG.key, oldKey: CFG.oldKey, bytes: CFG.bytes, row: CFG.row, waitMs: CFG.waitMs }));
const t0 = performance.now();
mark('commit sent');
const cp = BENCH.commit(CFG.key, id, 0, CFG.bytes, true, true, CFG.oldKey || undefined, CFG.waitMs).then((r) => ({ ok: true, r, atMs: Math.round(performance.now() - t0) }), (e) => ({ ok: false, error: errText(e), atMs: Math.round(performance.now() - t0) }));
let w1 = null; const end = performance.now() + 3000;
while (performance.now() < end) { const s = await fStatus(); if (s.waiters === 1) { w1 = { atMs: Math.round(performance.now() - t0), status: s }; break; } await sleep(40); }
mark(w1 ? 'waiters 1' : 'error waiters never 1');
let stage = null;
if (typeof CFG.frameAfterMs === 'number') {
  await sleep(Math.max(0, CFG.frameAfterMs - (performance.now() - t0)));
  try { const s = await BENCH.stage(id, 0, piece, 20000); stage = { ok: true, seq: s.seq }; mark('frame acked'); } catch (e) { stage = { ok: false, error: errText(e) }; mark('error stage ' + stage.error); }
}
const commit = await cp;
mark('commit answered');
return { completed: true, id, old, w1, stage, commit, status: await fStatus() };
