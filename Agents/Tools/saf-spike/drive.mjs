// Host driver for the SAF spike (#2126): runs harness phases on a leased Note 9 through the adb guard and
// waits for each phase's DONE marker. Usage:
//   node drive.mjs --serial S --adbg <adbg.mjs> --run <abs dir> --ports 6270 [--plan <json file>] [--only p1,p2]
// Every adb call is one guard call (shell:false). Never prints the lease token (not needed here).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const a = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, arr) => (v.startsWith('--') ? [...acc, [v.slice(2), arr[i + 1]]] : acc), []));
for (const k of ['serial', 'adbg', 'run', 'ports']) if (!a[k]) { console.error('missing --' + k); process.exit(2); }
if (!path.isAbsolute(a.run)) { console.error('--run must be absolute'); process.exit(2); }
fs.mkdirSync(a.run, { recursive: true });
const LOG = path.join(a.run, 'adb-commands.log');
const PKG = 'dev.risu.safspike';
const RES = `/sdcard/Android/data/${PKG}/files/results.log`;

function adb(args, timeoutMs = 600000) {
  const r = spawnSync('node', [a.adbg, '--serial', a.serial, '--log', LOG, '--own-ports', a.ports, '--own-package', 'io.github.yor42.risutanium', '--', ...args],
    { shell: false, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function tailResults() { return adb(['shell', 'cat', RES]).out; }

const plan = a.plan ? JSON.parse(fs.readFileSync(a.plan, 'utf8')) : [
  { p: 'base', n: 1000, size: 1024 },
  { p: 'fill', dir: 'd1k', n: 1000, size: 1024 },
  { p: 'list', dir: 'd1k' },
  { p: 'read', dir: 'd1k', n: 1000 },
  { p: 'stat', dir: 'd1k', n: 1000 },
  { p: 'resolve', dir: 'd1k', name: 'f000500.dat' },
  { p: 'fill', dir: 'd10k', n: 10000, size: 0 },
  { p: 'list', dir: 'd10k' },
  { p: 'resolve', dir: 'd10k', name: 'f005000.dat' },
  { p: 'rename', dir: 'd1k', n: 500 },
  { p: 'sem' },
  { p: 'large', mb: 256, bufkb: 1024, sync: true },
  { p: 'large', mb: 32, bufkb: 64, sync: true },
  { p: 'probe' },
  { p: 'deletefiles', dir: 'd1k', n: 500 },
  { p: 'deletedir', dir: 'd10k' },
  { p: 'deletedir', dir: 'd1k' },
];
const only = a.only ? new Set(a.only.split(',')) : null;
let idn = 0;
for (const step of plan) {
  if (only && !only.has(step.p)) continue;
  const id = `${Date.now()}-${++idn}`;
  const args = ['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`, '--es', 'cmd', 'run', '--es', 'id', id];
  for (const [k, v] of Object.entries(step)) {
    if (typeof v === 'number') args.push('--ei', k, String(v));
    else if (typeof v === 'boolean') args.push('--ez', k, String(v));
    else args.push('--es', k, String(v));
  }
  const t0 = Date.now();
  const s = adb(args);
  console.log(`start ${step.p} exit=${s.code}`);
  if (s.code !== 0) { console.log('STOP: start failed ' + s.out.slice(0, 300)); process.exit(1); }
  let done = false;
  while (Date.now() - t0 < 25 * 60 * 1000) {
    await sleep(3000);
    const t = tailResults();
    if (t.includes(`DONE run ${step.p} id=${id}`)) { done = true; break; }
    if (/ERROR no tree/.test(t.split('\n').slice(-5).join('\n'))) { console.log('STOP: no tree'); process.exit(1); }
  }
  console.log(`${step.p} done=${done} wall_s=${((Date.now() - t0) / 1000).toFixed(1)}`);
  if (!done) { console.log('STOP: phase timed out'); process.exit(1); }
}
const full = tailResults();
fs.writeFileSync(path.join(a.run, `results-${Date.now()}.log`), full);
console.log('results saved');
