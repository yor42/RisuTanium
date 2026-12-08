import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const f = new LuaFactory(glue)
const mod = await f.getLuaModule()
let trips = 0, captured = 0
const real = mod.module.addFunction
mod.module.addFunction = function (fn, sig) {
  if (sig === 'iiiii' && captured === 0) {
    captured++
    const wrapped = (ud, p, o, n) => { const r = fn(ud, p, o, n); if (r === 0 && n > 0) trips++; return r }
    return real.call(this, wrapped, sig)
  }
  return real.call(this, fn, sig)
}
const e = await f.createEngine({ traceAllocations: true, injectObjects: false, enableProxy: false })
mod.module.addFunction = real
console.log('captured', captured, 'used after openlibs', e.global.getMemoryUsed())
e.global.setMemoryMax(32 * 1024 * 1024)
const out = e.doStringSync(`
local r = {}
r[#r+1] = _VERSION
r[#r+1] = tostring(getmetatable('').__index == string)
local ok, err = pcall(string.rep, 'x', 40*1024*1024)
r[#r+1] = 'pcall-rep:' .. tostring(ok) .. ':' .. tostring(err)
do local t = setmetatable({}, {__gc=function() error('boom') end}); t = nil end
collectgarbage('collect')
r[#r+1] = 'gc-error-swallowed'
r[#r+1] = 'warn:' .. type(warn)
return table.concat(r, ' | ')
`)
console.log(out)
console.log('trips', trips)
