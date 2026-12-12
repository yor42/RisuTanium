// #1709 S2b page helpers (embedded by mk-b.mjs after prelude.js). Runs inside the page through CDP, RS build only (needs BENCH).
// The production writer is reached through BENCH.writeProduction; its steps are watched through BENCH.observe(hooks),
// whose hooks exist only in the measure page build. Marks (`mark`) are the landing events the host judges.
const STATE = () => BENCH.binaryStageState();
// Polls until the probe has decided: resolves with { probe, latched } (`on` and not latched is the usable state).
async function waitOn(ms) {
  const end = performance.now() + ms; let s = STATE();
  while (performance.now() < end && s.probe !== 'on' && s.probe !== 'off' && !s.latched) { await sleep(250); s = STATE(); }
  return s;
}
const isOn = (s) => s.probe === 'on' && !s.latched;
const buf = (seed, bytes) => { const b = new Uint8Array(bytes); patFill(b, seed, 0); return b; };
const sha256Of = (u8) => { const s = Sha256(); s.update(u8); return s.hex(); };
const tempKeyOf = (key, id) => key.slice(0, key.lastIndexOf('/') + 1) + 'risu-write-' + id + '.tmp';
// One production write; never throws.
async function prodWrite(key, bytes, opts) {
  try { const r = await BENCH.writeProduction(key, bytes, Object.assign({ durable: true }, opts || {})); return { ok: true, ms: Math.round(r.endMs - r.startMs), flushed: r.flushed }; }
  catch (e) { return { ok: false, error: errText(e) }; }
}
// Observer factory. h: { key, totalBytes, holdAt, holdMs, meta, row, beforeK(k, info, obs, rec) }.
// Per write id (the observer's info.id): posts, acks and the running counters kAck/kSent/kAns. Marks per id k (1-based):
// 'ack k', 'commit k sent' (immediately before the commit call), 'commit k answered'. A mark equal to h.holdAt pauses holdMs.
// 'meta {id,...}' is marked once, at the first frame post of the first id (when h.meta).
function makeObs(h) {
  h = h || {};
  const o = { ids: [], byId: {}, firstHolds: [], switches: [], hideAt: null, hiddenSeen: false };
  const rec = (id) => {
    if (!o.byId[id]) {
      o.byId[id] = { posts: [], acks: 0, answered: 0, kAck: 0, kSent: 0, kAns: 0 };
      o.ids.push(id);
      const fh = o.firstHolds.find((x) => x.id === null && x.form === 'framed'); if (fh) fh.id = id;
      if (h.meta && o.ids.length === 1) mark('meta ' + JSON.stringify({ id, key: h.key, n: h.totalBytes ? Math.ceil(h.totalBytes / (4 * MIB)) : null, mode: 'production', row: h.row || null }));
    }
    return o.byId[id];
  };
  o.emit = async (name) => { mark(name); if (h.holdAt && h.holdAt === name) await sleep(h.holdMs || 4000); };
  o.hooks = {
    onFirstHold: (len, form) => { const s = STATE(); o.firstHolds.push({ len, form, vis: document.visibilityState, probe: s.probe, latched: s.latched, id: null, t: performance.now() }); },
    afterFramePost: (i) => { const r = rec(i.id); r.posts.push({ offset: i.offset, length: i.length, t: performance.now(), vis: document.visibilityState }); },
    onFrameAcked: async (i) => { const r = rec(i.id); r.acks++; r.kAck++; await o.emit('ack ' + r.kAck); },
    beforeCommit: async (i) => {
      const r = rec(i.id); r.kSent++; const k = r.kSent;
      if (h.beforeK) await h.beforeK(k, i, o, r);
      await o.emit('commit ' + k + ' sent');
    },
    onCommitAnswered: async (i) => { const r = rec(i.id); r.answered++; r.kAns++; await o.emit('commit ' + r.kAns + ' answered'); },
    onRouteSwitch: (i) => { o.switches.push({ id: i.id, t: performance.now(), vis: document.visibilityState }); },
  };
  return o;
}
const totalPosts = (o) => o.ids.reduce((n, id) => n + o.byId[id].posts.length, 0);
const postBytes = (o, id) => o.byId[id].posts.reduce((n, p) => n + p.length, 0);
// Records the first hidden moment of the page (performance.now) in o.hideAt.
function watchHide(o) {
  const f = () => { if (document.visibilityState === 'hidden' && o.hideAt === null) { o.hideAt = performance.now(); o.hiddenSeen = true; } };
  document.addEventListener('visibilitychange', f); f();
  return () => document.removeEventListener('visibilitychange', f);
}
