// Advisor probe a1: (1) own allocator through the typed lua_setallocf wrapper, (2) refusals recovered by Lua's
// emergency GC, (3) binary chunk through thread.loadString, (4) number result formatting JS vs Lua.
// Usage: node a1.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')

async function engineWithOwnAllocator(capBytes) {
  const f = new LuaFactory(glue)
  const lua = await f.getLuaModule()
  const e = await f.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: false })
  const stat = { used: 0, refused: 0, peak: 0, hard: 0, last: '' }
  const fp = lua.module.addFunction((_ud, ptr, oldSize, newSize) => {
    if (newSize === 0) {
      if (ptr) { stat.used -= oldSize; lua.module._free(ptr) }
      return 0
    }
    const delta = ptr ? newSize - oldSize : newSize
    if (newSize > (ptr ? oldSize : 0) && stat.used + delta > capBytes) { stat.refused++; const key = ptr + ':' + oldSize + ':' + newSize; if (stat.last === key) stat.hard++; stat.last = key; return 0 }
    stat.last = ''
    const r = lua.module._realloc(ptr, newSize)
    if (r) { stat.used += delta; if (stat.used > stat.peak) stat.peak = stat.used }
    return r
  }, 'iiiii')
  lua.lua_setallocf(e.global.address, fp, null)
  return { e, lua, stat }
}

const CAP = 32 * 1024 * 1024

// (1) pcall-swallowed memory error is seen by the sandbox-owned allocator
{
  const { e, stat } = await engineWithOwnAllocator(CAP)
  const out = e.doStringSync(`local ok, err = pcall(string.rep, 'x', 40*1024*1024) return tostring(ok) .. ':' .. tostring(err)`)
  console.log('1 own-allocator pcall-rep ->', out, '| refused', stat.refused, '| same-request-refused-twice', stat.hard, '| used', stat.used)
}

// (2) churn: 10 MiB live, one 10 MiB garbage string per round. Does the first refusal get recovered by emergency GC?
{
  const { e, stat } = await engineWithOwnAllocator(CAP)
  let out
  try {
    out = e.doStringSync(`
      local keep
      for i = 1, 40 do keep = string.rep(string.char(65 + i % 20), 10*1024*1024) end
      return 'finished:' .. #keep`)
  } catch (err) { out = 'threw:' + String(err && err.message).slice(0, 80) }
  console.log('2 churn 10MiB x40 ->', out, '| refused', stat.refused, '| same-request-refused-twice', stat.hard, '| peak MiB', (stat.peak / 1048576).toFixed(1))
}
{
  const { e, stat } = await engineWithOwnAllocator(CAP)
  let out
  try {
    out = e.doStringSync(`
      local parts = {}
      for i = 1, 3000 do parts[#parts+1] = string.rep('k', 4096) .. i end
      local s = ''
      for i = 1, 600 do s = s .. parts[i] end
      local t = {}
      for round = 1, 30 do
        t = {}
        for i = 1, 20000 do t[i] = tostring(i) .. s:sub(1, 200) end
      end
      return 'finished:' .. #s`)
  } catch (err) { out = 'threw:' + String(err && err.message).slice(0, 80) }
  console.log('2b mixed churn ->', out, '| refused', stat.refused, '| same-request-refused-twice', stat.hard, '| peak MiB', (stat.peak / 1048576).toFixed(1))
}

// (3) binary chunk through thread.loadString (mode null)
{
  const f = new LuaFactory(glue)
  const e = await f.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false })
  const lua = await f.getLuaModule()
  // dump a chunk to bytes inside Lua, hand the bytes out as a comma list
  const list = e.doStringSync(`local d = string.dump(function() return 'from-bytecode' end) local t = {} for i = 1, #d do t[i] = d:byte(i) end return table.concat(t, ',')`)
  const bytes = list.split(',').map(Number)
  const high = bytes.filter((b) => b >= 0x80).length
  console.log('3 dump bytes', bytes.length, 'bytes>=0x80', high, 'first', bytes.slice(0, 12).join(' '))
  // a: as a JS string, one char per byte (what a stored source string could hold)
  const asString = String.fromCharCode(...bytes)
  try {
    e.global.loadString(asString)
    const r = e.global.runSync()
    console.log('3a JS-string path: LOADED AND RAN ->', r[0])
  } catch (err) { console.log('3a JS-string path refused ->', String(err && err.message).slice(0, 100)) }
  e.global.setTop(0)
  // b: exact bytes through the same C entry with mode null and with mode 't'
  const ptr = lua.module._malloc(bytes.length)
  lua.module.HEAPU8.set(bytes, ptr)
  const rcNull = lua.luaL_loadbufferx(e.global.address, ptr, bytes.length, '=probe', null)
  console.log('3b exact bytes, mode null -> status', rcNull, rcNull === 0 ? '(binary chunk accepted)' : '')
  e.global.setTop(0)
  const rcText = lua.luaL_loadbufferx(e.global.address, ptr, bytes.length, '=probe', 't')
  const msg = rcText !== 0 ? String(e.global.getValue(-1)) : ''
  console.log('3c exact bytes, mode t -> status', rcText, msg)
  lua.module._free(ptr)
}

// (4) number result formatting: wasmoon JS value + String(n) against Lua's own conversion
{
  const f = new LuaFactory(glue)
  const e = await f.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false })
  for (const src of ['return 10/2', 'return 2+2', 'return 9007199254740993', 'return 0.1+0.2', 'return 1e21', 'return 3 // 1.0', 'return math.maxinteger']) {
    const js = String(e.doStringSync(src))
    const luaText = e.doStringSync(src.replace('return ', 'return tostring(') + ')')
    console.log('4', src.padEnd(28), '| JS String(n):', js.padEnd(22), '| Lua tostring:', luaText)
  }
}
