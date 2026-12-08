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
const TOK = (n) => `local input = string.rep('the quick brown fox jumps over the lazy dog ', ${n}) local words, out = {}, '' for w in input:gmatch('%a+') do words[#words+1] = w out = out .. w:upper() .. ' ' end return #out`
const cases = [
  ['tokenize 20 KB input', TOK(450)],
  ['tokenize 40 KB input', TOK(900)],
  ['tokenize 60 KB input', TOK(1350)],
]
for (const [name, src] of cases) {
  if (filter && !name.includes(filter)) continue
  for (const mode of ['strict', 'pow2', 'q4']) {
    let out
    try { out = await run(src, mode) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 100) }
    console.log(`${name.padEnd(28)} ${mode.padEnd(6)} | ${out}`)
  }
}
