// #1447 plan v3 probe: own allocator installed with lua_setallocf right after createEngine, count seeded from
// getMemoryUsed(), heap bound 32 MiB plus a linear-memory bound of 128 MiB read on each growth call.
// Rules compared: 'none' (wasmoon traced allocator + setMemoryMax only, plan v2), 'gate' (refuse growth when
// linear memory already exceeds the bound, gate1r2 N1 literal), 'strict' (refuse growth when one emscripten growth
// step taken from the current size could pass the bound).
// Usage: node alloc.mjs <worktree> [filter]
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const filter = process.argv[3] || ''
const MiB = 1024 * 1024
const HEAP = 32 * MiB
const LINEAR = 128 * MiB
const SLACK = 1 * MiB
const align64k = (x) => Math.ceil(x / 65536) * 65536

const RUNNER = `local type, tostring, huge = type, tostring, math.huge
return function(f, args) local r = f(args); local t = type(r)
if t == 'string' then return 's', r end
if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end return 's', tostring(r) end
return 'b', t end`

async function run(src, rule, opts = {}) {
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const st = { seed: 0, used: 0, refusedHeap: 0, refusedLinear: 0, peak: M.HEAPU8.buffer.byteLength }
  if (rule === 'none') {
    e.global.setMemoryMax(HEAP)
  } else {
    st.seed = opts.noSeed ? 0 : e.global.getMemoryUsed()
    st.used = st.seed
    const fp = M.addFunction((_ud, ptr, osize, nsize) => {
      if (nsize === 0) { if (ptr) { st.used -= osize; M._free(ptr) } return 0 }
      const delta = ptr ? nsize - osize : nsize
      if (delta > 0) {
        if (st.used + delta > HEAP) { st.refusedHeap++; return 0 }
        const b = M.HEAPU8.buffer.byteLength
        if (rule === 'gate' && b > LINEAR) { st.refusedLinear++; return 0 }
        if (rule === 'strict' && align64k(Math.max(b + nsize + SLACK, b * 1.2)) > LINEAR) { st.refusedLinear++; return 0 }
      }
      const p = M._realloc(ptr, nsize)
      if (p) st.used += delta
      const b2 = M.HEAPU8.buffer.byteLength
      if (b2 > st.peak) st.peak = b2
      return p
    }, 'iiiii')
    lua.lua_setallocf(L, fp, null)
  }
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
    const len = M.HEAPU32[lenPtr >> 2]
    return new TextDecoder().decode(M.HEAPU8.subarray(p, p + Math.min(len, max)))
  }
  if (opts.countCheck) {
    // diagnostic: Lua's own byte count against the allocator count, no prelude, nothing stripped
    if (load(`local t = {} for i = 1, 2000 do t[i] = ('row' .. i):rep(3) end return collectgarbage('count')`, '=count')) return 'count load failed'
    const s = lua.lua_pcallk(L, 0, 1, 0, 0, null)
    const usedNow = st.used
    const luaBytes = lua.lua_tonumberx(L, -1, null) * 1024
    return `status ${s} luaCount=${luaBytes} allocCount=${usedNow} equal=${luaBytes === usedNow} seed=${st.seed}`
  }
  if (load(RUNNER, '=runner') || lua.lua_pcallk(L, 0, 1, 0, 0, null)) return 'runner failed'
  const t0 = performance.now()
  let s = load(src, '=script')
  if (s) return 'load ' + s + ' ' + readStr(-1, 200)
  lua.lua_createtable(L, 0, 0)
  s = lua.lua_pcallk(L, 2, 2, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  let out
  if (s === 0) out = `ok ${readStr(-2, 4)} ${readStr(-1, 60)}`
  else out = `status ${s} ${lua.lua_type(L, -1) === 4 ? readStr(-1, 60) : '(non-string)'}`
  return `${out} | seed=${st.seed} usedEnd=${(st.used / MiB).toFixed(1)}MiB peak=${(st.peak / MiB).toFixed(1)}MiB end=${(M.HEAPU8.buffer.byteLength / MiB).toFixed(1)}MiB refHeap=${st.refusedHeap} refLinear=${st.refusedLinear} | ${ms} ms`
}

const FRAG = (base, step, n) => `local pins = {} for i = 1, ${n} do local big = string.rep('a', ${base} + i*${step}) pins[i] = string.rep('p', 64) .. i big = nil end return 'pins:' .. #pins`
const FRAG_BODY = `local pins = {} for i = 1, 400 do local big = string.rep('a', 2*1024*1024 + i*8192) pins[i] = string.rep('p', 64) .. i big = nil end`
const cases = [
  ['control', `return 2+2`, ['strict']],
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return 'finished:' .. #keep`, ['strict']],
  ['12 MiB by .. (192 x 64 KiB)', `local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return 'len:' .. #s`, ['strict']],
  ['rep 15 MiB', `return 'len:' .. #string.rep('x', 15*1024*1024)`, ['strict']],
  ['rep 16 MiB', `return 'len:' .. #string.rep('x', 16*1024*1024)`, ['strict']],
  ['uncaught 40 MiB', `return #string.rep('x', 40*1024*1024)`, ['strict']],
  ['pcall 40 MiB then return', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(e)`, ['strict']],
  ['uncaught table growth', `local t = {} for i = 1, 1e8 do t[i] = i end return 'n'`, ['strict']],
  ['accumulator pinned rows', `local pins = {} local s = '' for i = 1, 3000 do s = s .. string.rep('z', 4096) pins[#pins+1] = tostring(i) .. 'pinpinpinpinpinpinpinpinpinpinpinpinpinpin' end return 'len:' .. #s`, ['gate', 'strict']],
  ['frag 1 MiB +4 KiB x400', FRAG('1024*1024', 4096, 400), ['none', 'gate', 'strict']],
  ['frag 2 MiB +8 KiB x400', FRAG('2*1024*1024', 8192, 400), ['none', 'gate', 'strict']],
  ['frag 2 MiB +4 KiB x4000', FRAG('2*1024*1024', 4096, 4000), ['gate', 'strict']],
  ['frag 8 MiB +64 KiB x1000', FRAG('8*1024*1024', 65536, 1000), ['gate', 'strict']],
  ['frag caught, return constant', `local ok = pcall(function() ${FRAG_BODY} end) return 'kept'`, ['strict']],
  ['frag caught, return new text', `local ok, e = pcall(function() ${FRAG_BODY} end) return 'after:' .. tostring(ok)`, ['strict']],
  ['frag caught, return number', `local ok = pcall(function() ${FRAG_BODY} end) return 7`, ['strict']],
  ['frag caught, re-raise level 0', `local ok, e = pcall(function() ${FRAG_BODY} end) error(e, 0)`, ['strict']],
  ['frag caught, re-raise level 1', `local ok, e = pcall(function() ${FRAG_BODY} end) error(e)`, ['strict']],
  ['error 8 MiB text', `error(string.rep('e', 8*1024*1024))`, ['strict']],
]
for (const [name, src, rules] of cases) {
  for (const rule of rules) {
    if (filter && !name.includes(filter)) continue
    let out
    try { out = await run(src, rule) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 120) }
    console.log(`${name.padEnd(32)} ${rule.padEnd(6)} | ${out}`)
  }
}
if (!filter || filter === 'count') {
  console.log('count check seeded   | ' + await run('', 'strict', { countCheck: true }))
  console.log('count check unseeded | ' + await run('', 'strict', { countCheck: true, noSeed: true }))
}
