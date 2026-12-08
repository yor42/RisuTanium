// Gate 1 round 3: naive string append with one small string pinned per iteration (an ordinary Lua pattern).
// Rules: 'strict' = plan v3 growthRefusal; 'none' = heap bound only (plan v2 behaviour, no linear bound);
// 'round' = plan v3 rule, but blocks of 4 KiB or more are requested from dlmalloc rounded up to a power of two
// (advisory mitigation probe only). Usage: node pinned.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const MiB = 1024 * 1024
const HEAP = 32 * MiB, LINEAR = 128 * MiB
const align64k = (x) => Math.ceil(x / 65536) * 65536
const pow2 = (n) => (n < 4096 ? n : 2 ** Math.ceil(Math.log2(n)))

async function run(src, rule) {
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const st = { used: e.global.getMemoryUsed(), rh: 0, rl: 0, peak: 0 }
  const fp = M.addFunction((_ud, ptr, osize, nsize) => {
    if (nsize === 0) { if (ptr) { st.used -= osize; M._free(ptr) } return 0 }
    const delta = ptr ? nsize - osize : nsize
    const b = M.HEAPU8.buffer.byteLength
    if (delta > 0) {
      if (st.used + delta > HEAP) { st.rh++; return 0 }
      if (rule !== 'none' && align64k(Math.max(b + pow2(nsize) + MiB, b * 1.2)) > LINEAR) { st.rl++; return 0 }
    }
    const want = rule === 'round' ? pow2(nsize) : nsize
    // in 'round' mode a shrink keeps the block if it already fits (avoid moving), else realloc to the rounded size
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
  const r = s === 0 ? 'ok ' + lua.lua_tonumberx(L, -1, null) : 'status ' + s
  return `${r} | used=${(st.used / MiB).toFixed(1)} peak=${(st.peak / MiB).toFixed(1)}MiB refH=${st.rh} refL=${st.rl} | ${ms} ms`
}

const PIN = (n, piece) => `local s, t = '', {} for i = 1, ${n} do t[#t+1] = ('%d,'):format(i) s = s .. t[#t] .. string.rep('x', ${piece}) end return #s`
const LINES = (n) => `local out, names = '', {} for i = 1, ${n} do local name = 'item' .. i names[#names+1] = name out = out .. name .. ': value ' .. (i * 3) .. '\\n' end return #out`
const cases = [
  ['pin 400 B x300', PIN(300, 400), ['strict']],
  ['pin 400 B x500', PIN(500, 400), ['strict']],
  ['pin 400 B x700', PIN(700, 400), ['strict', 'none']],
  ['pin 400 B x1000', PIN(1000, 400), ['strict', 'none', 'round']],
  ['pin 400 B x6000', PIN(6000, 400), ['strict', 'round']],
  ['lines x2000 (about 45 KB)', LINES(2000), ['strict']],
  ['lines x5000 (about 120 KB)', LINES(5000), ['strict', 'none', 'round']],
  ['lines x10000 (about 250 KB)', LINES(10000), ['strict', 'none', 'round']],
]
for (const [name, src, rules] of cases) {
  for (const rule of rules) {
    let out
    try { out = await run(src, rule) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 100) }
    console.log(`${name.padEnd(28)} ${rule.padEnd(6)} | ${out}`)
  }
}
