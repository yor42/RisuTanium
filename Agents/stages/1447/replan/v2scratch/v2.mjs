// Plan v2 probe v2 (diagnostic): count refusals of wasmoon's own traced allocator under setMemoryMax(32 MiB)
// for the churn fixtures, by wrapping the allocator function wasmoon registers (diagnostic tap, not a design).
// Usage: node v2.mjs <worktree>
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const MiB = 1024 * 1024
const factory = new LuaFactory(glue)
const lua = await factory.getLuaModule()
const M = lua.module
async function run(src) {
  const stat = { refused: 0 }
  const orig = M.addFunction
  M.addFunction = (fn, sig) => orig.call(M, sig === 'iiiii' ? (ud, p, o, n) => { const r = fn(ud, p, o, n); if (r === 0 && n > 0) stat.refused++; return r } : fn, sig)
  let e
  try { e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true }) } finally { M.addFunction = orig }
  e.global.setMemoryMax(32 * MiB)
  let out
  try { out = String(e.doStringSync(src)) } catch (err) { out = 'threw:' + String(err && err.message).split('\n')[0] }
  e.global.close()
  return `${out} | refused ${stat.refused}`
}
for (const [name, src] of [
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return 'finished:' .. #keep`],
  ['churn 6 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 6*1024*1024) end return 'finished:' .. #keep`],
  ['concat 12 MiB by ..', `local s = '' local piece = string.rep('k', 65536) for i = 1, 192 do s = s .. piece end return 'len:' .. #s`],
  ['rep 12 MiB', `return #string.rep('x', 12*1024*1024)`],
  ['pcall rep 40 MiB', `local ok = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok)`],
]) console.log(name.padEnd(22), '|', await run(src))
