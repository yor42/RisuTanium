// DV-f5 (RS, binding A1): visible page, BENCH.holdAcks(true), one production write of CFG.bytes through the page's own writer, then BENCH.releaseAcks().
// The page wraps the host channel's postMessage to list the seq of every frame posted during the hold; BENCH.heldAckSeqs() is compared with that list
// (a held seq that no production frame carries is another route's frame: INVALID RUN, not a fail). The page's slot budget is not exposed by the bench handle, so
// the follow-up check is a second ordinary framed write (budget not exhausted, page not latched) plus the native stage status.
// CFG: { seed, bytes, key, followSeed, followBytes, followKey }
const st0 = await waitOn(45000);
if (!isOn(st0)) { return { completed: false, notOn: true, state: st0 }; }
const out = { keyMain: CFG.key, state0: st0, vis0: document.visibilityState, hiddenSeen: document.visibilityState !== 'visible' };
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') out.hiddenSeen = true; });
const data = buf(CFG.seed, CFG.bytes);
const rec = fWrapPosts();
if (!rec) { out.postWrapRefused = true; return out; }
const o = makeObs({});
out.statusBefore = await fStatus();
BENCH.observe(o.hooks);
BENCH.holdAcks(true);
const t0 = performance.now();
let w; try { w = await prodWrite(CFG.key, data, {}); } finally { BENCH.observe(null); }
out.write = w; out.wallMs = Math.round(performance.now() - t0);
out.heldSeqs = BENCH.heldAckSeqs().slice();
out.postedSeqs = rec.seqs.slice(); out.postedLens = rec.lens.slice();
out.frames = totalPosts(o); out.ids = o.ids.slice();
out.stateDuring = STATE(); out.statusDuring = await fStatus();
out.releasedSeqs = BENCH.releaseAcks();
await sleep(1500);
out.stateAfter = STATE(); out.statusAfter = await fStatus();
const fo = makeObs({});
BENCH.observe(fo.hooks);
let fw; try { fw = await prodWrite(CFG.followKey, buf(CFG.followSeed, CFG.followBytes), {}); } finally { BENCH.observe(null); }
rec.restore();
out.follow = { write: fw, frames: totalPosts(fo), state: STATE() };
out.completed = true;
return out;
