// Gate 1 round 3 reviewer probe (independent of the designer's alloc.mjs).
// Implements plan v3 section 3 literally: growthRefusal(used, delta, nsize, linearNow, bounds) as a pure
// function; allocator installed with lua_setallocf right after createEngine, seeded from getMemoryUsed().
// Usage: node r3.mjs <worktree> [filter]
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const filter = process.argv[3] || ''
const MiB = 1024 * 1024
const BOUNDS = { heapBytes: 32 * MiB, linearBytes: 128 * MiB }
const align64k = (x) => Math.ceil(x / 65536) * 65536

export function growthRefusal(used, delta, nsize, linearNow, b) {
  if (used + delta > b.heapBytes) return 'heap'
  if (align64k(Math.max(linearNow + nsize + MiB, linearNow * 1.2)) > b.linearBytes) return 'linear'
  return null
}

const RUNNER = `local type, tostring, huge = type, tostring, math.huge
return function(f, args) local r = f(args); local t = type(r)
if t == 'string' then return 's', r end
if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end return 's', tostring(r) end
return 'b', t end`

async function run(src, bounds = BOUNDS) {
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const st = { used: e.global.getMemoryUsed(), refusedHeap: 0, refusedLinear: 0, peak: M.HEAPU8.buffer.byteLength, overshoot: 0 }
  const fp = M.addFunction((_ud, ptr, osize, nsize) => {
    if (nsize === 0) { if (ptr) { st.used -= osize; M._free(ptr) } return 0 }
    const delta = ptr ? nsize - osize : nsize
    const before = M.HEAPU8.buffer.byteLength
    if (delta > 0) {
      const r = growthRefusal(st.used, delta, nsize, before, bounds)
      if (r === 'heap') { st.refusedHeap++; return 0 }
      if (r === 'linear') { st.refusedLinear++; return 0 }
    }
    const p = M._realloc(ptr, nsize)
    if (p) st.used += delta
    const after = M.HEAPU8.buffer.byteLength
    if (after > st.peak) st.peak = after
    if (after > bounds.linearBytes) st.overshoot++
    return p
  }, 'iiiii')
  lua.lua_setallocf(L, fp, null)
  if (lua.lua_getallocf(L, null) !== fp) return 'getallocf mismatch'
  const lenPtr = M._malloc(8)
  const load = (text, name) => {
    const enc = new TextEncoder().encode(text)
    const ptr = M._malloc(enc.length + 1)
    M.HEAPU8.set(enc, ptr)
    const s = lua.luaL_loadbufferx(L, ptr, enc.length, name, 't')
    M._free(ptr)
    return s
  }
  const readStr = (idx, max) => {
    const p = M._lua_tolstring(L, idx, lenPtr)
    if (!p) return '(null)'
    const len = M.HEAPU32[lenPtr >> 2]
    return new TextDecoder().decode(M.HEAPU8.subarray(p, p + Math.min(len, max)))
  }
  if (load(RUNNER, '=runner') || lua.lua_pcallk(L, 0, 1, 0, 0, null)) return 'runner failed'
  const t0 = performance.now()
  let s = load(src, '=script')
  if (s) return 'load ' + s + ' ' + readStr(-1, 200)
  lua.lua_createtable(L, 0, 0)
  s = lua.lua_pcallk(L, 2, 2, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  const out = s === 0 ? `ok ${readStr(-2, 4)} ${readStr(-1, 40)}` : `status ${s} ${lua.lua_type(L, -1) === 4 ? readStr(-1, 50) : '(non-string)'}`
  return `${out} | used=${(st.used / MiB).toFixed(1)} peak=${(st.peak / MiB).toFixed(1)} over128=${st.overshoot} refH=${st.refusedHeap} refL=${st.refusedLinear} | ${ms} ms`
}

const FRAG = (base, step, n) => `local pins = {} for i = 1, ${n} do local big = string.rep('a', ${base} + i*${step}) pins[i] = string.rep('p', 64) .. i big = nil end return 'pins:' .. #pins`
const FB = `local pins = {} for i = 1, 400 do local big = string.rep('a', 2*1024*1024 + i*8192) pins[i] = string.rep('p', 64) .. i big = nil end`
const cases = [
  ['control', `return 2+2`],
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return 'finished:' .. #keep`],
  ['12 MiB by ..', `local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return 'len:' .. #s`],
  ['frag 1M+4K x400', FRAG('1024*1024', 4096, 400)],
  ['frag 2M+8K x400', FRAG('2*1024*1024', 8192, 400)],
  ['frag 2M+4K x4000', FRAG('2*1024*1024', 4096, 4000)],
  ['frag 8M+64K x1000', FRAG('8*1024*1024', 65536, 1000)],
  ['frag 16M+64K x200', FRAG('16*1024*1024', 65536, 200)],
  ['frag 30M+1 x50', FRAG('30*1024*1024', 1, 50)],
  ['frag 64K+64 x20000', FRAG('65536', 64, 20000)],
  ['frag caught kept', `local ok = pcall(function() ${FB} end) return 'kept'`],
  ['frag caught return 7', `local ok = pcall(function() ${FB} end) return 7`],
  // ordinary shapes (none should see a linear refusal)
  ['x doubling to 16 MiB', `local s = 'ab' for i = 1, 23 do s = s .. s end return 'len:' .. #s`],
  ['x table 1e6 ints', `local t = {} for i = 1, 1e6 do t[i] = i end return 'n:' .. #t`],
  ['x concat 200k pieces', `local t = {} for i = 1, 200000 do t[i] = tostring(i) .. ',' end return 'len:' .. #table.concat(t)`],
  ['x gsub 4 MiB', `local s = string.rep('abc ', 1024*1024) local r, n = s:gsub('b', 'xy') return 'n:' .. n .. ':' .. #r`],
  ['x 100k small tables', `local t = {} for i = 1, 100000 do t[i] = {i, tostring(i), name = 'row' .. i} end return 'n:' .. #t`],
  ['x phase small then big', `local t = {} for i = 1, 200000 do t[i] = 'item-' .. i .. string.rep('q', 40) end t = nil local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return 'len:' .. #s`],
  ['x naive append 20k', `local s = '' for i = 1, 20000 do s = s .. '0123456789abcdef0123456789abcdef' end return 'len:' .. #s`],
  ['x append with pinned rows', `local s, t = '', {} for i = 1, 6000 do t[#t+1] = ('%d,'):format(i) s = s .. t[#t] .. string.rep('x', 400) end return 'len:' .. #s`],
  ['x rep sizes up and down', `local keep = {} for r = 1, 3 do for i = 1, 24 do local big = string.rep('z', i * 512 * 1024) keep[#keep+1] = big:sub(1, 32) end end return 'n:' .. #keep`],
]
for (const [name, src] of cases) {
  if (filter && !name.includes(filter)) continue
  let out
  try { out = await run(src) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 120) }
  console.log(`${name.padEnd(26)} | ${out}`)
}
