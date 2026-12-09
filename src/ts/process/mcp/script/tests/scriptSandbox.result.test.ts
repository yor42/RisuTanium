// @vitest-environment node
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { runSandbox, type ScriptArgSchema, type WorkerReply } from '../scriptSandbox'
import { MIB, request } from './luaFixtures'

const GLUE = fileURLToPath(import.meta.resolve('wasmoon/dist/glue.wasm'))
const NOTE = '\n[Result cut: it was longer than 64 KiB.]'

type Fail = Extract<WorkerReply, { type: 'fail' }>
type Done = Extract<WorkerReply, { type: 'done' }>

function reply(source: string, args: Record<string, string | number | boolean> = {}, schema?: ScriptArgSchema): Promise<WorkerReply> {
    return runSandbox(GLUE, request(source, args, schema))
}

describe('what a script returns', () => {
    test.each([
        ["return 'a'", 'a'],
        ['return 2+2', '4'],
        ['return 1.5', '1.5'],
        ["return 'a', 'b'", 'a'],
        ['return 10/2', '5.0'],
        ['return math.maxinteger', '9223372036854775807'],
        ['return 0.1+0.2', '0.3'],
        ['return 9007199254740993', '9007199254740993'],
    ])('A6 %s becomes %s', async (source, expected) => {
        expect(await reply(source)).toEqual({ type: 'done', text: expected, cut: false })
    })

    test.each([
        ['return nil', 'nil'],
        ['return', 'nil'],
        ['return true', 'boolean'],
        ['return {}', 'table'],
        ['return function() end', 'function'],
        ['return 0/0', 'number'],
        ['return math.huge', 'number'],
        ['return -math.huge', 'number'],
    ])('A6 %s is a bad-result naming %s', async (source, name) => {
        expect(await reply(source)).toEqual({ type: 'fail', kind: 'bad-result', detail: name })
    })

    test('A7 a 70 000 byte result is cut to at most 64 KiB with the closing note', async () => {
        const out = (await reply(`return string.rep('a', 70000)`)) as Done
        expect(out.type).toBe('done')
        expect(out.cut).toBe(true)
        expect(new TextEncoder().encode(out.text).length).toBeLessThanOrEqual(65536)
        expect(out.text.endsWith(NOTE)).toBe(true)
    })

    test('A7 a cut never splits a code point', async () => {
        const out = (await reply(`return string.rep('\\u{20AC}', 40000)`)) as Done
        expect(out.cut).toBe(true)
        expect(new TextEncoder().encode(out.text).length).toBeLessThanOrEqual(65536)
        expect(out.text).not.toContain('�')
        expect(out.text.endsWith(NOTE)).toBe(true)
        expect(out.text.slice(0, -NOTE.length)).toMatch(/^€+$/)
    })

    test('A7 a 12 MiB result reaches the reply as at most 64 KiB', async () => {
        const out = (await reply(`return string.rep('x', ${12 * MIB})`)) as Done
        expect(out.type).toBe('done')
        expect(out.cut).toBe(true)
        expect(new TextEncoder().encode(out.text).length).toBeLessThanOrEqual(65536)
    })

    test('A7 a result of exactly the cap is not cut', async () => {
        const out = (await reply(`return string.rep('a', 65536)`)) as Done
        expect(out).toEqual({ type: 'done', text: 'a'.repeat(65536), cut: false })
    })

    test('A7 an embedded NUL is kept and invalid UTF-8 becomes U+FFFD', async () => {
        expect(await reply(`return 'a\\0b'`)).toEqual({ type: 'done', text: 'a\u0000b', cut: false })
        const out = (await reply(`return '\\xff\\xfe\\xfd\\xfc' .. 'text'`)) as Done
        expect(out.text).toMatch(/^�+text$/)
    })
})

describe('arguments', () => {
    const schema: ScriptArgSchema = {
        type: 'object',
        properties: { x: { type: 'string' }, n: { type: 'integer' }, f: { type: 'number' }, b: { type: 'boolean' } },
    }

    test('A8 a string and an integer reach the script', async () => {
        expect(await reply('local a = ... return a.x .. a.n', { x: 'p', n: 2 }, schema)).toEqual({ type: 'done', text: 'p2', cut: false })
    })

    test('A8 an integer stays an integer and a number is always a float', async () => {
        expect(await reply('local a = ... return math.type(a.n)', { n: 2 }, schema)).toMatchObject({ text: 'integer' })
        expect(await reply('local a = ... return math.type(a.f)', { f: 2 }, schema)).toMatchObject({ text: 'float' })
    })

    test('A8 a boolean passes and a string keeps its bytes', async () => {
        expect(await reply('local a = ... return tostring(a.b) .. #a.x', { b: true, x: 'hé€' }, schema)).toMatchObject({ text: 'true6' })
    })
})

describe('Lua errors', () => {
    test('A9 an error message is returned as lua-error detail', async () => {
        const out = (await reply(`error('boom')`)) as Fail
        expect(out.kind).toBe('lua-error')
        expect(out.detail).toContain('boom')
    })

    test('A9 a syntax error is a lua-error', async () => {
        expect(((await reply('return +')) as Fail).kind).toBe('lua-error')
    })

    test('A9 a long message is clipped to 1000 code points', async () => {
        const out = (await reply(`error(string.rep('m', 5000), 0)`)) as Fail
        expect(Array.from(out.detail)).toHaveLength(1000)
    })

    test('A9 control and bidi characters are removed from the message', async () => {
        const out = (await reply(`error('a\\u{202E}b\\u{200F}c\\1d\\u{85}e', 0)`)) as Fail
        expect(out.detail).toBe('abcde')
    })

    test('A9 an 8 MiB message is read bounded', async () => {
        const out = (await reply(`error(string.rep('e', ${8 * MIB}))`)) as Fail
        expect(out.kind).toBe('lua-error')
        expect(out.detail.startsWith('script:1: eee')).toBe(true)
        expect(Array.from(out.detail).length).toBeLessThanOrEqual(1000)
        expect(JSON.stringify(out).length).toBeLessThanOrEqual(8 * 1024)
    })

    test('A9 an error value that is not text has a fixed detail', async () => {
        expect(await reply('error({})')).toEqual({ type: 'fail', kind: 'lua-error', detail: 'error value is not text' })
    })
})
