// #1447 plan v4 probe: v3 allocator plus power-of-two size classes for requests of 4 KiB or more.
// Order per growing request: heap check on Lua's delta, class of nsize, linear rule with the class size, _realloc(ptr, class).
// Mutant modes: m64 no rounding, m65 count in class sizes, m66 linear rule with nsize, m54 no linear check,
// m55 gate-literal linear rule, m57 linear size read once at install.
// Usage: node v4.mjs <worktree> <section> [filter] [modes]
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const require = createRequire(process.argv[2] + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const section = process.argv[3] || 'corpus'
const filter = process.argv[4] || ''
const MiB = 1024 * 1024
const align64k = (x) => Math.ceil(x / 65536) * 65536
console.error = () => {}
console.warn = () => {}

export const classSize = (n) => (n < 4096 ? n : 2 ** (32 - Math.clz32(n - 1)))
// pure rule, as v3 growthRefusal; `size` is the size handed to dlmalloc
export const growthRefusal = (used, delta, size, linearNow, b) => {
  if (used + delta > b.heapBytes) return 'heap'
  if (align64k(Math.max(linearNow + size + MiB, linearNow * 1.2)) > b.linearBytes) return 'linear'
  return null
}

function makeAlloc(M, st, bounds, mode) {
  const linearAtInstall = M.HEAPU8.buffer.byteLength
  return (_ud, ptr, osize, nsize) => {
    if (nsize === 0) { if (ptr) { st.used -= mode === 'm65' ? classSize(osize) : osize; M._free(ptr) } return 0 }
    const cls = mode === 'm64' ? nsize : classSize(nsize)
    const delta = mode === 'm65' ? cls - (ptr ? classSize(osize) : 0) : (ptr ? nsize - osize : nsize)
    if (delta > 0) {
      if (st.used + delta > bounds.heapBytes) { st.refusedHeap++; return 0 }
      const b = mode === 'm57' ? linearAtInstall : M.HEAPU8.buffer.byteLength
      if (mode === 'm55') { if (b > bounds.linearBytes) { st.refusedLinear++; return 0 } }
      else if (mode !== 'm54') {
        const size = mode === 'm66' ? nsize : cls
        if (growthRefusal(0, 0, size, b, bounds) === 'linear') { st.refusedLinear++; return 0 }
      }
    }
    const bBefore = M.HEAPU8.buffer.byteLength
    const p = M._realloc(ptr, cls)
    { const bA = M.HEAPU8.buffer.byteLength; if (bA > bBefore) { st.ev = (st.ev || 0) + 1; const lim = align64k(Math.max(bBefore + cls + MiB, bBefore * 1.2)); if (bA > lim) st.viol = (st.viol || 0) + 1; if (bA > align64k(bBefore * 1.2)) st.pad = Math.max(st.pad || 0, bA - bBefore - cls) } }
    if (p) { st.used += delta; if (st.used > st.maxUsed) st.maxUsed = st.used }
    const b2 = M.HEAPU8.buffer.byteLength
    if (b2 > st.peak) st.peak = b2
    return p
  }
}

const RUNNER = `local type, tostring, huge = type, tostring, math.huge
return function(f, args) local r = f(args); local t = type(r)
if t == 'string' then return 's', r end
if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end return 's', tostring(r) end
return 'b', t end`

async function run(src, mode, o = {}) {
  const bounds = { heapBytes: o.heap || 32 * MiB, linearBytes: o.linear || 128 * MiB }
  const factory = new LuaFactory(glue)
  const lua = await factory.getLuaModule()
  const M = lua.module
  const pre = { max: 0, big: 0 }
  const origRealloc = M._realloc
  M._realloc = (p, n) => { if (n > pre.max) pre.max = n; if (n >= 4096) pre.big++; return origRealloc(p, n) }
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  M._realloc = origRealloc
  const L = e.global.address
  const seed = e.global.getMemoryUsed()
  const st = { used: seed, maxUsed: seed, refusedHeap: 0, refusedLinear: 0, peak: M.HEAPU8.buffer.byteLength }
  const fp = M.addFunction(makeAlloc(M, st, bounds, mode), 'iiiii')
  lua.lua_setallocf(L, fp, null)
  if (lua.lua_getallocf(L, null) !== fp) return 'getallocf mismatch'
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
    if (!p) return '(null)'
    const len = M.HEAPU32[lenPtr >> 2]
    return new TextDecoder().decode(M.HEAPU8.subarray(p, p + Math.min(len, max)))
  }
  if (o.countCheck) {
    if (load(src, '=count')) return 'count load failed'
    const s = lua.lua_pcallk(L, 0, 1, 0, 0, null)
    const luaBytes = lua.lua_tonumberx(L, -1, null) * 1024
    return `status ${s} luaCount=${luaBytes} allocCount=${st.used} equal=${luaBytes === st.used} seed=${seed} preMax=${pre.max} preBig=${pre.big}`
  }
  if (load(RUNNER, '=runner') || lua.lua_pcallk(L, 0, 1, 0, 0, null)) return 'runner failed'
  const t0 = performance.now()
  let s = load(src, '=script')
  if (s) return 'load ' + s + ' ' + readStr(-1, 200)
  lua.lua_createtable(L, 0, 0)
  s = lua.lua_pcallk(L, 2, 2, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  let out
  if (s === 0) out = `ok ${readStr(-2, 4)} ${readStr(-1, 40)}`
  else out = `status ${s} ${lua.lua_type(L, -1) === 4 ? readStr(-1, 40) : '(non-string)'}`
  return `${out.padEnd(34)} | maxUsed=${(st.maxUsed / MiB).toFixed(1)} end=${(M.HEAPU8.buffer.byteLength / MiB).toFixed(1)}MiB peak=${(st.peak / MiB).toFixed(1)}MiB refH=${st.refusedHeap} refL=${st.refusedLinear} preMax=${pre.max} growth=${st.ev || 0} viol=${st.viol || 0} maxPad=${st.pad || 0} | ${ms} ms`
}

const LINES = (n) => `local out, names = '', {} for i = 1, ${n} do local name = 'item' .. i names[#names+1] = name out = out .. name .. ': value ' .. (i * 3) .. '\\n' end return #out`
const ROWS = (sz, n) => `local rows, out = {}, '' for i = 1, ${n} do local r = string.rep('r', ${sz}) .. i rows[#rows+1] = r out = out .. r .. '\\n' end return #out`
const PIN = (n) => `local s, t = '', {} for i = 1, ${n} do t[#t+1] = ('%d,'):format(i) s = s .. t[#t] .. string.rep('x', 400) end return #s`
const CHURN_BODY = `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end`
const STAIR = readFileSync(new URL('../adv2scratch/stair.lua', import.meta.url), 'utf8')
const corpus = [
  ['lines x5000', LINES(5000)],
  ['lines x7000', LINES(7000)],
  ['lines x10000', LINES(10000)],
  ['lines x20000', LINES(20000)],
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
  ['churn 8 MiB x60', `${CHURN_BODY} return #keep`],
  ['12 MiB by .. per-iteration piece', `local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return #s`],
  ['12 MiB by .. hoisted piece', `local piece = string.rep('k', 65536) local s = '' for i = 1, 192 do s = s .. piece end return #s`],
  ['accumulator pinned rows x2000', `local pins = {} local s = '' for i = 1, 2000 do s = s .. string.rep('z', 4096) pins[#pins+1] = tostring(i) .. 'pinpinpinpinpinpinpinpinpinpinpinpinpinpin' end return #s`],
  ['table 1e6 ints', `local t = {} for i = 1, 1e6 do t[i] = i end return #t`],
  ['1 MiB text by 1 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 1024) end return #s`],
  ['4 MiB text by 4 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 4096) end return #s`],
  ['pin 400 B x1000 (gate1r3)', PIN(1000)],
  ['pin 400 B x6000 (gate1r3)', PIN(6000)],
]
const fixtures = {
  corpus: corpus.map(([n, s]) => [n, s, {}]),
  lowered: [
    ['churn x60 at linear 40 MiB', `${CHURN_BODY} return #keep`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
    ['caught churn, return kept', `local ok = pcall(function() ${CHURN_BODY} end) return 'kept'`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
    ['caught churn, return 7', `local ok = pcall(function() ${CHURN_BODY} end) return 7`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
    ['caught churn, return new text', `local ok, e = pcall(function() ${CHURN_BODY} end) return 'after:' .. tostring(ok) .. ':' .. tostring(e)`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
    ['caught churn, retry 8 MiB', `local ok = pcall(function() ${CHURN_BODY} end) return #string.rep('y', 8*1024*1024)`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
    ['caught churn, error(e, 0)', `local ok, e = pcall(function() ${CHURN_BODY} end) error(e, 0)`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
    ['caught churn, error(e)', `local ok, e = pcall(function() ${CHURN_BODY} end) error(e)`, { linear: (Number(process.env.LOWER) || 40) * MiB }],
  ],
  stair: [['staircase (adv2 stair.lua) under runner', STAIR, {}]],
  misc: [
    ['control 2+2', `return 2+2`, {}],
    ['uncaught 40 MiB', `return #string.rep('x', 40*1024*1024)`, {}],
    ['pcall 40 MiB then return', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(e)`, {}],
    ['rep 15 MiB', `return #string.rep('x', 15*1024*1024)`, {}],
    ['rep 16 MiB', `return #string.rep('x', 16*1024*1024)`, {}],
    ['error 8 MiB text', `error(string.rep('e', 8*1024*1024))`, {}],
  ],
}
const COUNT = `local t = {} for i = 1, 2000 do t[i] = ('row' .. i):rep(3) end local big = string.rep('q', 5000) .. 'x' local c = collectgarbage('count') return #big > 0 and c or 0`

if (section === 'count') {
  for (const mode of (process.argv[5] || 'v4,m65,m64').split(',')) console.log(`count ${mode.padEnd(4)} | ` + await run(COUNT, mode, { countCheck: true }))
} else if (section === 'pure') {
  const B = { heapBytes: 32 * MiB, linearBytes: 128 * MiB }
  for (const n of [1, 4095, 4096, 4097, 5000, 8192, 8193, 16 * MiB, 16 * MiB + 1, 32 * MiB - 1, 32 * MiB]) console.log(`class ${n} -> ${classSize(n)} ok=${classSize(n) >= n && (classSize(n) === n || (classSize(n) & (classSize(n) - 1)) === 0)}`)
  const rows = [
    [0, 32 * MiB, 32 * MiB, 95 * MiB], [0, 32 * MiB, 32 * MiB, 95 * MiB + 65536], [0, 16 * MiB + 1, classSize(16 * MiB + 1), 96 * MiB],
    [0, 16 * MiB + 1, 16 * MiB + 1, 96 * MiB], [0, 64, 64, 106 * MiB], [0, 64, 64, 107 * MiB], [0, MiB, MiB, 120 * MiB],
    [0, 32 * MiB, 32 * MiB, 16 * MiB], [32 * MiB - 2, 3, 3, 16 * MiB], [0, 32 * MiB + 1, classSize(32 * MiB + 1), 16 * MiB],
  ]
  for (const [u, d, s, b] of rows) console.log(`growthRefusal(used=${u}, delta=${d}, size=${s}, linear=${b / MiB} MiB) -> ${growthRefusal(u, d, s, b, B)}`)
  // boundaries for a fresh 16 MiB + 1 block, linear size on 64 KiB steps
  let firstCls = null, firstRaw = null
  for (let b = 16 * MiB; b <= 128 * MiB; b += 65536) {
    if (firstCls === null && growthRefusal(0, 0, classSize(16 * MiB + 1), b, B)) firstCls = b
    if (firstRaw === null && growthRefusal(0, 0, 16 * MiB + 1, b, B)) firstRaw = b
  }
  console.log(`16 MiB + 1: first refused linear size with class = ${firstCls / MiB} MiB, with nsize = ${firstRaw / MiB} MiB`)
  // allocator-level rows on a stub module
  for (const mode of ['v4', 'm66', 'm58']) {
    const calls = []
    const stub = (lin) => ({ HEAPU8: { buffer: { byteLength: lin } }, _realloc: (p, n) => { calls.push(['realloc', p, n]); return 4096 }, _free: (p) => calls.push(['free', p]) })
    const st = { used: 0, maxUsed: 0, refusedHeap: 0, refusedLinear: 0, peak: 0 }
    const a = makeAlloc(stub(96 * MiB), st, B, mode === 'm58' ? 'v4' : mode)
    const r1 = a(0, 0, 4, 16 * MiB + 1)
    const st2 = { used: 32 * MiB - 2, maxUsed: 0, refusedHeap: 0, refusedLinear: 0, peak: 0 }
    const a2 = mode === 'm58'
      ? ((M, s) => (_u, p, o, n) => { const d = n - o; if (d > 0 && s.used + d > B.heapBytes) { s.refusedHeap++; return 0 } const q = M._realloc(p, classSize(n)); if (q) s.used += d; return q })(stub(16 * MiB), st2)
      : makeAlloc(stub(16 * MiB), st2, B, mode)
    const r2 = a2(0, 0, 4, 3)
    const st3 = { used: 20 * MiB, maxUsed: 0, refusedHeap: 0, refusedLinear: 0, peak: 0 }
    const a3 = makeAlloc(stub(127 * MiB), st3, B, mode === 'm58' ? 'v4' : mode)
    const r3 = a3(0, 8192, 10000, 5000), r4 = a3(0, 8192, 10000, 0)
    console.log(`stub ${mode}: fresh 16MiB+1 at 96 MiB -> ${r1} (refL=${st.refusedLinear}); fresh 3 B at used=heap-2 -> ${r2} (refH=${st2.refusedHeap}); shrink at 127 MiB -> ${r3}, free -> ${r4}; calls=${JSON.stringify(calls)}`)
  }
} else {
  const modes = (process.argv[5] || 'v4').split(',')
  for (const [name, src, o] of fixtures[section]) {
    if (filter && !name.includes(filter)) continue
    for (const mode of modes) {
      let out
      try { out = await run(src, mode, o) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 100) }
      console.log(`${name.padEnd(40)} ${mode.padEnd(4)} | ${out}`)
    }
  }
}
