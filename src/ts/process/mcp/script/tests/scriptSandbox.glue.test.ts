// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

const constructed = vi.hoisted(() => ({ calls: [] as unknown[][] }))

vi.mock('wasmoon', () => ({
    LuaFactory: class {
        constructor(...args: unknown[]) {
            constructed.calls.push(args)
        }
        async createEngine(): Promise<never> {
            throw new Error('the mocked engine does not start')
        }
    },
}))

import { runSandbox, type SandboxRequest, type ScriptArgSchema } from '../scriptSandbox'
import { MIB, request } from './luaFixtures'

const SCHEMA: ScriptArgSchema = {
    type: 'object',
    properties: { s: { type: 'string' }, i: { type: 'integer' }, n: { type: 'number' }, b: { type: 'boolean' } },
}
const MISMATCH = 'arguments do not match the schema'

beforeEach(() => {
    constructed.calls.length = 0
})

describe('A15 the bundled glue location', () => {
    test.each([[''], [undefined as unknown as string], [null as unknown as string], [3 as unknown as string]])(
        'the glue location %j gives unavailable and builds no factory',
        async (glue) => {
            const reply = await runSandbox(glue, request('return 1'))
            expect(reply).toMatchObject({ type: 'fail', kind: 'unavailable' })
            expect(constructed.calls).toEqual([])
        },
    )

    test('a real location reaches the factory once, exactly as given', async () => {
        await expect(runSandbox('/bundled/glue-abc.wasm', request('return 1'))).rejects.toThrow('mocked engine')
        expect(constructed.calls).toEqual([['/bundled/glue-abc.wasm']])
    })
})

describe('the request is validated before any engine work', () => {
    function mutated(change: (req: SandboxRequest) => void): SandboxRequest {
        const req = request('return 1', { s: 'x', i: 1, n: 1.5, b: true }, structuredClone(SCHEMA))
        change(req)
        return req
    }

    const bad: Array<[string, SandboxRequest, string]> = [
        ['a wrong type tag', mutated((r) => { (r as { type: string }).type = 'go' }), MISMATCH],
        ['a source that is not a string', mutated((r) => { (r as { source: unknown }).source = 5 }), MISMATCH],
        ['arguments that are an array', mutated((r) => { (r as { args: unknown }).args = [] }), MISMATCH],
        ['arguments that are null', mutated((r) => { (r as { args: unknown }).args = null }), MISMATCH],
        ['a key the schema does not name', mutated((r) => { r.args.extra = 'x' }), MISMATCH],
        ['an inherited key name', mutated((r) => { Object.defineProperty(r.args, 'toString', { value: 'x', enumerable: true }) }), MISMATCH],
        ['a string where an integer is declared', mutated((r) => { (r.args as Record<string, unknown>).i = '1' }), MISMATCH],
        ['a number where a string is declared', mutated((r) => { (r.args as Record<string, unknown>).s = 1 }), MISMATCH],
        ['a string where a boolean is declared', mutated((r) => { (r.args as Record<string, unknown>).b = 'true' }), MISMATCH],
        ['a float where an integer is declared', mutated((r) => { r.args.i = 1.5 }), MISMATCH],
        ['an integer beyond the safe range', mutated((r) => { r.args.i = 2 ** 53 }), MISMATCH],
        ['NaN where a number is declared', mutated((r) => { r.args.n = NaN }), MISMATCH],
        ['Infinity where a number is declared', mutated((r) => { r.args.n = Infinity }), MISMATCH],
        ['a schema type that is unknown', mutated((r) => { (r.schema.properties.s as { type: string }).type = 'object' }), MISMATCH],
        ['a schema without properties', mutated((r) => { (r.schema as { properties: unknown }).properties = null }), MISMATCH],
        ['a heap cap that is NaN', mutated((r) => { r.caps.heapBytes = NaN }), MISMATCH],
        ['a linear cap that is zero', mutated((r) => { r.caps.linearBytes = 0 }), MISMATCH],
        ['a result cap that is negative', mutated((r) => { r.caps.resultBytes = -1 }), MISMATCH],
        ['a result cap that is a fraction', mutated((r) => { r.caps.resultBytes = 1.5 }), MISMATCH],
        ['a missing caps object', mutated((r) => { (r as { caps: unknown }).caps = undefined }), MISMATCH],
        ['a source above 1 MiB', request('x'.repeat(MIB + 1)), 'script input is too large'],
        ['a multi-byte source above 1 MiB of UTF-8', request('€'.repeat(400_000)), 'script input is too large'],
        ['a string argument above 1 MiB', request('return 1', { s: 'x'.repeat(MIB + 1) }, SCHEMA), 'script input is too large'],
        ['a source and an argument that together pass 1 MiB', request('x'.repeat(600 * 1024), { s: 'y'.repeat(600 * 1024) }, SCHEMA), 'script input is too large'],
    ]

    test.each(bad)('%s gives unavailable and builds no factory', async (_name, req, detail) => {
        const reply = await runSandbox('/bundled/glue.wasm', req)
        expect(reply).toEqual({ type: 'fail', kind: 'unavailable', detail })
        expect(constructed.calls).toEqual([])
    })

    test('an argument key name above 1 MiB gives unavailable and builds no factory', async () => {
        const key = 'k'.repeat(MIB + 1)
        const req = request('return 1', { [key]: true }, { type: 'object', properties: { [key]: { type: 'boolean' } } })
        const reply = await runSandbox('/bundled/glue.wasm', req)
        expect(reply).toEqual({ type: 'fail', kind: 'unavailable', detail: 'script input is too large' })
        expect(constructed.calls).toEqual([])
    })

    test('a well-formed request at the input ceiling reaches the engine', async () => {
        const req = request('--' + 'x'.repeat(MIB - 3), { s: '' }, SCHEMA)
        await expect(runSandbox('/bundled/glue.wasm', req)).rejects.toThrow('mocked engine')
        expect(constructed.calls).toHaveLength(1)
    })

    test('a well-formed request with every argument kind reaches the engine', async () => {
        await expect(runSandbox('/bundled/glue.wasm', request('return 1', { s: 'x', i: -3, n: 0.5, b: false }, SCHEMA))).rejects.toThrow('mocked engine')
        expect(constructed.calls).toHaveLength(1)
    })
})
