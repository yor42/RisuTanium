// After a force-stop and restart (or a reload): reads CFG.keys back (exact = size and sha256 in the page equal the host's expectation; absent = no file),
// probes the write temp files, reads the native stage status when the bench exists, and removes the present keys (best effort) when CFG.clean.
// CFG: { keys: [{ key, bytes, sha, expect: 'exact' | 'absent' }], tmp: [{ key, id }], clean: bool }
const out = { keys: null, tmp: null, stageStatus: null, state: null, cleaned: [] };
out.keys = await fCheck(CFG.keys);
out.tmp = await fTmp(CFG.tmp || []);
if (BENCH) { out.stageStatus = await fStatus(); try { out.state = STATE(); } catch (e) { out.state = null; } }
if (CFG.clean) { for (const k of out.keys) { if (k.present) out.cleaned.push({ key: k.key, removed: await removeKey(k.key) }); } }
return out;
