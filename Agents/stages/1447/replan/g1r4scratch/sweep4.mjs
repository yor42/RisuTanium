// Random malloc/realloc/free sweep of the plan-v4 allocator function on fresh wasmoon module instances
// (no Lua state: the function is called directly, the way Lua would call it). Checks each memory growth
// against align64k(max(b + class + 1 MiB, 1.2 b)) and against the 128 MiB ceiling.
// Usage: node sweep4.mjs <worktree> <instances> <ops> <seed>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const N = Number(process.argv[3] || 40), OPS = Number(process.argv[4] || 400)
let seed = Number(process.argv[5] || 12345)
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
const MiB = 1048576
console.error = () => {}
console.warn = () => {}
const blockClass = (n) => (n < 4096 ? n : 2 ** (32 - Math.clz32(n - 1)))
const align64k = (x) => Math.ceil(x / 65536) * 65536
const B = { heapBytes: (Number(process.env.HEAP) || 32) * MiB, linearBytes: 128 * MiB }
let growths = 0, overRule = 0, over128 = 0, refH = 0, refL = 0, maxEnd = 0, maxPad = 0, shrinkFail = 0, granted = 0
for (let k = 0; k < N; k++) {
  const lua = await new LuaFactory(glue).getLuaModule()
  const M = lua.module
  let used = 0
  const fn = (ptr, osize, nsize) => {
    if (nsize === 0) { if (ptr) { used -= osize; M._free(ptr) } return 0 }
    const delta = ptr ? nsize - osize : nsize
    if (delta > 0) {
      if (used + delta > B.heapBytes) { refH++; return 0 }
      const b = M.HEAPU8.buffer.byteLength
      if (align64k(Math.max(b + blockClass(nsize) + MiB, b * 1.2)) > B.linearBytes) { refL++; return 0 }
    }
    const before = M.HEAPU8.buffer.byteLength
    const p = M._realloc(ptr, blockClass(nsize))
    const after = M.HEAPU8.buffer.byteLength
    if (after > before) {
      growths++
      const cls = blockClass(nsize)
      if (after > align64k(Math.max(before + cls + MiB, before * 1.2))) overRule++
      // padding beyond the request when growth was request-driven (not the 1.2x step)
      if (after > align64k(before * 1.2)) maxPad = Math.max(maxPad, after - (before + cls))
    }
    if (after > B.linearBytes) over128++
    if (after > maxEnd) maxEnd = after
    if (p) { used += delta; if (delta > 0) granted++ } else if (delta <= 0) shrinkFail++
    return p
  }
  const live = []
  const sizeOf = () => { const r = rnd(); if (r < 0.4) return 1 + Math.floor(rnd() * 4000); if (r < 0.8) return 4096 + Math.floor(rnd() * 2 * MiB); return 2 * MiB + Math.floor(rnd() * 14 * MiB) }
  for (let i = 0; i < OPS; i++) {
    const r = rnd()
    if (r < 0.5 || live.length === 0) {
      const n = sizeOf(); const p = fn(0, 4, n); if (p) live.push([p, n])
    } else if (r < 0.75) {
      const j = Math.floor(rnd() * live.length); const [p, o] = live[j]
      const n = rnd() < 0.5 ? Math.max(1, Math.floor(o * rnd())) : o + Math.floor(rnd() * 3 * MiB)
      const q = fn(p, o, n); if (q) live[j] = [q, n]
    } else {
      const j = Math.floor(rnd() * live.length); const [p, o] = live[j]; fn(p, o, 0); live.splice(j, 1)
    }
  }
}
console.log(`instances=${N} ops=${OPS} growths=${growths} overRule=${overRule} over128=${over128} maxEnd=${(maxEnd / MiB).toFixed(2)}MiB maxRequestPadding=${maxPad} refH=${refH} refL=${refL} granted=${granted} shrinkFail=${shrinkFail}`)
