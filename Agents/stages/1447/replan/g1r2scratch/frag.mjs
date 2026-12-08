// Gate 1 r2 probe: does wasm linear memory stay near the 32 MiB Lua cap under fragmentation-adversarial
// allocation patterns? Plan v2 order: strip-free here (prelude not needed for this question), runner, args, then
// setMemoryMax, then user chunk via raw luaL_loadbufferx mode 't' and lua_pcallk.
// Usage: node frag.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const MiB = 1024 * 1024
const CAP = 32 * MiB

const RUNNER = `local type, tostring, huge = type, tostring, math.huge
return function(f, args) local r = f(args); local t = type(r)
if t == 'string' then return 's', r end
if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end return 's', tostring(r) end
return 'b', t end`

async function run(src) {
  // fresh factory per case, so each case has its own wasm instance and linear memory (as a fresh Worker would)
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const load = (L, text, name) => {
    const enc = new TextEncoder().encode(text)
    const ptr = M._malloc(enc.length + 1)
    M.HEAPU8.set(enc, ptr)
    const st = lua.luaL_loadbufferx(L, ptr, enc.length, name, 't')
    M._free(ptr)
    return st
  }
  const readStr = (L, idx, max, lenPtr) => {
    const p = M._lua_tolstring(L, idx, lenPtr)
    const len = M.HEAPU32[lenPtr >> 2]
    return { len, text: new TextDecoder().decode(M.HEAPU8.subarray(p, p + Math.min(len, max))) }
  }
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const lenPtr = M._malloc(8)
  const mem0 = M.HEAPU8.buffer.byteLength
  if (load(L, RUNNER, '=runner') || lua.lua_pcallk(L, 0, 1, 0, 0, null)) return 'runner failed'
  e.global.setMemoryMax(CAP)
  const t0 = performance.now()
  let st = load(L, src, '=script')
  if (st) return 'load ' + st + ' ' + readStr(L, -1, 200, lenPtr).text
  lua.lua_createtable(L, 0, 0)
  st = lua.lua_pcallk(L, 2, 2, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  let out
  if (st === 0) out = `ok ${readStr(L, -2, 4, lenPtr).text} ${readStr(L, -1, 120, lenPtr).text}`
  else out = `status ${st} ${lua.lua_type(L, -1) === 4 ? readStr(L, -1, 80, lenPtr).text : '(non-string)'}`
  const mem1 = M.HEAPU8.buffer.byteLength
  return `${out} | luaUsed=${(e.global.getMemoryUsed() / MiB).toFixed(1)}MiB linear0=${(mem0 / MiB).toFixed(0)}MiB linearEnd=${(mem1 / MiB).toFixed(0)}MiB | ${ms} ms`
}

const cases = [
  ['control', `return 2+2`],
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return 'finished:' .. #keep`],
  // growing holes pinned apart by small live strings: each freed hole is a bit too small for the next request
  ['frag grow 1 MiB step 4 KiB x400', `local pins = {} for i = 1, 400 do local big = string.rep('a', 1024*1024 + i*4096) pins[i] = string.rep('p', 64) .. i big = nil end return 'pins:' .. #pins`],
  ['frag grow 2 MiB step 8 KiB x400', `local pins = {} for i = 1, 400 do local big = string.rep('a', 2*1024*1024 + i*8192) pins[i] = string.rep('p', 64) .. i big = nil end return 'pins:' .. #pins`],
  ['frag table of growing strings', `local pins = {} local s = '' for i = 1, 3000 do s = s .. string.rep('z', 4096) pins[#pins+1] = tostring(i) .. 'pinpinpinpinpinpinpinpinpinpinpinpinpinpin' end return 'len:' .. #s`],
  ['caught OOM then keep allocating', `local n = 0 for i = 1, 20 do local ok = pcall(string.rep, 'x', 40*1024*1024) if not ok then n = n + 1 end local s = string.rep('y', 4*1024*1024) end return 'caught:' .. n`],
  ['error re-raised level 0', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) error(e, 0)`],
  ['error re-raised level 1', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) error(e)`],
  ['error long 15 MiB', `error(string.rep('e', 15*1024*1024))`],
  ['error long 8 MiB', `error(string.rep('e', 8*1024*1024))`],
]
for (const [name, src] of cases) {
  let out
  try { out = await run(src) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 120) }
  console.log(name.padEnd(36), '|', out)
}
