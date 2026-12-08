// Gate 1 reviewer probe (scratch, outside the repository).
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')

async function engineWithTap() {
  const f = new LuaFactory(glue)
  const mod = await f.getLuaModule()
  const st = { trips: 0, sigs: {}, iiiii: 0 }
  const real = mod.module.addFunction
  mod.module.addFunction = function (fn, sig) {
    st.sigs[sig] = (st.sigs[sig] || 0) + 1
    if (sig === 'iiiii') {
      st.iiiii++
      const wrapped = (ud, p, o, n) => { const r = fn(ud, p, o, n); if (r === 0 && n > 0) st.trips++; return r }
      return real.call(this, wrapped, sig)
    }
    return real.call(this, fn, sig)
  }
  const e = await f.createEngine({ openStandardLibs: true, traceAllocations: true, injectObjects: false, enableProxy: false })
  mod.module.addFunction = real
  e.global.setMemoryMax(32 * 1024 * 1024)
  return { e, st, mod }
}

async function run(label, code) {
  const { e, st } = await engineWithTap()
  let out
  try { out = e.doStringSync(code) } catch (err) { out = 'ERR:' + String(err && err.message || err).slice(0, 160) }
  console.log(label, '=>', JSON.stringify(String(out)).slice(0, 200), '| trips', st.trips, '| iiiii captures', st.iiiii, '| used', e.global.getMemoryUsed())
}

const MiB = 1024 * 1024
await run('globals', `local k={} for n in pairs(_G) do k[#k+1]=n end table.sort(k) return table.concat(k,' ')`)
await run('rep24', `local s = string.rep('x', ${24 * MiB}) return #s`)
await run('rep16', `local s = string.rep('x', ${16 * MiB}) return #s`)
await run('rep15', `local s = string.rep('x', ${15 * MiB}) return #s`)
await run('rep12', `local s = string.rep('x', ${12 * MiB}) return #s`)
await run('concat-garbage-8MiB-final', `local s = '' local c = string.rep('y', 65536) for i=1,128 do s = s .. c end return #s`)
await run('concat-garbage-12MiB-final', `local s = '' local c = string.rep('y', 65536) for i=1,192 do s = s .. c end return #s`)
await run('tableconcat-12MiB', `local t = {} for i=1,192 do t[i] = string.rep('y', 65536) end return #table.concat(t)`)
await run('binary-header', 'return 1')
{
  const { e } = await engineWithTap()
  try { e.global.loadString('\u001bLuaT\u0000\u0019\u0093\r\n\u001a\n'); console.log('binary chunk: loaded (BAD)') } catch (err) { console.log('binary chunk via loadString:', String(err.message).slice(0, 120)) }
}
await run('string-metatable-writable', `getmetatable('').__index = {x=function() return 'hijack' end} return ('a'):x()`)
await run('gc-in-pcall', `local ok = pcall(function() local t={} for i=1,1e8 do t[i]=i end end) return 'survived:' .. tostring(ok)`)
