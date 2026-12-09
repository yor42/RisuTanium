// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { BASE_ALLOW, STRING_ALLOW, TABLE_ALLOW } from '../scriptPrelude'
import { runSandbox, type ScriptArgSchema, type WorkerReply } from '../scriptSandbox'
import { EMPTY_SCHEMA, request } from './luaFixtures'

const GLUE = fileURLToPath(import.meta.resolve('wasmoon/dist/glue.wasm'))

async function text(source: string, args: Record<string, string | number | boolean> = {}, schema: ScriptArgSchema = EMPTY_SCHEMA): Promise<string> {
    const reply = await runSandbox(GLUE, request(source, args, schema))
    if (reply.type !== 'done') {
        throw new Error(`${reply.kind}: ${reply.detail}`)
    }
    return reply.text
}

const MATH_MEMBERS = ['abs', 'acos', 'asin', 'atan', 'ceil', 'cos', 'deg', 'exp', 'floor', 'fmod', 'huge', 'log', 'max', 'maxinteger', 'min', 'mininteger', 'modf', 'pi', 'rad', 'random', 'randomseed', 'sin', 'sqrt', 'tan', 'tointeger', 'type', 'ult']
const UTF8_MEMBERS = ['char', 'charpattern', 'codepoint', 'codes', 'len', 'offset']

describe('the environment of a script', () => {
    test('A1 the globals are exactly the allowlist, with no args global and _G equal to _ENV', async () => {
        const out = await text(`local keys = {} for k in pairs(_G) do keys[#keys + 1] = k end table.sort(keys) return table.concat(keys, ',') .. '|' .. tostring(_G == _ENV) .. '|' .. type(args)`)
        const expected = [...BASE_ALLOW, 'math', 'string', 'table', 'utf8'].sort().join(',')
        expect(out).toBe(`${expected}|true|nil`)
    })

    test.each(['load', 'loadstring', 'dofile', 'loadfile', 'require', 'package', 'io', 'os', 'debug', 'collectgarbage', 'coroutine', 'print', 'warn'])(
        'A2 the global %s is removed',
        async (name) => {
            expect(await text(`return type(${name})`)).toBe('nil')
        },
    )

    test.each([
        'string.dump', 'string.pack', 'string.packsize', 'string.unpack',
        '("x").dump', 'getmetatable("").__index.dump', 'getmetatable("").__index.pack',
    ])('A2 the member %s is removed, also through the string metatable', async (expression) => {
        expect(await text(`return type(${expression})`)).toBe('nil')
    })

    test('A2 a binary chunk is refused as a lua-error naming the chunk kind', async () => {
        const reply = await runSandbox(GLUE, request('\u001bLuaT\u0000\u0019\u0093\r\n\u001a\n'))
        expect(reply.type).toBe('fail')
        const fail = reply as Extract<WorkerReply, { type: 'fail' }>
        expect(fail.kind).toBe('lua-error')
        expect(fail.detail).toContain('binary chunk')
    })

    test('A3 every allowed member has the expected type', async () => {
        const out = await text(`
            local lines = {}
            local function walk(name, lib) local names = {} for k, v in pairs(lib) do names[#names + 1] = k .. ':' .. type(v) end table.sort(names) lines[#lines + 1] = name .. '=' .. table.concat(names, ',') end
            walk('string', string) walk('table', table) walk('math', math) walk('utf8', utf8)
            return table.concat(lines, '\\n')`)
        const typed = (names: readonly string[], overrides: Record<string, string> = {}): string =>
            names.map((name) => `${name}:${overrides[name] ?? 'function'}`).sort().join(',')
        expect(out.split('\n')).toEqual([
            `string=${typed(STRING_ALLOW)}`,
            `table=${typed(TABLE_ALLOW)}`,
            `math=${typed(MATH_MEMBERS, { huge: 'number', maxinteger: 'number', mininteger: 'number', pi: 'number' })}`,
            `utf8=${typed(UTF8_MEMBERS, { charpattern: 'string' })}`,
        ])
        const base = await text(`local out = {} for _, name in ipairs({ ${BASE_ALLOW.map((n) => `'${n}'`).join(', ')} }) do out[#out + 1] = name .. ':' .. type(_G[name]) end table.sort(out) return table.concat(out, ',')`)
        const baseExpected = [...BASE_ALLOW].map((name) => `${name}:${name === '_VERSION' ? 'string' : name === '_G' ? 'table' : 'function'}`).sort().join(',')
        expect(base).toBe(baseExpected)
    })

    test('A13 no userdata or thread is reachable and the arguments table has no metatable', async () => {
        const out = await text(
            `local args = ...
            local seen = {}
            local function note(v) seen[type(v)] = true end
            for _, v in pairs(_G) do note(v) if type(v) == 'table' and v ~= _G then for _, w in pairs(v) do note(w) end end end
            for _, w in pairs(args) do note(w) end
            local names = {} for t in pairs(seen) do names[#names + 1] = t end table.sort(names)
            return table.concat(names, ',') .. '|' .. tostring(getmetatable(args) == nil)`,
            { a: 'x', b: 1, c: 1.5, d: true },
            { type: 'object', properties: { a: { type: 'string' }, b: { type: 'integer' }, c: { type: 'number' }, d: { type: 'boolean' } } },
        )
        const [types, noMeta] = out.split('|')
        expect(noMeta).toBe('true')
        for (const kind of types.split(',')) {
            expect(['boolean', 'function', 'number', 'string', 'table']).toContain(kind)
        }
    })
})
