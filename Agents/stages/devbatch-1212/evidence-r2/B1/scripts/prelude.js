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
