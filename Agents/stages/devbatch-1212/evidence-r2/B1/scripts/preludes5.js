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
