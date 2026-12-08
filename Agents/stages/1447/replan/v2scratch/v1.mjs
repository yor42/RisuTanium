// Plan v2 probe v1: wasmoon's own traced allocator + setMemoryMax(32 MiB) (no own allocator, no tap),
// raw luaL_loadbufferx mode 't', raw lua_pcallk status, bounded raw _lua_tolstring read, Lua-side
// number-to-text, and which status each memory shape raises.
// Usage: node v1.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const MiB = 1024 * 1024
const CAP = 32 * MiB

const factory = new LuaFactory(glue)
const lua = await factory.getLuaModule()
const M = lua.module

// runner: captured before user code; converts the first result in Lua and tags it
const RUNNER = `
local type, tostring, mtype, huge = type, tostring, math.type, math.huge
return function(f, args)
  local r = f(args)
  local t = type(r)
  if t == 'string' then return 's', r end
  if t == 'number' then
    if r ~= r or r == huge or r == -huge then return 'b', 'number' end
    return 's', tostring(r)
  end
  return 'b', t
end`

function readStr(L, idx, max, lenPtr) {
  const p = M._lua_tolstring(L, idx, lenPtr)
  const len = M.HEAPU32[lenPtr >> 2]
  const n = Math.min(len, max)
  return { len, text: new TextDecoder('utf-8').decode(M.HEAPU8.subarray(p, p + n)) }
}

function load(L, text, name) {
  const enc = new TextEncoder().encode(text)
  const ptr = M._malloc(enc.length + 1)
  M.HEAPU8.set(enc, ptr)
  const st = lua.luaL_loadbufferx(L, ptr, enc.length, name, 't')
  M._free(ptr)
  return st
}

async function run(src, cap = CAP) {
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const used0 = e.global.getMemoryUsed()
  e.global.setMemoryMax(cap)
  const lenPtr = M._malloc(8)
  let st = load(L, RUNNER, '=runner')
  if (st) return 'runner-load ' + st
  st = lua.lua_pcallk(L, 0, 1, 0, 0, null) // runner fn on stack
  if (st) return 'runner-run ' + st
  st = load(L, src, '=script')
  if (st) { const r = readStr(L, -1, 4096, lenPtr); M._free(lenPtr); return `load-status ${st} ${r.text.slice(0, 80)}` }
  lua.lua_createtable(L, 0, 0) // args
  st = lua.lua_pcallk(L, 2, 2, 0, 0, null)
  let out
  if (st === 0) {
    const tag = readStr(L, -2, 4, lenPtr).text
    const r = readStr(L, -1, 64 * 1024 + 4, lenPtr)
    out = `ok tag=${tag} len=${r.len} text=${r.text.slice(0, 40)}`
  } else {
    const ty = lua.lua_type(L, -1)
    const r = ty === 4 ? readStr(L, -1, 4096, lenPtr) : { text: '(non-string ' + ty + ')' }
    out = `status ${st} msg=${r.text.slice(0, 60)}`
  }
  out += ` | used0=${used0} usedEnd=${e.global.getMemoryUsed()}`
  M._free(lenPtr)
  e.global.close()
  return out
}

const cases = [
  ['rep 40 MiB uncaught', `return #string.rep('x', 40*1024*1024)`],
  ['rep 40 MiB pcall survived', `local ok, err = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(err)`],
  ['table growth uncaught', `local t = {} for i = 1, 1e9 do t[i] = i end return 'never'`],
  ['table growth pcall then continue', `local ok, err = pcall(function() local t = {} for i = 1, 1e9 do t[i] = i end end) return 'after:' .. tostring(ok) .. ':' .. tostring(err)`],
  ['concat growth uncaught', `local s = 'x' while true do s = s .. s end`],
  ['rep 12 MiB', `return #string.rep('x', 12*1024*1024) .. ''`],
  ['rep 15 MiB', `return #string.rep('x', 15*1024*1024) .. ''`],
  ['rep 16 MiB', `return #string.rep('x', 16*1024*1024) .. ''`],
  ['rep 24 MiB', `return #string.rep('x', 24*1024*1024) .. ''`],
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return 'finished:' .. #keep`],
  ['churn 10 MiB x40', `local keep for i = 1, 40 do keep = string.rep(string.char(65 + i % 20), 10*1024*1024) end return 'finished:' .. #keep`],
  ['concat 12 MiB by ..', `local s = '' local piece = string.rep('k', 65536) for i = 1, 192 do s = s .. piece end return 'len:' .. #s`],
  ['result 70000', `return string.rep('a', 70000)`],
  ['result 20 MiB', `return string.rep('a', 12*1024*1024)`],
  ['num 10/2', `return 10/2`],
  ['num 0.1+0.2', `return 0.1+0.2`],
  ['num maxinteger', `return math.maxinteger`],
  ['num 2^53+1', `return 9007199254740993`],
  ['num nan', `return 0/0`],
  ['num inf', `return math.huge`],
  ['table', `return {}`],
  ['nil', `return nil`],
  ['error long', `error(string.rep('e', 15*1024*1024))`],
  ['error table', `error({})`],
  ['fake mem error', `error('not enough memory', 0)`],
  ['binary header text', '\x1bLua' + 'T\x00'],
]
for (const [name, src] of cases) {
  let out
  try { out = await run(src) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 100) }
  console.log(name.padEnd(34), '|', out)
}

// exact dumped bytes under mode 't'
{
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const list = e.doStringSync(`local d = string.dump(function() return 'bc' end) local t = {} for i = 1, #d do t[i] = d:byte(i) end return table.concat(t, ',')`)
  const bytes = Uint8Array.from(list.split(',').map(Number))
  const ptr = M._malloc(bytes.length)
  M.HEAPU8.set(bytes, ptr)
  const st = lua.luaL_loadbufferx(L, ptr, bytes.length, '=script', 't')
  const lenPtr = M._malloc(8)
  console.log('dumped bytes mode t'.padEnd(34), '| status', st, readStr(L, -1, 200, lenPtr).text)
  M._free(ptr); M._free(lenPtr)
}
