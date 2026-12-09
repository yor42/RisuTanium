/**
 * The Lua environment of a pure script and the two fixed Lua chunks that build it. The environment is the allowlist
 * below: every global, and every member of `string`, `table`, `math` and `utf8`, that is not named here is removed
 * before the user chunk loads, so no removed library or member can be reached by name, by method syntax on a string or
 * through `getmetatable`. Any later host of the Lua contract runs this same environment.
 *
 * Imports nothing and uses erasable TypeScript only (no enum, namespace, parameter property or angle-bracket cast), so
 * Node can load it with type stripping.
 */

/** Base globals. `math` and `utf8` keep every member and so are not listed member by member. */
export const BASE_ALLOW: readonly string[] = [
    'assert', 'error', 'ipairs', 'next', 'pairs', 'pcall', 'xpcall', 'select', 'tonumber', 'tostring', 'type',
    'rawequal', 'rawget', 'rawset', 'rawlen', 'setmetatable', 'getmetatable', '_VERSION', '_G',
]

export const STRING_ALLOW: readonly string[] = [
    'byte', 'char', 'find', 'format', 'gmatch', 'gsub', 'len', 'lower', 'match', 'rep', 'reverse', 'sub', 'upper',
]

export const TABLE_ALLOW: readonly string[] = ['concat', 'insert', 'move', 'pack', 'remove', 'sort', 'unpack']

/** Libraries removed from `package.loaded`, so the originals become unreachable once the globals are cleared. */
const REMOVED_LIBRARIES: readonly string[] = ['io', 'os', 'debug', 'coroutine', 'package']

function luaList(names: readonly string[]): string {
    return `{ ${names.map((name) => `'${name}'`).join(', ')} }`
}

function luaSet(names: readonly string[]): string {
    return `{ ${names.map((name) => `['${name}'] = true`).join(', ')} }`
}

/**
 * Runs once with the full libraries, before user code. It deletes the disallowed members of the original library tables
 * in place (the string metatable's `__index` is that same table, so `("x").dump` and `getmetatable("").__index.dump` are
 * stripped with it), then clears every global that is not allowed.
 */
export const PRELUDE_LUA: string = `
local baseAllow = ${luaSet(BASE_ALLOW)}
local libraries = { string = ${luaSet(STRING_ALLOW)}, table = ${luaSet(TABLE_ALLOW)}, math = false, utf8 = false }
for _, name in ipairs(${luaList(REMOVED_LIBRARIES)}) do
  package.loaded[name] = nil
end
for name, allow in pairs(libraries) do
  local library = _G[name]
  if allow then
    local doomed = {}
    for key in pairs(library) do
      if not allow[key] then doomed[#doomed + 1] = key end
    end
    for i = 1, #doomed do library[doomed[i]] = nil end
  end
end
local doomedGlobals = {}
for key in pairs(_G) do
  if not baseAllow[key] and libraries[key] == nil then doomedGlobals[#doomedGlobals + 1] = key end
end
for i = 1, #doomedGlobals do _G[doomedGlobals[i]] = nil end
_G._G = _G
`

/**
 * The runner calls the user function with the arguments table and reduces its first return value to a tag and a
 * payload: 's' with the text of a string or of a finite number, 'b' with the type name of anything else.
 */
export const RUNNER_LUA: string = `local type, tostring, huge = type, tostring, math.huge; return function(f, args) local r = f(args); local t = type(r); if t == 'string' then return 's', r end; if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end; return 's', tostring(r) end; return 'b', t end`
