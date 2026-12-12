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
