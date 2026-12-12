// Page-side snippets and the chunk plan of restore-inpage.mjs. Kept apart so selftest-inpage.mjs can run the very same text offline.
import { readFileSync } from 'node:fs'
const shaSource = readFileSync(new URL('./sha256.js', import.meta.url), 'utf8')

export const MIB = 1048576
// Chunk plan: [offset, length] pairs covering [0, size) in pieces of at most `chunk` bytes. No overlap, no gap, no empty piece.
export function planChunks(size, chunk) {
  if (!Number.isInteger(size) || size < 0) throw new Error('bad size')
  if (!Number.isInteger(chunk) || chunk < 1) throw new Error('bad chunk')
  const out = []
  for (let o = 0; o < size; o += chunk) out.push([o, Math.min(chunk, size - o)])
  return out
}

export const PAGE_INIT = `(() => { window.__ip = { parts: [], bytes: 0, file: null, state: { confirms: [], changed: false } }; return true })()`
// One chunk: base64 text -> bytes -> one Blob part. The bytes are dropped at once; only the Blob handle is kept.
export const pageAppend = (b64) => `(() => { const s = atob(${JSON.stringify(b64)}); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); window.__ip.parts.push(new Blob([u])); window.__ip.bytes += u.length; return window.__ip.bytes })()`
export const pageBuild = (name, lastModified) => `(() => { const p = window.__ip; p.file = new File(p.parts, ${JSON.stringify(name)}, { type: 'application/octet-stream', lastModified: ${Number(lastModified) || 0} }); p.parts = null; return { size: p.file.size, name: p.file.name } })()`
// Incremental sha256 of the built File in 4 MiB slices (sha256.js, the page has no streaming digest).
export const pageHash = () => `(async () => { ${shaSource}\n const f = window.__ip.file; const h = Sha256(); const step = 4 * 1048576; for (let o = 0; o < f.size; o += step) h.update(new Uint8Array(await f.slice(o, o + step).arrayBuffer())); return { size: f.size, sha: h.hex() } })()`

// The only thing skipped is the system picker: a click on a file input hands the built File to that input and fires its `change`,
// so the production handler (backupRouter openDomPicker onchange -> routePickedBackup) runs unchanged. t0 of the recorder is set
// here, at that change, exactly where the recorder's own file-input hook sets it for a picker pick. One use only.
export const PAGE_ARM_PICK = `(() => {
  const P = window.__ip; if (P.armed) return { already: true };
  const proto = HTMLInputElement.prototype; const prev = proto.click; P.prevClick = prev; P.armed = true;
  proto.click = function () {
    if (this.type === 'file' && !P.state.changed) {
      const dt = new DataTransfer(); dt.items.add(P.file); this.files = dt.files;
      P.state.accept = this.accept; P.state.changed = true; P.state.changeW = Date.now();
      const R = window.__s3rec; if (R && R.t0 === null) { R.t0 = P.state.changeW; R.t0Why = 'fileChange'; }
      const input = this; setTimeout(() => input.dispatchEvent(new Event('change', { bubbles: true })), 0);
      proto.click = prev;
      return;
    }
    return prev.apply(this, arguments);
  };
  // The replace-data questions of the restore (alertConfirm: Yes button of an ask dialog) are answered yes, as the person would; each is logged.
  P.iv = setInterval(() => {
    const b = document.querySelector('[data-part="pattern-warn-actions"][data-count="2"] button[data-variant="confirm"]');
    // A click that landed before the dialog took input leaves the same button showing: it is clicked again after 1 s.
    if (b && (b !== P.lastConfirm || Date.now() - P.lastConfirmAt > 1000) && P.state.confirms.length < 8) {
      P.lastConfirm = b; P.lastConfirmAt = Date.now(); const dlg = b.closest('[role="dialog"], [role="alertdialog"]') || b.parentElement.parentElement;
      P.state.confirms.push({ w: Date.now(), text: String(dlg ? dlg.textContent : '').trim().replace(/\\s+/g, ' ').slice(0, 200) }); try { sessionStorage.setItem('__ip_state', JSON.stringify(P.state)); } catch (e) {} b.click();
    }
  }, 150);
  return { armed: true };
})()`

// Legacy settings layout (phone widths render Setting/Settings.svelte, not the settings shell): the Backup & Files menu entry and the
// "Load Backup Locally" button carry no data-part, so they are found by their en/ko label; the button runs the same restoreFromBinFile.
const LEGACY = `const LEGACY_MENU = ['Backup & Files', '백업 & 파일'];
  const LEGACY_RESTORE = ['Load Backup Locally', '로컬 백업 불러오기'];
  const label = (e) => (e.textContent || '').trim().replace(/\\s+/g, ' ');
  const findRestore = () => {
    for (const hint of document.querySelectorAll('[data-part="settings-row-hint"]')) {
      const t = hint.textContent || '';
      if (t.includes('.bin') && t.includes('.rtb')) { const b = hint.previousElementSibling; if (b && b.tagName === 'BUTTON') return b; }
    }
    return [...document.querySelectorAll('.rs-setting-cont-4 button')].find((b) => LEGACY_RESTORE.includes(label(b))) || null;
  };`;
// Finds the Settings > Data restore-file button language-independently (its row hint names .bin and .rtb) and reports what is visible.
export const PAGE_FIND_BUTTON = `(() => {
  ${LEGACY}
  if (findRestore()) return { found: true };
  return { found: false, parts: [...new Set([...document.querySelectorAll('[data-part]')].map((e) => e.getAttribute('data-part')))].slice(0, 80) };
})()`
// Opens Settings and the Data page through the app's own buttons (DOM click on their handlers, no coordinates). Clicks only what is missing.
export const PAGE_NAV = `(() => {
  const vis = (e) => !!(e && e.getClientRects().length);
  const log = [];
  ${LEGACY}
  const legacyMenu = [...document.querySelectorAll('button')].filter(vis).find((b) => LEGACY_MENU.includes(label(b)) && !b.closest('[data-part="home-drawer"]'));
  if (legacyMenu && !findRestore()) { legacyMenu.click(); log.push('legacy backup page'); return { log }; }
  if (!legacyMenu && !document.querySelector('[data-part="settings-shell"]')) {
    const open = [...document.querySelectorAll('[data-part="rail-settings"], [data-part="sidebar-settings"]')].find(vis);
    const drawerSettings = [...document.querySelectorAll('[data-part="home-drawer-settings"]')].find(vis);
    const menu = [...document.querySelectorAll('[data-part="home-menu-button"]')].find(vis);
    if (open) { open.click(); log.push('opened settings'); }
    else if (drawerSettings) { drawerSettings.click(); log.push('opened settings from home drawer'); }
    else if (menu) { menu.click(); log.push('opened home drawer'); }
    else log.push('no settings opener');
  }
  const entry = document.querySelector('[data-part="settings-index"] [data-page="data"]');
  if (entry) { entry.click(); log.push('data page'); }
  return { log };
})()`
export const PAGE_CLICK_RESTORE = `(() => {
  ${LEGACY}
  const b = findRestore();
  if (b) { window.__ip.state.clickW = Date.now(); b.click(); return true; }
  return false;
})()`
export const PAGE_STATE = `(() => { const P = window.__ip; return P ? JSON.stringify(P.state) : null })()`
