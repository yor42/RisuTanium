// Gate 1 round 4 probe (reviewer, independent implementation of plan4.md section 3 text).
// blockClass / growthRefusal / allocator steps 1-5 written from the plan, not copied from v4scratch/v4.mjs.
// Fixture sources for the corpus are taken verbatim from v4scratch/v4.mjs (the plan names them as the A4 sources).
// Usage: node r4.mjs <worktree> <section> [filter] [modes]
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const WT = process.argv[2]
const require = createRequire(WT + '/package.json')
const { LuaFactory } = require('wasmoon')
const glue = require.resolve('wasmoon/dist/glue.wasm')
const section = process.argv[3] || 'corpus'
const filter = process.argv[4] || ''
const modes = (process.argv[5] || 'v4').split(',')
const MiB = 1048576
console.error = () => {}
console.warn = () => {}

export function blockClass(n) {
  if (n < 4096) return n
  return 2 ** (32 - Math.clz32(n - 1))
}
const align64k = (x) => Math.ceil(x / 65536) * 65536
export function growthRefusal(used, delta, nsize, linearNow, bounds, useClass = true) {
  if (used + delta > bounds.heapBytes) return 'heap'
  const size = useClass ? blockClass(nsize) : nsize
  if (align64k(Math.max(linearNow + size + MiB, linearNow * 1.2)) > bounds.linearBytes) return 'linear'
  return null
}

function installBoundedAllocator(lua, global, bounds, mode, st) {
  const M = lua.module
  const L = global.address
  st.used = global.getMemoryUsed()
  st.seed = st.used
  const linearAtInstall = M.HEAPU8.buffer.byteLength
  const fn = (_ud, ptr, osize, nsize) => {
    if (nsize === 0) {
      if (ptr) { st.used -= osize; M._free(ptr) }
      return 0
    }
    const delta = ptr ? nsize - osize : nsize
    if (delta > 0) {
      const linearNow = mode === 'm57' ? linearAtInstall : M.HEAPU8.buffer.byteLength
      let r = growthRefusal(st.used, delta, nsize, linearNow, bounds, mode !== 'm66')
      if (mode === 'm54' && r === 'linear') r = null
      if (mode === 'm55' && r === 'linear') r = linearNow > bounds.linearBytes ? 'linear' : null
      if (r === 'heap') { st.refusedHeap++; return 0 }
      if (r === 'linear') { st.refusedLinear++; return 0 }
    }
    const before = M.HEAPU8.buffer.byteLength
    const req = mode === 'm64' ? nsize : blockClass(nsize)
    const p = M._realloc(ptr, req)
    const after = M.HEAPU8.buffer.byteLength
    if (after > before) {
      st.growths++
      const worst = align64k(Math.max(before + req + MiB, before * 1.2))
      if (after > worst) st.overRule++
    }
    if (after > bounds.linearBytes) st.overCeiling++
    if (after > st.peak) st.peak = after
    if (p) { st.used += delta; if (st.used > st.maxUsed) st.maxUsed = st.used }
    else if (delta <= 0) st.shrinkFail++
    return p
  }
  const fp = M.addFunction(fn, 'iiiii')
  lua.lua_setallocf(L, fp, null)
  if (lua.lua_getallocf(L, null) !== fp) return null
  return fp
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
  const pre = { max: 0 }
  const orig = M._realloc
  M._realloc = (p, n) => { if (n > pre.max) pre.max = n; return orig(p, n) }
  const e = await factory.createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false, traceAllocations: true })
  M._realloc = orig
  const st = { used: 0, maxUsed: 0, refusedHeap: 0, refusedLinear: 0, peak: M.HEAPU8.buffer.byteLength, growths: 0, overRule: 0, overCeiling: 0, shrinkFail: 0 }
  if (!installBoundedAllocator(lua, e.global, bounds, mode, st)) return 'install null'
  const L = e.global.address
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
  if (o.count) {
    load(src, '=count')
    const s = lua.lua_pcallk(L, 0, 1, 0, 0, null)
    const c = lua.lua_tonumberx(L, -1, null) * 1024
    return `status ${s} count*1024=${c} used=${st.used} equal=${c === st.used} seed=${st.seed} preMax=${pre.max}`
  }
  if (load(RUNNER, '=runner') || lua.lua_pcallk(L, 0, 1, 0, 0, null)) return 'runner failed'
  const t0 = performance.now()
  let s = load(src, '=script')
  if (s) return 'load ' + s + ' ' + readStr(-1, 200)
  lua.lua_createtable(L, 0, 0)
  s = lua.lua_pcallk(L, 2, 2, 0, 0, null)
  const ms = (performance.now() - t0).toFixed(0)
  const out = s === 0 ? `ok ${readStr(-1, 36)}` : `status ${s} ${lua.lua_type(L, -1) === 4 ? readStr(-1, 30) : '(non-string)'}`
  return `${out.padEnd(40)} | used=${(st.maxUsed / MiB).toFixed(1)} end=${(M.HEAPU8.buffer.byteLength / MiB).toFixed(1)} refH=${st.refusedHeap} refL=${st.refusedLinear} grow=${st.growths} overRule=${st.overRule} over128=${st.overCeiling} shrinkFail=${st.shrinkFail} preMax=${pre.max} | ${ms} ms`
}

// corpus sources verbatim from the designer's v4.mjs
const v4src = readFileSync(new URL('../v4scratch/v4.mjs', import.meta.url), 'utf8')
const startI = v4src.indexOf('const LINES =')
const endI = v4src.indexOf('const fixtures =')
const block = v4src.slice(startI, endI).replace("readFileSync(new URL('../adv2scratch/stair.lua', import.meta.url), 'utf8')", 'STAIRTXT')
const STAIRTXT = readFileSync(new URL('../adv2scratch/stair.lua', import.meta.url), 'utf8')
const lib = new Function('STAIRTXT', block + '\nreturn { corpus, CHURN_BODY, STAIR, LINES, PIN }')(STAIRTXT)
const { corpus, CHURN_BODY, STAIR } = lib
const A4A = ['lines x5000', 'lines x20000', 'format with key table x6000', '1 MiB text by 1 KiB with index', '4 MiB text by 4 KiB with index', 'pin 400 B x1000 (gate1r3)', 'churn 8 MiB x60', 'accumulator pinned rows x2000', '12 MiB by .. per-iteration piece']

const low = (Number(process.env.LOWER) || 36) * MiB
const fixtures = {
  corpus: corpus.map(([n, s]) => [n, s, {}]),
  a4a: corpus.filter(([n]) => A4A.includes(n)).map(([n, s]) => [n, s, {}]),
  lowered: [
    ['A4(b) churn at lowered bound', `${CHURN_BODY} return #keep`, { linear: low }],
    ['A4(c) caught, return kept', `local ok = pcall(function() ${CHURN_BODY} end) return 'kept'`, { linear: low }],
    ['A4(c) caught, retry same 8 MiB', `local ok = pcall(function() ${CHURN_BODY} end) return #string.rep('y', 8*1024*1024)`, { linear: low }],
    ['diag caught, return 7', `local ok = pcall(function() ${CHURN_BODY} end) return 7`, { linear: low }],
    ['diag caught, error(e)', `local ok, e = pcall(function() ${CHURN_BODY} end) error(e)`, { linear: low }],
    ['diag caught, error(e, 0)', `local ok, e = pcall(function() ${CHURN_BODY} end) error(e, 0)`, { linear: low }],
    ['diag caught, retry 4 MiB', `local ok = pcall(function() ${CHURN_BODY} end) return #string.rep('y', 4*1024*1024)`, { linear: low }],
  ],
  stair: [['A4(d) staircase', STAIR, {}]],
  v2legs: [
    ['uncaught 40 MiB rep', `return #string.rep('x', 40*1024*1024)`, {}],
    ['uncaught table growth', `local t = {} for i = 1, 1e8 do t[i] = i end return #t`, {}],
    ['uncaught .. doubling', `local s = 'x' for i = 1, 40 do s = s .. s end return #s`, {}],
    ['pcall 40 MiB then return', `local ok, e = pcall(string.rep, 'x', 40*1024*1024) return 'survived:' .. tostring(ok) .. ':' .. tostring(e)`, {}],
    ['pcall table growth then return', `local ok = pcall(function() local t = {} for i = 1, 1e8 do t[i] = i end end) return 'after:' .. tostring(ok)`, {}],
    ['12 MiB rep', `return #string.rep('x', 12*1024*1024)`, {}],
    ['15 MiB rep', `return #string.rep('x', 15*1024*1024)`, {}],
    ['16 MiB rep', `return #string.rep('x', 16*1024*1024)`, {}],
    ['error not enough memory, 0', `error('not enough memory', 0)`, {}],
    ['error 8 MiB text', `error(string.rep('e', 8*1024*1024))`, {}],
    ['control 2+2', `return 2+2`, {}],
  ],
  extra: [
    ['8 MiB text by 8 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 8192) end return #s`, {}],
    ['12 MiB text by 12 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 12288) end return #s`, {}],
    ['format accumulate with history x3000', `local s, h = '', {} for i = 1, 3000 do s = string.format('%s%s=%d;\\n', s, 'key' .. i, i * 7) h[#h+1] = #s .. ':' .. i end return #s`, {}],
    ['six 4 MiB+1 strings kept then 2 MiB churn', `local t = {} for i = 1, 6 do t[i] = string.rep(string.char(64 + i), 4 * 1024 * 1024 + 1) end local keep for i = 1, 20 do keep = string.rep('k', 2 * 1024 * 1024 + i) end return #t`, {}],
    ['growing pieces s .. rep(i) with pins x2000', `local s, p = '', {} for i = 1, 2000 do p[#p+1] = 'p' .. i s = s .. string.rep('a', i) end return #s`, {}],
    ['split 1 MiB into words then rebuild with ..', `local src = string.rep('alpha beta gamma delta ', 45000) local w = {} for x in src:gmatch('%S+') do w[#w+1] = x end local out = '' for i = 1, 20000 do out = out .. w[i] .. ' ' .. i .. '\\n' end return #out`, {}],
    ['gsub per-line into table then concat 2 MiB', `local lines = {} for i = 1, 40000 do lines[i] = 'line number ' .. i .. ' with some text' end local src = table.concat(lines, '\\n') local out = {} for l in src:gmatch('[^\\n]+') do out[#out+1] = (l:gsub('%d+', function(d) return '<' .. d .. '>' end)) end return #table.concat(out, '\\n')`, {}],
    ['many small growing arrays', `local all = {} for i = 1, 3000 do local a = {} for j = 1, 300 do a[j] = j end all[i] = a end return #all`, {}],
    ['lines 200 B x5000', `local out, names = '', {} for i = 1, 5000 do local name = 'item' .. i names[#names+1] = name out = out .. name .. string.rep('-', 190) .. '\\n' end return #out`, {}],
    ['report rows 300 B x8000 with keys', `local keys, out = {}, '' for i = 1, 8000 do local k = 'k' .. i keys[k] = i out = out .. k .. '=' .. string.rep('v', 290) .. '\\n' end return #out`, {}],
  ],
}
const COUNT = `local t = {} for i = 1, 2000 do t[i] = ('row' .. i):rep(3) end local big = string.rep('q', 5000) .. 'x' local c = collectgarbage('count') return #big > 0 and c or 0`

if (section === 'count') {
  for (const m of modes) console.log(`count ${m} | ` + await run(COUNT, m, { count: true }))
} else if (section === 'pure') {
  const B = { heapBytes: 32 * MiB, linearBytes: 128 * MiB }
  for (const n of [1, 4095, 4096, 4097, 5000, 8192, 8193, 16 * MiB, 16 * MiB + 1, 32 * MiB - 1, 32 * MiB]) {
    const c = blockClass(n)
    console.log(`blockClass(${n}) = ${c} >=n:${c >= n} pow2orIdentity:${c === n && n < 4096 || (c & (c - 1)) === 0}`)
  }
  const rows = [[0, 32 * MiB, 32 * MiB, 95 * MiB, null], [0, 32 * MiB, 32 * MiB, 95 * MiB + 65536, 'linear'], [0, 16 * MiB + 1, 16 * MiB + 1, 96 * MiB, 'linear'],
    [0, 64, 64, 106 * MiB, null], [0, 64, 64, 107 * MiB, 'linear'], [0, MiB, MiB, 120 * MiB, 'linear'], [0, 32 * MiB, 32 * MiB, 16 * MiB, null],
    [32 * MiB - 2, 3, 3, 16 * MiB, 'heap'], [0, 32 * MiB + 1, 32 * MiB + 1, 16 * MiB, 'heap']]
  for (const [u, d, n, b, exp] of rows) { const r = growthRefusal(u, d, n, b, B); console.log(`growthRefusal(${u}, ${d}, ${n}, ${b / MiB} MiB) = ${r} expected ${exp} ${r === exp ? 'MATCH' : 'MISMATCH'}`) }
  let fc = null, fn = null
  for (let b = 16 * MiB; b <= 128 * MiB; b += 65536) { if (fc === null && growthRefusal(0, 1, 16 * MiB + 1, b, B)) fc = b; if (fn === null && growthRefusal(0, 1, 16 * MiB + 1, b, B, false)) fn = b }
  console.log(`first refused for 16 MiB+1: class ${fc / MiB} MiB, nsize ${fn / MiB} MiB`)
  // smallest linear size at which every growing request (size >= 1) is refused
  let all = null
  for (let b = 16 * MiB; b <= 128 * MiB; b += 65536) if (all === null && growthRefusal(0, 1, 1, b, B)) all = b
  console.log(`first linear size refusing a 1-byte request: ${all / MiB} MiB`)
  // full monotonicity over a finer grid: b in 64 KiB steps, n over many sizes
  const ns = [1, 64, 4095, 4096, 4097, 5000, 65537, MiB - 1, MiB + 1, 3 * MiB, 8 * MiB + 1, 12 * MiB, 16 * MiB + 1, 24 * MiB, 32 * MiB]
  let viol = 0, cells = 0
  for (let i = 0; i < ns.length; i++) for (let b = 16 * MiB; b <= 128 * MiB; b += 65536) {
    if (growthRefusal(0, 1, ns[i], b, B) !== 'linear') continue
    cells++
    for (let j = i; j < ns.length; j++) if (growthRefusal(0, 1, ns[j], b + 65536 * (j - i), B) !== 'linear') viol++
  }
  console.log(`monotonicity fine grid: refused cells ${cells}, violations ${viol}`)
} else {
  for (const [name, src, o] of fixtures[section]) {
    if (filter && !name.includes(filter)) continue
    for (const m of modes) {
      let out
      try { out = await run(src, m, o) } catch (err) { out = 'THREW ' + String(err && err.message).slice(0, 120) }
      console.log(`${name.padEnd(44)} ${m.padEnd(4)} | ${out}`)
    }
  }
}
