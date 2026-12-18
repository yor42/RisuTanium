// Probe for #2260: idle cost of an always-open headless Chrome page against a scratch Node server.
// Synthetic data only; scratch ports; external hosts blocked by a dead proxy. Usage: node probe.mjs <port> <cdpPort> <outdir> <serverPid>
import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
const require = createRequire('C:/Projects/RisuAI/package.json');
const WebSocket = require('ws');

const [port, cdpPort, outdir, serverPid] = process.argv.slice(2);
const log = [];
const note = (m) => { const l = `${new Date().toISOString()} ${m}`; log.push(l); console.log(l); fs.writeFileSync(`${outdir}/probe-log.txt`, log.join('\n') + '\n'); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function procTable() {
  const ps = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,PrivatePageCount | ConvertTo-Json -Compress';
  return JSON.parse(execSync(`pwsh -NoProfile -Command "${ps}"`, { maxBuffer: 64 << 20 }).toString());
}
function treeOf(rootPid, t) {
  const ids = new Set([Number(rootPid)]); let grew = true;
  while (grew) { grew = false; for (const p of t) if (ids.has(p.ParentProcessId) && !ids.has(p.ProcessId)) { ids.add(p.ProcessId); grew = true; } }
  return t.filter(p => ids.has(p.ProcessId));
}
function sample(label, chromePid) {
  const t = procTable(); const mb = (x) => Math.round(x / 1048576);
  const sum = (a, k) => a.reduce((s, p) => s + Number(p[k] || 0), 0);
  const srv = t.filter(p => p.ProcessId === Number(serverPid));
  const br = chromePid ? treeOf(chromePid, t) : [];
  note(`${label}: server ws=${mb(sum(srv, 'WorkingSetSize'))}MB priv=${mb(sum(srv, 'PrivatePageCount'))}MB | chrome procs=${br.length} ws=${mb(sum(br, 'WorkingSetSize'))}MB priv=${mb(sum(br, 'PrivatePageCount'))}MB`);
}

sample('before-chrome');
const profile = `${outdir}/chrome-profile`;
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`,
  '--proxy-server=127.0.0.1:9', '--proxy-bypass-list=127.0.0.1', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update', 'about:blank'], { stdio: 'ignore' });
note(`chrome pid ${chrome.pid}`);
let targets;
for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(500); } }
const p = targets.find(x => x.type === 'page');
const ws = new WebSocket(p.webSocketDebuggerUrl, { perMessageDeflate: false });
await new Promise(r => ws.on('open', r));
let id = 0; const pend = new Map(); const hosts = new Set(); const errors = [];
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.on('message', m => { const d = JSON.parse(m);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); return; }
  if (d.method === 'Network.requestWillBeSent') { try { hosts.add(new URL(d.params.request.url).host); } catch {} }
  if (d.method === 'Runtime.exceptionThrown') errors.push(String(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text).slice(0, 160));
  if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
});
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${outdir}/${name}.png`, Buffer.from(r.result.data, 'base64')); };
const text = async () => String(await ev('document.body ? document.body.innerText.slice(0, 600) : ""')).replace(/\n+/g, ' | ');
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
await sleep(20000);
await shot('01-load'); note(`text after load: ${await text()}`);
sample('after-load', chrome.pid);
// Synthetic scratch password for a scratch server; deleted with it. Enter it into any password field shown (set, then login).
for (let i = 0; i < 4; i++) {
  const sel = `[...document.querySelectorAll('input')].filter(x=>x.offsetParent!==null && (x.type==='password'||x.type==='text'))[0]`;
  const has = await ev(`/password/i.test(document.body.innerText) && !!(${sel})`);
  if (!has) break;
  await ev(`(()=>{const e=${sel}; e.focus(); return true})()`);
  await send('Input.insertText', { text: 'probe-scratch-2260' });
  const val = await ev(`(${sel}).value.length`);
  const pos = await ev(`(()=>{const b=[...document.querySelectorAll('button')].filter(x=>x.offsetParent!==null&&x.innerText.trim()==='OK')[0]; if(!b) return null; const r=b.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()`);
  if (pos) { for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, x: pos[0], y: pos[1], button: 'left', clickCount: 1 }); }
  note(`password entered (${i}) valueLen=${val} okClicked=${!!pos}`);
  await sleep(10000);
  note(`text: ${await text()}`);
}
await sleep(20000);
await shot('02-after-login'); note(`text after login: ${await text()}`);
sample('after-login+20s', chrome.pid);
// Visibility and timer health of an unattended headless page: a 1 s interval records its worst lateness.
note(`visibility: ${await ev('document.visibilityState + " hidden=" + document.hidden + " focus=" + document.hasFocus()')}`);
await ev(`(()=>{globalThis.__probeDrift={max:0,ticks:0,last:performance.now()}; setInterval(()=>{const n=performance.now(); const d=n-globalThis.__probeDrift.last-1000; if(d>globalThis.__probeDrift.max) globalThis.__probeDrift.max=d; globalThis.__probeDrift.ticks++; globalThis.__probeDrift.last=n},1000); return true})()`);
for (const s of [60, 120, 180, 240]) { await sleep(60000); sample(`idle ${s}s`, chrome.pid); }
note(`timer drift: ${await ev('JSON.stringify({max: Math.round(globalThis.__probeDrift.max), ticks: globalThis.__probeDrift.ticks})')}`);
note(`visibility end: ${await ev('document.visibilityState')}`);
await shot('03-idle');
note(`request hosts: ${[...hosts].join(', ')}`);
note(`page exceptions (${errors.length}): ${errors.slice(0, 5).join(' || ')}`);
try { await send('Browser.close'); } catch {}
await sleep(3000);
try { chrome.kill(); } catch {}
sample('after-close');
process.exit(0);
