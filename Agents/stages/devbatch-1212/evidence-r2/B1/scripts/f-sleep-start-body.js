// DV-f3 step 1 (RS, diagnostic): arms the recorder window.__f3 and STARTS one long visible production write; returns at once.
// The host sends KEYCODE_SLEEP (or a CDP lifecycle freeze) while the write runs. The recorder keeps wall times (Date.now) of visibility changes, freeze/resume
// events and every hook of the writer: frame post, frame ack, commit start, commit answer (by offset). It never judges A1.
// CFG: { tag, seed, bytes, key }
const st0 = await waitOn(45000);
if (!isOn(st0)) { return { armed: false, on: false, state: st0 }; }
const data = buf(CFG.seed, CFG.bytes);
const R = window.__f3 = { tag: CFG.tag, t0: Date.now(), on: true, visAtStart: document.visibilityState, vis: [], lifecycle: [], posts: [], acks: [], commits: [], answered: [],
  write: null, done: false, doneAt: null, statusBefore: null, statusAfter: null, stateAtEnd: null, bytes: CFG.bytes, key: CFG.key };
const now = () => Date.now();
document.addEventListener('visibilitychange', () => R.vis.push([now(), document.visibilityState]));
document.addEventListener('freeze', () => R.lifecycle.push([now(), 'freeze']));
document.addEventListener('resume', () => R.lifecycle.push([now(), 'resume']));
BENCH.observe({
  afterFramePost: (i) => { R.posts.push([now(), i.offset, document.visibilityState]); },
  onFrameAcked: (i) => { R.acks.push([now(), i.offset]); },
  beforeCommit: (i) => { R.commits.push([now(), i.offset]); },
  onCommitAnswered: (i) => { R.answered.push([now(), i.offset]); },
});
R.statusBefore = await fStatus();
R.writeStartedAt = now();
(async () => { let w = null; for (let i = 0; i < (CFG.reps || 1); i++) { w = await prodWrite(CFG.key, data, {}); if (!w || !w.ok) break; } return w; })().then(async (w) => { R.write = w; BENCH.observe(null); R.statusAfter = await fStatus(); R.stateAtEnd = STATE(); R.done = true; R.doneAt = now(); });
return { armed: true, on: true, vis: R.visAtStart, at: R.writeStartedAt };
