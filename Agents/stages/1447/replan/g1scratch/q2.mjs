// Gate 1 reviewer probe 2 (scratch): full global list, registry reach, string metatable fields, emergency-GC retry shape.
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const f = new LuaFactory(glue)
const mod = await f.getLuaModule()
const log = []
const real = mod.module.addFunction
mod.module.addFunction = function (fn, sig) {
  if (sig === 'iiiii') {
    const wrapped = (ud, p, o, n) => { const r = fn(ud, p, o, n); if (n > 0 && r === 0) log.push(`refuse p=${p ? 1 : 0} o=${o} n=${n}`); else if (log.length && log[log.length - 1].startsWith('refuse') && n > 0) log.push(`next-ok p=${p ? 1 : 0} o=${o} n=${n}`); return r }
    return real.call(this, wrapped, sig)
  }
  return real.call(this, fn, sig)
}
const e = await f.createEngine({ openStandardLibs: true, traceAllocations: true, injectObjects: false, enableProxy: false })
mod.module.addFunction = real
console.log(e.doStringSync(`local k={} for n in pairs(_G) do k[#k+1]=n end table.sort(k) return table.concat(k,' ')`))
console.log(e.doStringSync(`local k={} for n in pairs(getmetatable('')) do k[#k+1]=tostring(n) end return table.concat(k,' ')`))
console.log(e.doStringSync(`local k={} for n in pairs(package.loaded) do k[#k+1]=tostring(n) end table.sort(k) return table.concat(k,' ')`))
e.global.setMemoryMax(32 * 1024 * 1024)
log.length = 0
console.log(e.doStringSync(`local s = '' local c = string.rep('y', 65536) for i=1,192 do s = s .. c end return #s`))
console.log(log.slice(0, 6).join('\n'))
