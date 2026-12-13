// Device CDP client for the forwarded WebView port 6311 (page only; never navigates). #1715 rows.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const require = createRequire('C:\\Projects\\RisuAI\\package.json')
const WebSocket = require('ws')
export const RUN = path.dirname(fileURLToPath(import.meta.url))
export const CFG = JSON.parse(fs.readFileSync(path.join(RUN, 'cfg.json'), 'utf8'))
export const sleep = (ms) => new Promise(r => setTimeout(r, ms))
export async function connect({ port = CFG.ports[0] } = {}) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const pages = list.filter(x => x.type === 'page')
  if (pages.length !== 1) throw new Error('pages=' + pages.length)
  const ws = new WebSocket(pages[0].webSocketDebuggerUrl, { perMessageDeflate: false })
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j) })
  let id = 0; const pend = new Map(); const listeners = []
  ws.on('message', d => { const m = JSON.parse(d); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } else if (m.method) listeners.forEach(l => l(m)) })
  const send = (method, params = {}, ms = 300000) => new Promise((res, rej) => { const i = ++id; const to = setTimeout(() => { pend.delete(i); rej(new Error('timeout ' + method)) }, ms); pend.set(i, m => { clearTimeout(to); m.error ? rej(new Error(method + ': ' + JSON.stringify(m.error))) : res(m.result) }); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500)); return r.result.value }
  const on = (l) => listeners.push(l)
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); const file = path.join(RUN, name + '.png'); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); return file }
  const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i + 1 })) })
  const tap = async (x, y) => { await touch('touchStart', [[x, y]]); await sleep(60); await touch('touchEnd', []) }
  await send('Page.enable'); await send('Runtime.enable')
  return { ws, send, ev, shot, touch, tap, on }
}
// One settled meminfo snapshot (app + owned renderer) through the repo script, which sends every adb call through the guard.
export function meminfo(label) {
  const r = spawnSync('pwsh', ['-NoProfile', '-File', 'C:\\Projects\\RisuAI\\Agents\\Tools\\device\\meminfo-snapshot.ps1', '-Serial', CFG.serial, '-Label', label, '-GuardLog', RUN + '\\adb-commands.log'], { encoding: 'utf8', shell: false })
  const line = (r.stdout || '').trim().split('\n').filter(l => l.startsWith('{')).pop()
  if (!line) return { label, error: 'exit ' + r.status + ' ' + (r.stderr || '').slice(0, 200) + ' ' + (r.stdout || '').slice(0, 200) }
  return JSON.parse(line)
}
export function renew() {
  const tok = fs.readFileSync(CFG.tokfile, 'utf8').trim()
  const r = spawnSync('node', ['C:\\Projects\\RisuAI\\.claude\\scripts\\workflow-control.mjs', 'lease-renew', '--request', CFG.request, '--token', tok], { encoding: 'utf8', shell: false })
  if (r.status !== 0) throw new Error('LEASE-REFUSED')
}



if (!process.env.NOWD) setTimeout(() => { console.log('WATCHDOG'); process.exit(9) }, 45000).unref?.()
