// Advisor 2 probe: plan v3 allocator (strict) against size-class rounding variants on a wider corpus of
// ordinary naive Lua shapes. Heap count stays in Lua's sizes; the linear rule uses the rounded size.
// Usage: node corpus.mjs <worktree> <modes comma list> [name filter]
import { createRequire } from 'node:module'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const modes = (process.argv[3] || 'strict,pow2').split(',')
const filter = process.argv[4] || ''
const MiB = 1024 * 1024
const HEAP = 32 * MiB
const align64k = (x) => Math.ceil(x / 65536) * 65536
const pow2From = (t) => (n) => (n < t ? n : 2 ** Math.ceil(Math.log2(n)))
const classes = {
  strict: { cls: (n) => n, linear: 128 * MiB },
  none: { cls: (n) => n, linear: 4096 * MiB },
  pow2: { cls: pow2From(4096), linear: 128 * MiB },
  pow2s: { cls: pow2From(256), linear: 128 * MiB },
  pow2k: { cls: pow2From(1024), linear: 128 * MiB },
  pow2x: { cls: pow2From(65536), linear: 128 * MiB },
  strict256: { cls: (n) => n, linear: 256 * MiB },
  pow2L40: { cls: pow2From(4096), linear: 40 * MiB },
  pow2none: { cls: pow2From(4096), linear: 4096 * MiB },
}
const origErr = console.error
console.error = () => {}
console.warn = () => {}
async function run(src, mode) {
  const { cls, linear } = classes[mode]
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  const L = e.global.address
  const st = { used: e.global.getMemoryUsed(), rh: 0, rl: 0, peak: 0, maxUsed: 0, calls: 0 }
  const fp = M.addFunction((_ud, ptr, osize, nsize) => {
    st.calls++
    if (nsize === 0) { if (ptr) { st.used -= osize; M._free(ptr) } return 0 }
    const delta = ptr ? nsize - osize : nsize
    const want = cls(nsize)
    if (delta > 0) {
      if (st.used + delta > HEAP) { st.rh++; return 0 }
      const b = M.HEAPU8.buffer.byteLength
      if (align64k(Math.max(b + want + MiB, b * 1.2)) > linear) { st.rl++; return 0 }
    }
    const p = M._realloc(ptr, want)
    if (p) { st.used += delta; if (st.used > st.maxUsed) st.maxUsed = st.used }
    const b2 = M.HEAPU8.buffer.byteLength
    if (b2 > st.peak) st.peak = b2
    return p
  }, 'iiiii')
  lua.lua_setallocf(L, fp, null)
  const enc = new TextEncoder().encode(src)
  const ptr = M._malloc(enc.length + 1)
  M.HEAPU8.set(enc, ptr)
  let s = lua.luaL_loadbufferx(L, ptr, enc.length, '=script', 't')
  if (s) return 'load ' + s
  const t0 = performance.now()
  s = lua.lua_pcallk(L, 0, 1, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  const r = s === 0 ? 'ok' : 'status ' + s
  const res = s === 0 ? M.UTF8ToString(lua.lua_tolstring ? lua.lua_tolstring(L, -1, null) : 0) : ''
  return `${res} :: ${r.padEnd(8)} maxUsed=${(st.maxUsed / MiB).toFixed(1).padStart(5)} peak=${(st.peak / MiB).toFixed(1).padStart(6)}MiB refH=${String(st.rh).padStart(4)} refL=${st.rl} | ${ms.padStart(6)} ms`
}
const LINES = (n) => `local out, names = '', {} for i = 1, ${n} do local name = 'item' .. i names[#names+1] = name out = out .. name .. ': value ' .. (i * 3) .. '\\n' end return #out`
const ROWS = (sz, n) => `local rows, out = {}, '' for i = 1, ${n} do local r = string.rep('r', ${sz}) .. i rows[#rows+1] = r out = out .. r .. '\\n' end return #out`
import { readFileSync } from 'node:fs'
const cases = [
  ['staircase 4 KiB..4 MiB, 10 MiB per stage', readFileSync(new URL('./gc-defaultpause.lua', import.meta.url), 'utf8')],
  ['staircase pause100', readFileSync(new URL('./gc-setpause100.lua', import.meta.url), 'utf8')],
  ['staircase generational', readFileSync(new URL('./gc-generational.lua', import.meta.url), 'utf8')],
  ['lines x5000 (105 KB)', LINES(5000)],
  ['lines x7000', LINES(7000)],
  ['lines x10000 (215 KB)', LINES(10000)],
  ['lines x20000 (450 KB)', LINES(20000)],
  ['rows 100 B x6000', ROWS(100, 6000)],
  ['rows 600 B x2000', ROWS(600, 2000)],
  ['rows 2 KiB x1000', ROWS(2048, 1000)],
  ['rows 5 KB x600', ROWS(5000, 600)],
  ['rows 20 KB x300', ROWS(20000, 300)],
  ['two growing texts x4000', `local a, b = '', '' for i = 1, 4000 do a = a .. 'alpha' .. i .. '\\n' b = b .. 'beta beta ' .. i .. '\\n' end return #a + #b`],
  ['format with key table x6000', `local out, seen = '', {} for i = 1, 6000 do local k = string.format('key%05d', i) seen[k] = i out = out .. string.format('%s=%d;', k, i) end return #out`],
  ['csv parse and rebuild x3000', `local parts = {} for i = 1, 3000 do parts[i] = 'id' .. i .. ',name ' .. i .. ',' .. (i * 7) .. ',note-' .. i end local src = table.concat(parts, '\\n') local recs = {} for line in src:gmatch('[^\\n]+') do local f = {} for v in line:gmatch('[^,]+') do f[#f+1] = v end recs[#recs+1] = f end local out = '' for i = 1, #recs do local f = recs[i] out = out .. f[1] .. '|' .. f[3] .. '|' .. f[4] .. '\\n' end return #out`],
  ['json-like serializer x3000', `local function ser(v) if type(v) == 'table' then local s = '{' for k, x in pairs(v) do s = s .. '"' .. tostring(k) .. '":' .. ser(x) .. ',' end return s .. '}' elseif type(v) == 'string' then return '"' .. v .. '"' else return tostring(v) end end local data = {} for i = 1, 3000 do data[i] = { id = i, name = 'n' .. i, tags = { 'a' .. i, 'b' .. i } } end local out = '[' for i = 1, #data do out = out .. ser(data[i]) .. ',' end return #out`],
  ['gsub loop on 63 KB with history', `local s = string.rep('lorem ipsum dolor ', 3500) local seen = {} for i = 1, 400 do s = s:gsub('o', '0', 20) seen[i] = s:sub(i, i + 20) .. i s = s .. 'o' end return #s`],
  ['char by char 60k with marks', `local out, marks = '', {} for i = 1, 60000 do out = out .. string.char(65 + i % 26) marks[#marks+1] = tostring(i) end return #out`],
  ['word count unique words x20000', `local parts = {} for i = 1, 20000 do parts[i] = 'w' .. (i * 7919 % 100003) end local text = table.concat(parts, ' ') local freq, order = {}, {} for w in text:gmatch('%S+') do if not freq[w] then freq[w] = 0 order[#order+1] = w end freq[w] = freq[w] + 1 end local out = '' for i = 1, 4000 do out = out .. order[i] .. '=' .. freq[order[i]] .. '\\n' end return #out`],
  ['100k small objects then report', `local objs = {} for i = 1, 100000 do objs[i] = { id = i, name = 'n' .. i } end local out = '' for i = 1, 100000, 25 do out = out .. objs[i].name .. ',' end return #out`],
  ['sliding window plus text x8000', `local win, out = {}, '' for i = 1, 8000 do win[i % 50] = 'line ' .. i .. ' of the window' out = out .. win[i % 50] .. '\\n' end return #out`],
  ['table.concat control x20000', `local p = {} for i = 1, 20000 do p[#p+1] = 'item' .. i .. ': value ' .. (i * 3) end return #table.concat(p, '\\n')`],
  ['live 25 MiB in 5 strings + 3 MiB churn', `local t = {} for i = 1, 5 do t[i] = string.rep(string.char(64 + i), 5 * 1024 * 1024 + i) end local keep for i = 1, 30 do keep = string.rep('k', 3 * 1024 * 1024 + i) end return #t`],
  ['live 3 x 9 MiB', `local t = {} for i = 1, 3 do t[i] = string.rep(string.char(64 + i), 9 * 1024 * 1024 + i) end return #t`],
  ['churn 8 MiB x60', `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end return #keep`],
  ['12 MiB by .. (64 KiB pieces)', `local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return #s`],
  ['12 MiB by .. hoisted piece', `local piece = string.rep('k', 65536) local s = '' for i = 1, 192 do s = s .. piece end return #s`],
  ['accumulator pinned rows x2000', `local pins = {} local s = '' for i = 1, 2000 do s = s .. string.rep('z', 4096) pins[#pins+1] = tostring(i) .. 'pinpinpinpinpinpinpinpinpinpinpinpinpinpin' end return #s`],
  ['table 1e6 ints', `local t = {} for i = 1, 1e6 do t[i] = i end return #t`],
  ['1 MiB text by 1 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 1024) end return #s`],
  ['4 MiB text by 4 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 4096) end return #s`],
]
for (const [name, src] of cases) {
  if (filter && !name.includes(filter)) continue
  for (const mode of modes) {
    let out
    try { out = await run(src, mode) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 100) }
    console.log(`${name.padEnd(40)} ${mode.padEnd(9)} | ${out}`)
  }
}
