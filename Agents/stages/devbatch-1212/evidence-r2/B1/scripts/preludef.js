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
