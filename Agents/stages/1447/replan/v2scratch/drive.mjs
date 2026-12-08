// Drives shell.mjs in worker_threads: control, four hang shapes, a memory case; terminate after 1.5 s.
import { Worker } from 'node:worker_threads'
const shapes = {
  Z_control: `return 2 + 2`,
  M_mem_uncaught: `return #string.rep('x', 40*1024*1024)`,
  A_plain_loop: `while true do end`,
  B_pcall_loop: `local ok = pcall(function() while true do end end) return tostring(ok)`,
  C_gc_finalizer: `do local t = setmetatable({}, {__gc = function() while true do end end}); t = nil end collectgarbage('collect') return 'collected'`,
  D_slow_find: `local s = string.rep('a', 120000) return tostring(string.find(s, '.-.-.-.-.-b'))`,
}
for (const [name, source] of Object.entries(shapes)) {
  const w = new Worker(new URL('./shell.mjs', import.meta.url), { workerData: { source } })
  const t0 = performance.now()
  const seen = []
  let err = null
  w.on('message', (m) => seen.push(`${m.type}@${(performance.now() - t0).toFixed(0)}${m.text !== undefined ? '=' + m.text.slice(0, 30) : ''}`))
  w.on('error', (e) => { err = String(e && e.message).slice(0, 80) })
  await new Promise((r) => setTimeout(r, 1500))
  const c0 = process.cpuUsage()
  await new Promise((r) => setTimeout(r, 400))
  const busy = process.cpuUsage(c0)
  const tk = performance.now()
  const code = await w.terminate()
  const killMs = performance.now() - tk
  const c1 = process.cpuUsage()
  await new Promise((r) => setTimeout(r, 400))
  const idle = process.cpuUsage(c1)
  console.log(name.padEnd(16), '|', seen.join(' '), '| err', err, '| cpu ms in 400 ms before', ((busy.user + busy.system) / 1000).toFixed(0), '| terminate ms', killMs.toFixed(1), 'exit', code, '| cpu ms in 400 ms after', ((idle.user + idle.system) / 1000).toFixed(0))
}
