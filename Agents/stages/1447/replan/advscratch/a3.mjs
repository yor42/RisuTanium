// Advisor probe a3: does node:worker_threads terminate() stop the four hang shapes in real wasmoon?
// A candidate for a browser-free regression test that runs in CI. Usage: node a3.mjs <worktree>
import { Worker } from 'node:worker_threads'
const root = process.argv[2]
const workerSource = `
const { parentPort, workerData } = require('node:worker_threads')
const { createRequire } = require('node:module')
const req = createRequire(workerData.root + '/package.json')
const { LuaFactory } = req('wasmoon')
;(async () => {
  const f = new LuaFactory(req.resolve('wasmoon/dist/glue.wasm'))
  const e = await f.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false })
  parentPort.postMessage({ type: 'ready' })
  const r = e.doStringSync(workerData.lua)
  parentPort.postMessage({ type: 'done', value: String(r) })
})()
`
const shapes = {
  Z_control: `return 2 + 2`,
  A_plain_loop: `while true do end`,
  B_pcall_loop: `local ok, err = pcall(function() while true do end end) return tostring(ok)`,
  C_gc_finalizer: `do local t = setmetatable({}, {__gc = function() while true do end end}); t = nil end collectgarbage("collect") return "collected"`,
  D_slow_find: `local s = string.rep("a", 120000) return tostring(string.find(s, ".-.-.-.-.-b"))`,
}
for (const [name, lua] of Object.entries(shapes)) {
  const w = new Worker(workerSource, { eval: true, workerData: { root, lua } })
  const t0 = performance.now()
  let ready = null, done = null
  w.on('message', (m) => { if (m.type === 'ready') ready = performance.now() - t0; if (m.type === 'done') done = m.value })
  await new Promise((r) => setTimeout(r, 1500))
  const cpu0 = process.cpuUsage()
  await new Promise((r) => setTimeout(r, 500))
  const busy = process.cpuUsage(cpu0)
  const tk = performance.now()
  const code = await w.terminate()
  const killMs = performance.now() - tk
  const cpu1 = process.cpuUsage()
  await new Promise((r) => setTimeout(r, 500))
  const idle = process.cpuUsage(cpu1)
  console.log(name.padEnd(16), '| ready ms', ready === null ? 'none' : ready.toFixed(0), '| returned', done, '| cpu during 500 ms window (ms)', ((busy.user + busy.system) / 1000).toFixed(0), '| terminate() resolved in ms', killMs.toFixed(1), 'exit', code, '| cpu in 500 ms after (ms)', ((idle.user + idle.system) / 1000).toFixed(0))
}
