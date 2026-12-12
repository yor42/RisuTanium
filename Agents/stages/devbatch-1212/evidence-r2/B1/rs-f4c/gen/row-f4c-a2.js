(async () => {
// Synthetic byte pattern shared by the page prelude (embedded by mk.mjs) and the host expect.mjs. No DOM, no Node API.
// The stream is a series of 64 KiB units: unit u is the seeded xorshift32 block of `seed` whose first four bytes hold u (LE).
// Any chunking that starts on a unit boundary reproduces the same stream, so the host can hash it with node:crypto.
const UNIT = 65536;
const patCache = new Map();
function patBase(seed) {
  let b = patCache.get(seed);
  if (b) return b;
  b = new Uint8Array(UNIT);
  let x = (seed >>> 0) || 0x9e3779b9;
  for (let i = 0; i < UNIT; i += 4) {
    x = (x ^ (x << 13)) >>> 0; x = (x ^ (x >>> 17)) >>> 0; x = (x ^ (x << 5)) >>> 0;
    b[i] = x & 255; b[i + 1] = (x >>> 8) & 255; b[i + 2] = (x >>> 16) & 255; b[i + 3] = (x >>> 24) & 255;
  }
  patCache.set(seed, b);
  return b;
}
// Fills buf with the stream bytes of units startUnit.. (the last unit may be partial).
function patFill(buf, seed, startUnit) {
  const base = patBase(seed);
  for (let o = 0, u = startUnit; o < buf.length; o += UNIT, u++) {
    const n = Math.min(UNIT, buf.length - o);
    buf.set(n === UNIT ? base : base.subarray(0, n), o);
    if (n >= 4) { buf[o] = u & 255; buf[o + 1] = (u >>> 8) & 255; buf[o + 2] = (u >>> 16) & 255; buf[o + 3] = (u >>> 24) & 255; }
  }
}

// Incremental SHA-256 (the page has no streaming digest). Verified against node:crypto by selftest.mjs.
function Sha256() {
  const K = new Uint32Array(64), H = new Uint32Array(8), W = new Uint32Array(64);
  const frac = (v) => Math.floor((v - Math.floor(v)) * 4294967296) >>> 0;
  const primes = []; for (let n = 2; primes.length < 64; n++) { if (primes.every((p) => n % p)) primes.push(n); }
  for (let i = 0; i < 64; i++) K[i] = frac(Math.cbrt(primes[i]));
  for (let i = 0; i < 8; i++) H[i] = frac(Math.sqrt(primes[i]));
  const tail = new Uint8Array(64); let tl = 0, total = 0;
  function block(p, o) {
    for (let i = 0; i < 16; i++) { const j = o + i * 4; W[i] = ((p[j] << 24) | (p[j + 1] << 16) | (p[j + 2] << 8) | p[j + 3]) >>> 0; }
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  function update(data) {
    total += data.length; let i = 0;
    if (tl > 0) {
      const n = Math.min(64 - tl, data.length); tail.set(data.subarray(0, n), tl); tl += n; i = n;
      if (tl < 64) return;
      block(tail, 0); tl = 0;
    }
    for (; i + 64 <= data.length; i += 64) block(data, i);
    if (i < data.length) { tail.set(data.subarray(i), 0); tl = data.length - i; }
  }
  function hex() {
    const bits = total * 8; const pad = new Uint8Array(((tl < 56 ? 56 : 120) - tl) + 8); pad[0] = 0x80;
    const hi = Math.floor(bits / 4294967296), lo = bits >>> 0; const n = pad.length;
    pad[n - 8] = hi >>> 24; pad[n - 7] = (hi >>> 16) & 255; pad[n - 6] = (hi >>> 8) & 255; pad[n - 5] = hi & 255;
    pad[n - 4] = lo >>> 24; pad[n - 3] = (lo >>> 16) & 255; pad[n - 2] = (lo >>> 8) & 255; pad[n - 1] = lo & 255;
    const keep = total; update(pad); total = keep;
    return [...H].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  return { update, hex };
}

// Stage frame builder for the N1 page (no bench exists in a non-measure build). Same layout as stageFrame.ts:
// RSTG, version 1, three zero bytes, 8 id bytes, u64 LE offset, u32 LE body length, u32 LE seq, body.
function encFrame(seq, idHex, offset, body) {
  const buffer = new ArrayBuffer(32 + body.length); const bytes = new Uint8Array(buffer); const view = new DataView(buffer);
  bytes.set([0x52, 0x53, 0x54, 0x47, 1, 0, 0, 0], 0);
  for (let i = 0; i < 8; i++) bytes[8 + i] = parseInt(idHex.slice(i * 2, i * 2 + 2), 16);
  view.setBigUint64(16, BigInt(offset), true); view.setUint32(24, body.length, true); view.setUint32(28, seq, true);
  bytes.set(body, 32);
  return buffer;
}

// Page helpers (embedded after pattern.js and sha256.js by mk.mjs). Runs inside the page through CDP.
const TAU = window.__TAURI_INTERNALS__;
const inv = (cmd, args) => TAU.invoke(cmd, args);
const CODES = new Uint8Array(64); { const s = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; for (let i = 0; i < 64; i++) CODES[i] = s.charCodeAt(i); }
function b64(bytes) {
  const length = bytes.length, whole = length - (length % 3), parts = [];
  const STEP = 3 * 65536, out = new Uint8Array((STEP / 3) * 4), dec = new TextDecoder();
  for (let start = 0; start < whole; start += STEP) {
    const end = Math.min(start + STEP, whole); let o = 0;
    for (let i = start; i < end; i += 3) {
      const g = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out[o++] = CODES[g >> 18]; out[o++] = CODES[(g >> 12) & 63]; out[o++] = CODES[(g >> 6) & 63]; out[o++] = CODES[g & 63];
    }
    parts.push(dec.decode(out.subarray(0, o)));
  }
  const rest = length - whole;
  if (rest === 1) { const g = bytes[whole] << 16; parts.push(String.fromCharCode(CODES[g >> 18], CODES[(g >> 12) & 63]) + '=='); }
  else if (rest === 2) { const g = (bytes[whole] << 16) | (bytes[whole + 1] << 8); parts.push(String.fromCharCode(CODES[g >> 18], CODES[(g >> 12) & 63], CODES[(g >> 6) & 63]) + '='); }
  return parts.join('');
}
const rid = () => { const a = new Uint8Array(8); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); };
const kid = () => rid().slice(0, 8);
const med = (x) => { if (!x.length) return null; const s = [...x].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIB = 1048576;
const BENCH = globalThis.__risuStageBench;
// One event for the host: the cdp-drive.mjs binding. A no-op under plain cdp.mjs.
const mark = (text) => { if (typeof globalThis.__mark === 'function') globalThis.__mark(String(text)); };
const errText = (e) => (e && e.message) ? String(e.message) : String(e);
const asU8 = (r) => (r instanceof ArrayBuffer) ? new Uint8Array(r) : ArrayBuffer.isView(r) ? new Uint8Array(r.buffer, r.byteOffset, r.byteLength) : Uint8Array.from(r);
// SHA-256 and size of a stored file through read_range pieces; the 56-byte trailer carries the total size (first 8 bytes, LE).
async function readHash(key) {
  const sha = Sha256(); let off = 0, total = -1;
  try {
    for (;;) {
      const u8 = asU8(await inv('read_range', { key, offset: off, len: 8 * MIB }));
      if (u8.length < 56) return { missing: false, error: 'short reply ' + u8.length };
      const piece = u8.subarray(0, u8.length - 56);
      total = Number(new DataView(u8.buffer, u8.byteOffset + u8.length - 56, 8).getBigUint64(0, true));
      sha.update(piece); off += piece.length;
      if (piece.length === 0 || off >= total) break;
    }
  } catch (e) { return { missing: true, error: errText(e) }; }
  return { missing: false, size: total, read: off, sha: sha.hex() };
}
// Size of a stored file (null when absent) without reading its body.
async function statSize(key) {
  try { const u8 = asU8(await inv('read_range', { key, offset: 0, len: 0 })); return Number(new DataView(u8.buffer, u8.byteOffset + u8.length - 56, 8).getBigUint64(0, true)); } catch (e) { return null; }
}
const removeKey = async (key) => { try { await inv('app_fs_remove', { key }); return true; } catch (e) { return false; } };
const longtasks = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) longtasks.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch (e) {}
// Writes one staged chunked file with the bench primitives only (the P/V1 loops need no whole-file buffer).
// Mirrors writeStaged: stage, then commit; at depth 2 stage k+1 while commit k runs; any failure aborts and rethrows.
// hooks.afterAck(k, offset), hooks.beforeCommit(k, last) and hooks.afterCommit(k, last, result) let a row place marks and holds.
async function stagedLoop(key, seed, totalBytes, chunkBytes, depth, durable, hooks) {
  const id = hooks && hooks.id ? hooks.id : rid(); const h = hooks || {};
  const n = Math.ceil(totalBytes / chunkBytes); const chunk = new Uint8Array(chunkBytes); const per = [];
  let running = null, runningIndex = -1, flushed = true;
  const settle = async () => { if (running === null) return; const r = await running; running = null; flushed = flushed && r.flushed; per[runningIndex].commitMs = r.commitMs; if (h.afterCommit) await h.afterCommit(runningIndex + 1, false, r); };
  patFill(chunk, seed, 0);
  const startMs = performance.now();
  try {
    for (let k = 0; k < n; k++) {
      const off = k * chunkBytes, len = Math.min(chunkBytes, totalBytes - off), last = k === n - 1;
      if (k > 0) patFill(chunk, seed, off / UNIT);
      const piece = len === chunkBytes ? chunk : chunk.subarray(0, len);
      const s = await BENCH.stage(id, off, piece, h.ackTimeoutMs || 20000);
      if (h.afterAck) await h.afterAck(k + 1, off);
      await settle();
      per.push({ offset: off, length: len, postToAckMs: s.postToAckMs, holdUs: s.holdUs, commitMs: 0 });
      if (h.beforeCommit) await h.beforeCommit(k + 1, last);
      const committing = BENCH.commit(key, id, off, len, last, durable);
      if (depth === 2 && !last) { running = committing; runningIndex = k; }
      else { const r = await committing; flushed = flushed && r.flushed; per[k].commitMs = r.commitMs; if (h.afterCommit) await h.afterCommit(k + 1, last, r); }
    }
  } catch (e) {
    try { if (running) await running.catch(() => undefined); } catch (e2) {}
    try { await BENCH.abort(key, id); } catch (e2) {}
    throw e;
  }
  return { id, startMs, endMs: performance.now(), flushed, bytes: totalBytes, chunks: per };
}
// Base64 write_chunk loop (arm A serial, arm A2 pre-encodes the next chunk while the call is in flight), as in the #1693 q3 body.
async function b64Loop(key, seed, totalBytes, chunkBytes, preEncode, durable, hooks) {
  const h = hooks || {}; const id = h.id || rid(); const n = Math.ceil(totalBytes / chunkBytes); const chunk = new Uint8Array(chunkBytes);
  const encMs = [], invMs = []; let nextText = null, flushed = true;
  patFill(chunk, seed, 0);
  const startMs = performance.now();
  for (let k = 0; k < n; k++) {
    const off = k * chunkBytes, len = Math.min(chunkBytes, totalBytes - off), last = k === n - 1;
    let e0 = performance.now(); let text;
    if (nextText !== null) { text = nextText; nextText = null; }
    else { if (k > 0) patFill(chunk, seed, off / UNIT); text = b64(len === chunkBytes ? chunk : chunk.subarray(0, len)); }
    encMs.push(performance.now() - e0);
    if (h.beforeCommit) await h.beforeCommit(k + 1, last);
    const t0 = performance.now();
    const p = inv('write_chunk', { key, id, offset: off, data: text, last, durable });
    if (preEncode && !last) {
      e0 = performance.now(); const noff = off + chunkBytes; patFill(chunk, seed, noff / UNIT);
      nextText = b64(Math.min(chunkBytes, totalBytes - noff) === chunkBytes ? chunk : chunk.subarray(0, totalBytes - noff)); encMs.push(performance.now() - e0);
    }
    const r = await p; invMs.push(performance.now() - t0);
    if (r && r.flushed === false) flushed = false;
    if (h.afterCommit) await h.afterCommit(k + 1, last, r);
  }
  return { id, startMs, endMs: performance.now(), flushed, bytes: totalBytes, encMs, invMs };
}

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

// #1709 S3 page helpers (embedded by mk-s3.mjs after preludeb.js). Runs inside the page through CDP.
// Asset keys are store keys under `assets/`; every synthetic key of this harness starts with `assets/risu-1709-s3-`.
const S3_MAX_ENTRY_BYTES = 8 * MIB - 256 * 1024; // the restore's own batchBytes (ANDROID_ASSET_BATCH_LIMITS)
const S3_REC_KEY = '__s3rec';
// Entries of one synthetic batch: sizes[i] bytes of the pattern stream of seed + i, at key <prefix><i>.
function batchEntries(prefix, seed, sizes) { return sizes.map((n, i) => ({ key: prefix + i, data: buf(seed + i, n) })); }
// Read-back of keys: present, size, sha. Never throws.
async function readKeys(list) {
  const out = [];
  for (const c of list) {
    const r = await readHash(c.key);
    const present = !r.missing && r.size !== undefined && r.size >= 0;
    out.push({ key: c.key, present, size: present ? r.size : null, sha: present ? r.sha : null, error: r.error || null,
      exact: present && c.bytes !== undefined && r.size === c.bytes && r.sha === c.sha });
  }
  return out;
}
// Count and total bytes under assets/ (information only; null when the command is unavailable).
async function listAssetTotals() {
  try {
    const l = await inv('list_assets_sized');
    if (!Array.isArray(l)) return null;
    let bytes = 0; for (const it of l) bytes += Number(it[1]) || 0;
    return { count: l.length, bytes };
  } catch (e) { return { error: errText(e) }; }
}
// The restore recorder's last saved snapshot (written by s3rec-arm-body.js on every event and at pagehide).
function savedRec() { try { const raw = sessionStorage.getItem(S3_REC_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }

// #1709 S5 page helpers (embedded by mk-s5.mjs after preludes3.js). Runs inside the page through CDP.
// Store2 unit keys of this harness all start with store2/risu-1709-s5/ ; the bytes are the synthetic pattern stream of seed + i.
const S5_ROOT = 'store2/risu-1709-s5/';
const S5_READ_KEYS = 32;
// Units of one synthetic batch: n units of `per` bytes at <dir>/u<i>, data = pattern stream of seed + i.
function s5Units(dir, seed, n, per) { const out = []; for (let i = 0; i < n; i++) out.push({ key: dir + '/u' + i, bytes: buf(seed + i, per) }); return out; }
// Byte length of the frames encodeStore2PutFrames makes of these units: [u32 keyLen][key][u32 dataLen][data] each.
function s5FramesLen(units) { const enc = new TextEncoder(); let n = 0; for (const u of units) n += 8 + enc.encode(u.key).length + u.bytes.length; return n; }
// The unit files of keys through read_store2_units (reply: per key [u8 status][u32 LE length][body]; status 0 = ok, 1 = missing).
// Never throws; each entry: { key, present, size, sha, status, error }.
async function s5ReadUnits(keys) {
  const out = [];
  for (let at = 0; at < keys.length; at += S5_READ_KEYS) {
    const part = keys.slice(at, at + S5_READ_KEYS);
    let u8 = null, error = null;
    try { u8 = asU8(await inv('read_store2_units', { keys: part })); } catch (e) { error = errText(e); }
    let off = 0;
    for (const key of part) {
      if (!u8) { out.push({ key, present: false, size: null, sha: null, status: null, error }); continue; }
      if (u8.length - off < 5) { out.push({ key, present: false, size: null, sha: null, status: null, error: 'reply ends inside a frame header' }); continue; }
      const status = u8[off]; const len = new DataView(u8.buffer, u8.byteOffset + off + 1, 4).getUint32(0, true); off += 5;
      if (len > u8.length - off) { out.push({ key, present: false, size: null, sha: null, status, error: 'reply ends inside a frame body' }); off = u8.length; continue; }
      if (status === 0) { const s = Sha256(); s.update(u8.subarray(off, off + len)); out.push({ key, present: true, size: len, sha: s.hex(), status, error: null }); }
      else out.push({ key, present: false, size: null, sha: null, status, error: null });
      off += len;
    }
  }
  return out;
}
// Read-back of expected units [{ key, bytes, sha }]: present, size, sha and exact (sha null in the expectation = size only).
async function s5Check(list) {
  const got = await s5ReadUnits(list.map((c) => c.key));
  return got.map((r, i) => { const c = list[i]; return { key: r.key, present: r.present, size: r.size, sha: r.sha, status: r.status, error: r.error, exact: r.present && r.size === c.bytes && (c.sha === null || c.sha === undefined || r.sha === c.sha) }; });
}
// Best-effort cleanup of present keys (app_fs_remove may refuse store2 keys; the outcome is recorded, never thrown).
async function s5Clean(entries) { const out = []; for (const e of entries) { if (e.present) out.push({ key: e.key, removed: await removeKey(e.key) }); } return out; }
// Is a "risu-write-<id>.tmp" file next to the unit keys present? Only the name the stage id gives can be probed from the page (no directory listing).
async function s5TmpPresent(keys, id) { if (!id || !keys.length) return null; const k = tempKeyOf(keys[0], id); const n = await statSize(k); return { key: k, present: n !== null, size: n }; }
const s5Stats = () => { try { return BENCH.store2PutStats(); } catch (e) { return null; } };

// #1726 stage F page helpers (embedded by mk-f.mjs after preludes5.js). Runs inside the page through CDP, RS build for the bench rows.
// Every key of this harness starts with modeldata/risu-1726-f- and carries the run tag; the bytes are the pattern stream of a seed.
// measure_stage_status through the bench: { entries, bytes, waiters, waited, waitTimeouts }; never throws.
const fStatus = async () => { try { return await BENCH.stageStatus(); } catch (e) { return { error: errText(e) }; } };
const fDelta = (a, b, k) => (a && b && typeof a[k] === 'number' && typeof b[k] === 'number') ? b[k] - a[k] : null;
// Read-back of [{ key, bytes, sha, expect: 'exact' | 'absent' }]: present, size, sha, exact (expect exact) and absentOk (expect absent). Never throws.
async function fCheck(list) {
  const out = [];
  for (const c of list) {
    const r = await readHash(c.key);
    const present = !r.missing && r.size !== undefined && r.size >= 0;
    out.push({ key: c.key, expect: c.expect, present, size: present ? r.size : null, sha: present ? r.sha : null, error: r.error || null,
      exact: c.expect === 'exact' && present && r.size === c.bytes && r.sha === c.sha, absentOk: c.expect === 'absent' && !present });
  }
  return out;
}
// The write temp file next to a key for a stage id, by size (null = absent).
async function fTmp(list) { const out = []; for (const c of list) { const k = tempKeyOf(c.key, c.id); const n = await statSize(k); out.push({ key: k, present: n !== null, size: n }); } return out; }
// Records the seq of every stage frame the page posts on the host channel (u32 LE at header offset 28). Returns null when the property is not writable.
function fWrapPosts() {
  const h = window.__risuTaniumHost;
  if (!h || typeof h.postMessage !== 'function') return null;
  const orig = h.postMessage; const rec = { seqs: [], lens: [], restore: null };
  const wrapped = function (m) {
    if (m instanceof ArrayBuffer && m.byteLength >= 32) { rec.seqs.push(new DataView(m).getUint32(28, true)); rec.lens.push(m.byteLength - 32); }
    return orig.apply(this, arguments);
  };
  try { h.postMessage = wrapped; } catch (e) { return null; }
  if (h.postMessage !== wrapped) return null;
  rec.restore = () => { try { h.postMessage = orig; } catch (e) {} };
  return rec;
}

const CFG = {"oldSeed":2600450,"bytes":1048576,"oldKey":null,"row":"c","seed":2600400,"oldBytes":262144,"frameAfterMs":2000,"waitMs":10000,"key":"modeldata/risu-1726-f-r6b1d69f3-f4c-a2-new"}
;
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

})()
