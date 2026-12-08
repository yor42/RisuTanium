// Gate 1 round 3: does one dlmalloc request ever grow wasm memory past align64k(max(b + n + 1 MiB, 1.2 b))?
// Random malloc/realloc/free sequences directly on fresh glue instances; every growth event is checked.
// Usage: node sweep.mjs <worktree> [trials] [ops]
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const trials = Number(process.argv[3] || 40)
const ops = Number(process.argv[4] || 400)
const MiB = 1024 * 1024
const align64k = (x) => Math.ceil(x / 65536) * 65536
let seed = 12345
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const size = () => Math.max(1, Math.floor(Math.exp(Math.log(16) + rnd() * (Math.log(40 * MiB) - Math.log(16)))))
let events = 0, violations = 0, maxPad = -Infinity, maxEnd = 0, allowedEvents = 0, allowedOver128 = 0
const worst = []
for (let t = 0; t < trials; t++) {
  const lua = await new LuaFactory(glue).getLuaModule()
  const M = lua.module
  const live = [] // [ptr, size]
  let liveBytes = 0
  for (let i = 0; i < ops; i++) {
    const r = rnd()
    if ((r < 0.35 && live.length) || liveBytes > 90 * MiB) {
      const k = Math.floor(rnd() * live.length)
      const [p, n] = live.splice(k, 1)[0]
      M._free(p); liveBytes -= n
      continue
    }
    const grow = r < 0.55 && live.length
    const n = size()
    const b0 = M.HEAPU8.buffer.byteLength
    let p
    let k = -1
    if (grow) {
      k = Math.floor(rnd() * live.length)
      const [op, on] = live[k]
      const nn = on + n
      p = M._realloc(op, nn)
      if (!p) continue
      live[k] = [p, nn]; liveBytes += n
      var req = nn
    } else {
      p = M._malloc(n)
      if (!p) continue
      live.push([p, n]); liveBytes += n
      var req = n
    }
    const b1 = M.HEAPU8.buffer.byteLength
    if (b1 > maxEnd) maxEnd = b1
    if (b1 > b0) {
      events++
      const bound = align64k(Math.max(b0 + req + MiB, b0 * 1.2))
      const pad = b1 - b0 - req
      // pad is meaningful only when the step was driven by the request rather than the 1.2x overgrowth
      if (b1 > align64k(b0 * 1.2) && pad > maxPad) maxPad = pad
      if (b1 > bound) { violations++; if (worst.length < 5) worst.push({ b0, req, b1, bound }) }
      if (bound <= 128 * MiB) { allowedEvents++; if (b1 > 128 * MiB) allowedOver128++ }
    }
  }
}
console.log(`trials=${trials} ops=${ops} growthEvents=${events} violations=${violations} maxRequestDrivenPad=${maxPad} bytes maxEnd=${(maxEnd / MiB).toFixed(1)}MiB eventsTheRuleWouldAllow=${allowedEvents} ofThoseEndingOver128MiB=${allowedOver128}`)
for (const w of worst) console.log(JSON.stringify(w))
