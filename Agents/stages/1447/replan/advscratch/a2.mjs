// Advisor probe a2: at what live size does "any refused allocation" start to fire in a script that finishes normally?
// Usage: node a2.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const CAP = 32 * 1024 * 1024

async function run(label, prelude, body) {
  const f = new LuaFactory(glue)
  const lua = await f.getLuaModule()
  const e = await f.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: false })
  const stat = { used: 0, refused: 0, peak: 0 }
  const fp = lua.module.addFunction((_ud, ptr, oldSize, newSize) => {
    if (newSize === 0) { if (ptr) { stat.used -= oldSize; lua.module._free(ptr) } return 0 }
    const delta = ptr ? newSize - oldSize : newSize
    if (newSize > (ptr ? oldSize : 0) && stat.used + delta > CAP) { stat.refused++; return 0 }
    const r = lua.module._realloc(ptr, newSize)
    if (r) { stat.used += delta; if (stat.used > stat.peak) stat.peak = stat.used }
    return r
  }, 'iiiii')
  lua.lua_setallocf(e.global.address, fp, null)
  let out
  try { out = e.doStringSync(prelude + body) } catch (err) { out = 'threw:' + String(err && err.message).slice(0, 60) }
  console.log(label.padEnd(44), '->', String(out).padEnd(20), '| refused', String(stat.refused).padStart(4), '| peak MiB', (stat.peak / 1048576).toFixed(1))
}

for (const mib of [1, 2, 4, 6, 8, 10, 12]) {
  const body = `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), ${mib}*1024*1024) end return 'finished'`
  await run(`one ${mib} MiB string replaced 60x, default gc`, '', body)
}
for (const mib of [4, 8, 10, 12]) {
  const body = `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), ${mib}*1024*1024) end return 'finished'`
  await run(`one ${mib} MiB string replaced 60x, pause 100`, `collectgarbage('setpause', 100) `, body)
}
// small-object workloads: tables of short strings, about N MiB live, rebuilt 20 times
for (const n of [20000, 60000, 120000]) {
  const body = `local t for round = 1, 20 do t = {} for i = 1, ${n} do t[i] = ('row %d of the table'):format(i) end end return 'finished'`
  await run(`table of ${n} short strings rebuilt 20x`, '', body)
}
// line splitting of a 48 KiB argument, the expected v1 shape
{
  const body = `local s = string.rep('some words on a line\\n', 2300) local n = 0 for round = 1, 200 do local out = {} for line in s:gmatch('[^\\n]+') do out[#out+1] = line:upper() end n = n + #table.concat(out, '\\n') end return 'finished'`
  await run('48 KiB text split/upper/join 200x', '', body)
}
