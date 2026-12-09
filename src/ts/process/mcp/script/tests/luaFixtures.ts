/**
 * Lua sources shared by the sandbox tests, the thread test and the Agents/Tools/lua-worker harness, so that each runs
 * identical scripts. Erasable TypeScript only, so Node can import it with type stripping.
 */

import type { SandboxRequest, ScriptArgSchema } from '../scriptSandbox'

export const MIB = 1024 * 1024

/** The caps of production (SCRIPT_CAPS without its time). */
export const REAL_CAPS: SandboxRequest['caps'] = { heapBytes: 32 * MIB, linearBytes: 128 * MIB, resultBytes: 64 * 1024 }

export const EMPTY_SCHEMA: ScriptArgSchema = { type: 'object', properties: {} }

export function request(
    source: string,
    args: SandboxRequest['args'] = {},
    schema: ScriptArgSchema = EMPTY_SCHEMA,
    caps: Partial<SandboxRequest['caps']> = {},
): SandboxRequest {
    return { type: 'run', source, args, schema, caps: { ...REAL_CAPS, ...caps } }
}

export const LINES = (n: number): string => `local out, names = '', {} for i = 1, ${n} do local name = 'item' .. i names[#names+1] = name out = out .. name .. ': value ' .. (i * 3) .. '\\n' end return #out`

export const PIN = (n: number): string => `local s, t = '', {} for i = 1, ${n} do t[#t+1] = ('%d,'):format(i) s = s .. t[#t] .. string.rep('x', 400) end return #s`

export const CHURN_BODY = `local keep for i = 1, 60 do keep = string.rep(string.char(65 + i % 20), 8*1024*1024) end`

export const CHURN = `${CHURN_BODY} return #keep`

/** One `..` chain of 140 operands of 15 MiB: Lua builds the 2.2 GB (2.05 GiB) result with a single allocation request. */
export const CONCAT_2GIB = `local s = string.rep('x', 15*1048576) local r = ${Array.from({ length: 140 }, () => 's').join('..')} return #r`

/** The allocator count check: 2000 rows plus one 5001-byte string, returning the collector's count in KiB. */
export const COUNT = `local t = {} for i = 1, 2000 do t[i] = ('row' .. i):rep(3) end local big = string.rep('q', 5000) .. 'x' local c = collectgarbage('count') return #big > 0 and c or 0`

/** Keeps a 10 MiB budget alive at every power-of-two size from 4 KiB up, thinning the earlier stages as it goes. */
export const STAIR = `local MiB = 1024 * 1024
local budget = 10 * MiB
local stages = {}
local size = 4096
local k = 0
while size <= 4 * MiB do
  k = k + 1
  for j = 1, #stages do
    local st = stages[j]
    local step = size // st.size
    for i = 1, st.n do if (i % step) ~= 0 then st.t[i] = nil end end
  end
  local n = budget // size
  local t = {}
  for i = 1, n do t[i] = string.rep(string.char(64 + k), size - 64) end
  stages[#stages + 1] = { size = size, n = n, t = t }
  size = size * 2
end
return k
`

/** The corpus of scripts that must finish at the real caps with no refusal by the linear bound. */
export const CORPUS: ReadonlyArray<readonly [string, string]> = [
    ['lines x5000', LINES(5000)],
    ['lines x20000', LINES(20000)],
    ['format with key table x6000', `local out, seen = '', {} for i = 1, 6000 do local k = string.format('key%05d', i) seen[k] = i out = out .. string.format('%s=%d;', k, i) end return #out`],
    ['1 MiB text by 1 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 1024) end return #s`],
    ['4 MiB text by 4 KiB with index', `local s, idx = '', {} for i = 1, 1024 do idx[#idx+1] = 'off' .. #s s = s .. string.rep('d', 4096) end return #s`],
    ['pin 400 B x1000', PIN(1000)],
    ['churn 8 MiB x60', CHURN],
    ['accumulator pinned rows x2000', `local pins = {} local s = '' for i = 1, 2000 do s = s .. string.rep('z', 4096) pins[#pins+1] = tostring(i) .. 'pinpinpinpinpinpinpinpinpinpinpinpinpinpin' end return #s`],
    ['12 MiB by .. per-iteration piece', `local s = '' for i = 1, 192 do s = s .. string.rep('c', 65536) end return #s`],
]

/** Scripts that never finish: they end only when the Worker is terminated. */
export const HANG_SHAPES: Readonly<Record<string, string>> = {
    A: `while true do end`,
    B: `local ok, err = pcall(function() while true do end end) return tostring(ok)`,
    // A finalizer that never returns, run by the collector when the loop allocates.
    Cprime: `do local t = setmetatable({}, {__gc = function() while true do end end}); t = nil end local x = {} for i = 1, 1e7 do x[i % 100] = {} end return 'collected'`,
    D: `local s = string.rep("a", 120000) return tostring(string.find(s, ".-.-.-.-.-b"))`,
}
