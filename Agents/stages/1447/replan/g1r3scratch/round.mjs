// Gate 1 round 3 advisory probe: plan v3 allocator with size-class rounding of the dlmalloc request for blocks of
// 4 KiB or more. Heap count stays in Lua's sizes (unrounded); the linear rule uses the rounded size.
// Modes: strict (plan v3 as written), pow2 (next power of two), q4 (2^k * {1, 1.25, 1.5, 1.75}).
// Usage: node round.mjs <worktree> [filter]
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const filter = process.argv[3] || ''
const MiB = 1024 * 1024
const HEAP = 32 * MiB, LINEAR = 128 * MiB
const align64k = (x) => Math.ceil(x / 65536) * 65536
const classes = {
  strict: (n) => n,
  pow2: (n) => (n < 4096 ? n : 2 ** Math.ceil(Math.log2(n))),
  q4: (n) => {
    if (n < 4096) return n
    const p = 2 ** Math.floor(Math.log2(n))
    for (const f of [1, 1.25, 1.5, 1.75, 2]) if (p * f >= n) return p * f
  },
}
async function run(src, mode) {
  const cls = classes[mode]
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const st = { used: e.global.getMemoryUsed(), rh: 0, rl: 0, peak: 0 }
  const fp = M.addFunction((_ud, ptr, osize, nsize) => {
    if (nsize === 0) { if (ptr) { st.used -= osize; M._free(ptr) } return 0 }
    const delta = ptr ? nsize - osize : nsize
    const want = cls(nsize)
    if (delta > 0) {
      if (st.used + delta > HEAP) { st.rh++; return 0 }
      const b = M.HEAPU8.buffer.byteLength
      if (align64k(Math.max(b + want + MiB, b * 1.2)) > LINEAR) { st.rl++; return 0 }
    }
    const p = M._realloc(ptr, want)
    if (p) st.used += delta
    const b2 = M.HEAPU8.buffer.byteLength
    if (b2 > st.peak) st.peak = b2
    return p
  }, 'iiiii')
  lua.lua_setallocf(L, fp, null)
  const enc = new TextEncoder().encode(src)
  const ptr = M._malloc(enc.length + 1)
  M.HEAPU8.set(enc, ptr)
  let s = lua.luaL_loadbufferx(L, ptr, enc.length, '=script', 't')
  if (s) return 'load ' + s
  const t0 = performance.now()
  s = lua.lua_pcallk(L, 0, 1, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  const r = s === 0 ? 'ok' : 'status ' + s
  return `${r.padEnd(8)} used=${(st.used / MiB).toFixed(1)} peak=${(st.peak / MiB).toFixed(1)}MiB refH=${st.rh} refL=${st.rl} | ${ms} ms`
}
const FRAG = (base, step, n) => `local pins = {} for i = 1, ${n} do local big = string.rep('a', ${base} + i*${step}) pins[i] = string.rep('p', 64) .. i big = nil end return #pins`
const LINES = (n) => `local out, names = '', {} for i = 1, ${n} do local name = 'item' .. i names[#names+1] = name out = out .. name .. ': value ' .. (i * 3) .. '\\n' end return #out`
const cases = [
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return #keep`],
  ['12 MiB by ..', `local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return #s`],
  ['accumulator pinned rows', `local pins = {} local s = '' for i = 1, 3000 do s = s .. string.rep('z', 4096) pins[#pins+1] = tostring(i) .. 'pinpinpinpinpinpinpinpinpinpinpinpinpinpin' end return #s`],
  ['rep 15 MiB', `return #string.rep('x', 15*1024*1024)`],
  ['rep 16 MiB', `return #string.rep('x', 16*1024*1024)`],
  ['table 1e6 ints', `local t = {} for i = 1, 1e6 do t[i] = i end return #t`],
  ['lines x3000', LINES(3000)],
  ['lines x4000', LINES(4000)],
  ['lines x5000', LINES(5000)],
  ['lines x20000', LINES(20000)],
  ['pin 400 B x6000', `local s, t = '', {} for i = 1, 6000 do t[#t+1] = ('%d,'):format(i) s = s .. t[#t] .. string.rep('x', 400) end return #s`],
  ['frag 1M+4K x400', FRAG('1024*1024', 4096, 400)],
  ['frag 2M+8K x400', FRAG('2*1024*1024', 8192, 400)],
  ['frag 2M+4K x4000', FRAG('2*1024*1024', 4096, 4000)],
  ['frag 8M+64K x1000', FRAG('8*1024*1024', 65536, 1000)],
  ['frag pow2 hostile 1M*1.01^i', `local pins = {} for i = 1, 300 do local big = string.rep('a', math.floor(1048576 * 1.01^i)) pins[i] = string.rep('p', 64) .. i big = nil end return #pins`],
]
for (const [name, src] of cases) {
  if (filter && !name.includes(filter)) continue
  for (const mode of ['strict', 'pow2', 'q4']) {
    let out
    try { out = await run(src, mode) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 100) }
    console.log(`${name.padEnd(28)} ${mode.padEnd(6)} | ${out}`)
  }
}
