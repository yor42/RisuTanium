// DV-f1 (RS): visible production writes of CFG.items through BENCH.writeProduction (the page's own route; no hold, no timing change).
// Per item: frames posted, wall, rAF max gap, and the measure_stage_status deltas waited / waitTimeouts (the waited share, N3). The files are kept:
// the host force-stops, restarts and reads them back (f-post-body.js), which is the binding check.
// CFG: { seed, items: [{ label, n, bytes, key }] }   data = pattern stream of seed + n
const st0 = await waitOn(45000);
if (!isOn(st0)) { return { completed: false, notOn: true, state: st0 }; }
const out = { state: st0, vis0: document.visibilityState, hiddenSeen: document.visibilityState !== 'visible', rows: [] };
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') out.hiddenSeen = true; });
for (const it of CFG.items) {
  const data = buf(CFG.seed + it.n, it.bytes);
  const o = makeObs({});
  const before = await fStatus();
  BENCH.observe(o.hooks); BENCH.rafStart();
  let w; try { w = await prodWrite(it.key, data, {}); } finally { BENCH.observe(null); }
  const raf = BENCH.rafStop();
  const after = await fStatus();
  out.rows.push({ label: it.label, bytes: it.bytes, key: it.key, write: w, frames: totalPosts(o), raf, waited: fDelta(before, after, 'waited'), waitTimeouts: fDelta(before, after, 'waitTimeouts'),
    waitersAfter: after.waiters === undefined ? null : after.waiters, entriesAfter: after.entries === undefined ? null : after.entries, before, after, state: STATE() });
}
out.completed = out.rows.every((r) => r.write.ok);
return out;
