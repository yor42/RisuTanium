// node device-procstat.mjs --pid <renderer pid> --out <file outside the checkout> [--ms 100] [--seconds 20]
// D3, the kill-latency loop. Every --ms it reads /proc/<pid>/task/*/stat through the guarded adb prefix (LUA_HARNESS_ADB, see
// rss.mjs) and appends one JSON line per sample: the host clock, the device clock offset taken once at the start, and the
// utime and stime of every task. The Worker thread is the task whose utime advances at about one core while a hang shape
// runs; the time from the page's `t1` until that utime stops advancing or the task leaves is the kill latency.
// Diagnostic only: there is no pass rule, and UI copy never promises a faster stop. Without an identifiable task the row
// falls back to the spike's window method and drops the latency claim.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { adbShell } from './rss.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..', '..')
const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d }
const pid = Number(arg('--pid'))
const outFile = path.resolve(arg('--out', ''))
const ms = Number(arg('--ms', '100'))
const seconds = Number(arg('--seconds', '20'))
if (!Number.isInteger(pid) || !arg('--out') || !path.relative(repo, outFile).startsWith('..') || !(ms >= 50) || !(seconds > 0)) {
  console.error('usage: node device-procstat.mjs --pid <n> --out <file outside the checkout> [--ms 100] [--seconds 20]')
  process.exit(2)
}

const deviceNow = () => Number(adbShell('date', '+%s%N').trim()) / 1e6
const offsetMs = Date.now() - deviceNow()
fs.mkdirSync(path.dirname(outFile), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ kind: 'start', pid, hostMs: Date.now(), clockOffsetMs: offsetMs }) + '\n')
const end = Date.now() + seconds * 1000
while (Date.now() < end) {
  const sampledAt = Date.now()
  let tasks = []
  try {
    const raw = adbShell('sh', '-c', `'for f in /proc/${pid}/task/*/stat; do cat $f; echo; done'`)
    tasks = raw.split('\n').filter(Boolean).map((line) => {
      const close = line.lastIndexOf(')')
      const fields = line.slice(close + 2).split(' ')
      return { tid: Number(line.slice(0, line.indexOf(' '))), name: line.slice(line.indexOf('(') + 1, close), utime: Number(fields[11]), stime: Number(fields[12]) }
    })
  } catch (e) {
    tasks = [{ error: String(e.message || e).slice(0, 120) }]
  }
  fs.appendFileSync(outFile, JSON.stringify({ kind: 'sample', hostMs: sampledAt, tasks }) + '\n')
  const wait = ms - (Date.now() - sampledAt)
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
}
