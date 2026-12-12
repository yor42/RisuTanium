// node cdp-fcap.mjs <port> --out <file.json> [--ui-wait-sec N] [--need-store2-acks N] [--settle-sec N] [--no-reload]
// DV-f1 PR-build restore capture. Same capture as the #1709 cdp-s5cap.mjs (same capture shape, so verdict-s5.mjs s2Frames / pickUnits / judgeU read it) plus the
// stage_commit_chunk invokes: key, offset, length, last, whether a finalKey was named and the waitMs the page sent (null when absent), then answered ok or not.
// One CDP session registers a new-document script that records every ArrayBuffer posted on __risuTaniumHost (size, visibility, seq at header offset 28),
// flags a STORE2 frame (u32 key length at 32 and the bytes "store2/" at 36) and lists its units with sha256 (crypto.subtle), records every chunkStage ack,
// and tries to wrap __TAURI_INTERNALS__.invoke (stage_commit_store2_units, put_store2_units_b64, stage_commit_chunk). wrapped.invoke says whether that worked;
// when it did not, commits are NOT observed (the verdict says so; it never invents them). Counters live in sessionStorage so they survive the reload that ends
// a UI restore; the host polls the snapshot every 2 s and rewrites --out when it changed. The restore itself is driven by restore-inpage.mjs on a second
// session once this one prints "UI WRITE WINDOW OPEN".
import { writeFileSync } from 'node:fs'
const argv = process.argv.slice(2)
const port = argv[0]; const o = { uiWait: 0, need: 1, settle: 25, reload: true }
for (let i = 1; i < argv.length; i++) {
  if (argv[i] === '--out') o.out = argv[++i]
  else if (argv[i] === '--ui-wait-sec') o.uiWait = Number(argv[++i])
  else if (argv[i] === '--need-store2-acks') o.need = Number(argv[++i])
  else if (argv[i] === '--settle-sec') o.settle = Number(argv[++i])
  else if (argv[i] === '--no-reload') o.reload = false
}
export const SCRIPT = `(() => {
  if (window.__fc) return;
  let S = null;
  try { const raw = sessionStorage.getItem('__fcap'); if (raw) S = JSON.parse(raw); } catch (e) {}
  if (!S) S = { loads: 0, posts: [], acks: [], invokes: [], units: [], wrapped: { host: false, ack: false, invoke: false }, shaMode: (typeof crypto !== 'undefined' && crypto.subtle) ? 'subtle' : 'none' };
  S.loads++; S.wrapped = { host: false, ack: false, invoke: false };
  window.__fc = S;
  const save = () => { try { sessionStorage.setItem('__fcap', JSON.stringify(S)); } catch (e) {} };
  save();
  window.addEventListener('pagehide', save);
  const MAXU = 400, MAXI = 1500;
  const parseUnits = (m, rec) => {
    const dv = new DataView(m); const enc = new TextDecoder(); let off = 32; rec.nUnits = 0;
    while (off + 4 <= m.byteLength) {
      const kl = dv.getUint32(off, true); off += 4;
      if (kl > 4096 || off + kl + 4 > m.byteLength) break;
      const key = enc.decode(new Uint8Array(m, off, kl)); off += kl;
      const dl = dv.getUint32(off, true); off += 4;
      if (off + dl > m.byteLength) break;
      rec.nUnits++;
      if (S.units.length < MAXU) {
        const u = { seq: rec.seq, key, bytes: dl, sha: null };
        S.units.push(u);
        if (S.shaMode === 'subtle') { const copy = m.slice(off, off + dl); crypto.subtle.digest('SHA-256', copy).then((d) => { u.sha = Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join(''); save(); }, () => { u.sha = null; }); }
      }
      off += dl;
    }
  };
  const wrap = () => {
    const h = window.__risuTaniumHost;
    if (h && !h.__fw) {
      h.__fw = true;
      try {
        const orig = h.postMessage.bind(h);
        h.postMessage = function (m) {
          if (m instanceof ArrayBuffer) {
            const rec = { t: Date.now(), bytes: m.byteLength, vis: document.visibilityState, load: S.loads, seq: null, s2: false, len: null, nUnits: null };
            try {
              if (m.byteLength >= 44) {
                const dv = new DataView(m); rec.seq = dv.getUint32(28, true); const kl = dv.getUint32(32, true);
                if (kl >= 7 && kl < 4096 && 36 + kl + 4 <= m.byteLength && String.fromCharCode.apply(null, new Uint8Array(m, 36, 7)) === 'store2/') { rec.s2 = true; rec.len = m.byteLength - 32; parseUnits(m, rec); }
              }
            } catch (e) {}
            S.posts.push(rec); save();
          }
          return orig(m);
        };
        S.wrapped.host = true;
      } catch (e) {}
      try { h.addEventListener('message', (e) => { if (typeof e.data === 'string' && e.data.includes('"bridge":"chunkStage"')) { try { const j = JSON.parse(e.data); S.acks.push({ seq: j.seq, status: j.status, t: Date.now(), load: S.loads }); } catch (x) { S.acks.push({ seq: -1, status: null, raw: e.data.slice(0, 120), load: S.loads }); } save(); } }); S.wrapped.ack = true; } catch (e) {}
    }
    const T = window.__TAURI_INTERNALS__;
    if (T && !T.__fi) {
      try {
        const oi = T.invoke;
        const wi = function (c, a) {
          if ((c === 'stage_commit_store2_units' || c === 'put_store2_units_b64' || c === 'stage_commit_chunk') && S.invokes.length < MAXI) {
            const rec = { c, t: Date.now(), load: S.loads, id: a && typeof a.id === 'string' ? a.id : null, length: a && typeof a.length === 'number' ? a.length : null, n: a && typeof a.body === 'string' ? a.body.length : null, phase: 'sent' };
            if (c === 'stage_commit_chunk') { rec.key = a && typeof a.key === 'string' ? a.key : null; rec.offset = a && typeof a.offset === 'number' ? a.offset : null; rec.last = !!(a && a.last); rec.hasFinalKey = !!(a && a.finalKey !== undefined); rec.waitMs = a && typeof a.waitMs === 'number' ? a.waitMs : null; }
            S.invokes.push(rec); save();
            const r = oi.apply(this, arguments);
            try { Promise.resolve(r).then(() => { rec.phase = 'answered'; rec.ok = true; save(); }, () => { rec.phase = 'answered'; rec.ok = false; save(); }); } catch (e) {}
            return r;
          }
          return oi.apply(this, arguments);
        };
        T.invoke = wi; T.__fi = true;
        S.wrapped.invoke = (T.invoke === wi);
      } catch (e) { S.wrapped.invoke = false; }
    }
    return S.wrapped.host && S.wrapped.ack;
  };
  if (!wrap()) { const iv = setInterval(() => { if (wrap()) clearInterval(iv); }, 5); setTimeout(() => clearInterval(iv), 90000); }
})()`
if (process.argv[1] && process.argv[1].endsWith('cdp-fcap.mjs')) await main()
async function main() {
  if (!port || !o.out) { console.error('usage: node cdp-fcap.mjs <port> --out <file> [--ui-wait-sec N] [--need-store2-acks N] [--settle-sec N] [--no-reload]'); process.exit(2) }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json', { signal: AbortSignal.timeout(15000) })).json()
  const page = targets.find((t) => t.type === 'page' && !String(t.url).startsWith('devtools://'))
  if (!page) { writeFileSync(o.out, JSON.stringify({ error: 'no page target' })); process.exit(2) }
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  let nextId = 1; const waiting = new Map()
  socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id !== undefined && waiting.has(m.id)) { const r = waiting.get(m.id); waiting.delete(m.id); r(m) } }
  await new Promise((r) => { socket.onopen = r })
  const send = (method, params = {}) => new Promise((resolve) => { const id = nextId++; waiting.set(id, resolve); socket.send(JSON.stringify({ id, method, params })) })
  const evalJs = async (expression) => { try { const r = await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }), sleep(8000).then(() => null)]); return r && r.result && r.result.result ? r.result.result.value : undefined } catch (e) { return undefined } }
  const out = { startedWall: Date.now(), reloaded: false, pageReady: false, probeAcked: false }
  await send('Page.enable')
  await evalJs("try { sessionStorage.removeItem('__fcap') } catch (e) {}; true")
  const added = await send('Page.addScriptToEvaluateOnNewDocument', { source: SCRIPT })
  out.scriptAdded = !added.error
  if (o.reload) { await send('Page.reload', {}); out.reloaded = true; await sleep(4000) }
  const readyEnd = Date.now() + 90000
  while (Date.now() < readyEnd) {
    const v = await evalJs("typeof window.__TAURI_INTERNALS__ === 'object' && typeof window.__risuTaniumHost === 'object' && document.readyState === 'complete' && !!window.__fc")
    if (v === true) { out.pageReady = true; break }
    await sleep(1000)
  }
  const snap = () => evalJs('JSON.stringify(window.__fc || null)').then((s) => { try { return s ? JSON.parse(s) : null } catch (e) { return null } })
  const probeEnd = Date.now() + 45000
  let s = null
  while (Date.now() < probeEnd) { s = await snap(); if (s && s.acks.some((a) => a.status === -3)) { out.probeAcked = true; break } await sleep(1000) }
  out.afterProbeMs = Date.now() - out.startedWall
  const flush = (cur, done) => { out.capture = cur; out.finishedWall = Date.now(); out.uiWaitSec = o.uiWait; out.windowDone = !!done; writeFileSync(o.out, JSON.stringify(out, null, 1)) }
  let lastSig = null
  if (o.uiWait > 0) {
    flush(s, false)
    console.log('UI WRITE WINDOW OPEN for ' + o.uiWait + ' s: run the restore of the small synthetic backup now')
    const uiEnd = Date.now() + o.uiWait * 1000
    let lastChange = Date.now(); let started = false
    while (Date.now() < uiEnd) {
      const cur = await snap()
      if (cur) {
        s = cur
        const sig = cur.posts.length + ':' + cur.acks.length + ':' + cur.invokes.length + ':' + cur.loads + ':' + cur.units.filter((u) => u.sha).length
        if (sig !== lastSig) { lastSig = sig; lastChange = Date.now(); flush(cur, false) }
        const s2seq = new Set(cur.posts.filter((p) => p.s2).map((p) => p.seq))
        const ok0 = cur.acks.filter((a) => a.status === 0 && s2seq.has(a.seq)).length
        if (ok0 >= o.need) started = true
        if (started && Date.now() - lastChange > o.settle * 1000) { out.uiDone = true; break }
      }
      await sleep(2000)
    }
  }
  flush((await snap()) || s, true)
  socket.close()
  process.exit(0)
}
