// Gate 1 r2 probe 2: how fast and how far wasm linear memory grows under a fragmenting script with the 32 MiB
// Lua cap; and the same with a growth guard (refuse growth when linear memory already exceeds a bound), installed
// through lua_setallocf with the count seeded from wasmoon's getMemoryUsed().
// Usage: node frag2.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const MiB = 1024 * 1024
const CAP = 32 * MiB

async function run(src, linearBound) {
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  let refusedByBound = 0
  if (linearBound) {
    let used = e.global.getMemoryUsed()
    const fp = M.addFunction((_ud, ptr, osize, nsize) => {
      if (nsize === 0) { if (ptr) { used -= osize; M._free(ptr) } return 0 }
      const delta = ptr ? nsize - osize : nsize
      if (nsize > osize) {
        if (used + delta > CAP) return 0
        if (M.HEAPU8.buffer.byteLength > linearBound) { refusedByBound++; return 0 }
      }
      const p = M._realloc(ptr, nsize)
      if (p) used += delta
      return p
    }, 'iiiii')
    lua.lua_setallocf(L, fp, 0)
  } else {
    e.global.setMemoryMax(CAP)
  }
  const enc = new TextEncoder().encode(src)
  const ptr = M._malloc(enc.length + 1)
  M.HEAPU8.set(enc, ptr)
  let st = lua.luaL_loadbufferx(L, ptr, enc.length, '=script', 't')
  M._free(ptr)
  const t0 = performance.now()
  if (st === 0) st = lua.lua_pcallk(L, 0, 1, 0, 0, null)
  const ms = performance.now() - t0
  const lenPtr = M._malloc(8)
  let msg = ''
  if (lua.lua_type(L, -1) === 4) {
    const p = M._lua_tolstring(L, -1, lenPtr)
    const len = M.HEAPU32[lenPtr >> 2]
    msg = new TextDecoder().decode(M.HEAPU8.subarray(p, p + Math.min(len, 80)))
  }
  return `status ${st} ${msg} | linearEnd=${(M.HEAPU8.buffer.byteLength / MiB).toFixed(0)}MiB | ${ms.toFixed(0)} ms | refusedByBound=${refusedByBound}`
}

const FAST = `local pins = {} for i = 1, 4000 do local big = string.rep('a', 2*1024*1024 + i*4096) pins[i] = string.rep('p', 64) .. i big = nil end return 'pins:' .. #pins`
const ACCUM = `local acc, out = '', {} for i = 1, 380 do acc = acc .. string.rep('k', 65536) out[#out+1] = 'row ' .. i end return 'len:' .. #acc`
const CHURN = `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return 'finished:' .. #keep`
for (const [name, src, bound] of [
  ['slow-step frag, cap only', FAST, 0],
  ['fast frag, bound 128 MiB', FAST, 128 * MiB],
  ['accumulator 24 MiB, cap only', ACCUM, 0],
  ['accumulator 24 MiB, bound 128 MiB', ACCUM, 128 * MiB],
  ['churn 8 MiB, bound 128 MiB', CHURN, 128 * MiB],
]) {
  let out
  try { out = await run(src, bound) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 120) }
  console.log(name.padEnd(36), '|', out)
}
