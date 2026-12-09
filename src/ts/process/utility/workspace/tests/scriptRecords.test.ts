import { describe, expect, test, vi } from 'vitest'
import type { ScriptArgSchema } from 'src/ts/process/mcp/script/scriptSandbox'

// The policy module the reader shares reads the live database at call time only; the reader never does.
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} } }))

import {
    forbiddenCharIn, readScripts, sameHashedFields, scriptHash, SCRIPT_HASH_TAG, type Script, type ScriptsRead,
} from '../scriptRecords'

// The reader of the `scripts` block: block rows, entry states in the order newer -> corrupt -> held -> ok, and the content
// hash an approval binds.

type Obj = Record<string, unknown>

const GOLDEN_HASH = '931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f'

function golden(): Obj {
    return {
        id: 'aaaaaaaa',
        name: 'add_two',
        description: 'Adds two numbers.',
        input: { type: 'object', properties: { a: { type: 'number', description: 'First' }, b: { type: 'number' } }, required: ['a', 'b'] },
        source: 'local args = ...\nreturn args.a + args.b\n',
        at: 1700000000000,
    }
}

function changed(change: (entry: Obj) => void): Obj {
    const entry = golden()
    change(entry)
    return entry
}

const config = (...entries: unknown[]): Obj => ({ v: 1, scripts: { v: 1, entries } })
const states = (read: ScriptsRead): string[] => read.entries.map(item => item.state)
const inputOf = (entry: Obj): Obj => entry.input as Obj
const propsOf = (entry: Obj): Record<string, Obj> => inputOf(entry).properties as Record<string, Obj>

describe('the block rows', () => {
    test('S1 and S4 an absent config and a config without scripts read absent', () => {
        expect(readScripts(undefined)).toEqual({ state: 'absent', entries: [] })
        expect(readScripts({ v: 1 })).toEqual({ state: 'absent', entries: [] })
    })

    test('S2 a config with v above 1 reads newer, before it is judged unreadable', () => {
        expect(readScripts({ v: 2 }).state).toBe('newer')
        expect(readScripts({ v: 2, scripts: 'x' }).state).toBe('newer')
    })

    test('S3 a config that is not an object, or that classifies unreadable, reads config', () => {
        expect(readScripts('x').state).toBe('config')
        expect(readScripts([]).state).toBe('config')
        expect(readScripts({ v: 1, denyTools: 'x', scripts: { v: 1 } }).state).toBe('config')
        expect(readScripts({ v: 0 }).state).toBe('config')
    })

    test('S5 and S7 a block that is not an object, or whose v is not 1, reads corrupt', () => {
        expect(readScripts({ v: 1, scripts: 'x' }).state).toBe('corrupt')
        expect(readScripts({ v: 1, scripts: [] }).state).toBe('corrupt')
        expect(readScripts({ v: 1, scripts: { v: '1' } }).state).toBe('corrupt')
        expect(readScripts({ v: 1, scripts: { entries: [] } }).state).toBe('corrupt')
    })

    test('S6 a block v above 1 reads newer before any entries check', () => {
        expect(readScripts({ v: 1, scripts: { v: 2, entries: {} } }).state).toBe('newer')
    })

    test('S8 entries that are not an array read corrupt', () => {
        expect(readScripts({ v: 1, scripts: { v: 1, entries: {} } }).state).toBe('corrupt')
    })

    test('S9 more than 64 entries read newer, 17 still read', () => {
        const many = (count: number) => config(...Array.from({ length: count }, (_, i) => changed((entry) => {
            entry.id = `a${String(i).padStart(7, '0')}`
            entry.name = `s${i}`
        })))
        expect(readScripts(many(65)).state).toBe('newer')
        const seventeen = readScripts(many(17))
        expect(seventeen.state).toBe('ok')
        expect(states(seventeen)).toEqual(Array(17).fill('ok'))
    })

    test('S10 a block with no entries key reads ok with no entries; unknown block keys do not matter', () => {
        expect(readScripts({ v: 1, scripts: { v: 1 } })).toEqual({ state: 'ok', entries: [] })
        expect(readScripts({ v: 1, scripts: { v: 1, future: true, entries: [golden()] } }).state).toBe('ok')
    })

    test('a throwing getter reads config', () => {
        const hostile = { v: 1, get scripts(): unknown { throw new Error('boom') } }
        expect(readScripts(hostile)).toEqual({ state: 'config', entries: [] })
    })
})

describe('entry states', () => {
    test('the golden entry reads ok with a plain copy of its fields', () => {
        const stored = golden()
        const read = readScripts(config(stored))
        expect(states(read)).toEqual(['ok'])
        const script = read.entries[0].script!
        expect(script.id).toBe('aaaaaaaa')
        expect(script.at).toBe(1700000000000)
        expect(script.input).toEqual(stored.input)
        expect(script.input).not.toBe(stored.input)
        expect(script.input.properties).not.toBe(propsOf(stored))
    })

    test('the stored element is returned as stored, not copied', () => {
        const stored = golden()
        expect(readScripts(config(stored)).entries[0].entry).toBe(stored)
    })

    test('an unknown entry key reads newer even when the id is bad', () => {
        const read = readScripts(config(changed((entry) => { entry.future = 1; entry.id = 'BAD' })))
        expect(states(read)).toEqual(['newer'])
        expect(read.entries[0].script).toBeUndefined()
    })

    test('an unknown schema keyword reads newer at the block and the property level', () => {
        expect(states(readScripts(config(changed((entry) => { inputOf(entry).additionalProperties = false }))))).toEqual(['newer'])
        expect(states(readScripts(config(changed((entry) => { propsOf(entry).a.format = 'x' }))))).toEqual(['newer'])
    })

    test('sizes above the read ceilings read newer', () => {
        expect(states(readScripts(config(changed((entry) => { propsOf(entry).a.description = 'x'.repeat(4097) }))))).toEqual(['newer'])
        expect(states(readScripts(config(changed((entry) => { propsOf(entry).a.description = 'x'.repeat(4096) }))))).toEqual(['ok'])
        expect(states(readScripts(config(changed((entry) => { entry.description = 'x'.repeat(4097) }))))).toEqual(['newer'])
        expect(states(readScripts(config(changed((entry) => { entry.source = 'x'.repeat(65537) }))))).toEqual(['newer'])
        const wide = changed((entry) => {
            const properties: Record<string, Obj> = {}
            for (let i = 0; i < 16; i++) {
                properties[`p${i}`] = { type: 'string', description: 'x'.repeat(1100) }
            }
            inputOf(entry).properties = properties
            delete inputOf(entry).required
        })
        expect(JSON.stringify(wide.input).length).toBeGreaterThan(16384)
        expect(states(readScripts(config(wide)))).toEqual(['newer'])
        expect(states(readScripts(config(changed((entry) => {
            const properties: Record<string, Obj> = {}
            for (let i = 0; i < 65; i++) {
                properties[`p${i}`] = { type: 'string' }
            }
            inputOf(entry).properties = properties
            delete inputOf(entry).required
        }))))).toEqual(['newer'])
    })

    test('duplicate ids and duplicate names make both holders corrupt', () => {
        const twin = changed((entry) => { entry.name = 'other' })
        expect(states(readScripts(config(golden(), twin)))).toEqual(['corrupt', 'corrupt'])
        const sameName = changed((entry) => { entry.id = 'bbbbbbbb' })
        expect(states(readScripts(config(golden(), sameName)))).toEqual(['corrupt', 'corrupt'])
    })

    test('a newer entry and an ok entry sharing a name: the ok one is corrupt, the newer one stays newer', () => {
        const newer = changed((entry) => { entry.id = 'bbbbbbbb'; entry.future = 1 })
        expect(states(readScripts(config(golden(), newer)))).toEqual(['corrupt', 'newer'])
    })

    test('a newer entry and an ok entry sharing an id: the ok one is corrupt with no script, the newer one stays newer', () => {
        const newer = changed((entry) => { entry.name = 'later'; entry.future = 1 })
        const read = readScripts(config(golden(), newer))
        expect(states(read)).toEqual(['corrupt', 'newer'])
        expect(read.entries[0].script).toBeUndefined()
    })

    test('a built-in tool name reads ok', () => {
        expect(states(readScripts(config(changed((entry) => { entry.name = 'list_files' }))))).toEqual(['ok'])
    })

    test('a bidi control in a name or in a parameter key reads corrupt', () => {
        expect(states(readScripts(config(changed((entry) => { entry.name = 'a\u202Eb' }))))).toEqual(['corrupt'])
        expect(states(readScripts(config(changed((entry) => {
            inputOf(entry).properties = { 'a\u202Eb': { type: 'string' } }
            delete inputOf(entry).required
        }))))).toEqual(['corrupt'])
    })

    test.each(['\u202E', '\u2028', '\u{E0041}', '\u00AD', '\uD800', '\uDC00', '\u0000'])('the character %j in source, description or a parameter description reads held', (char) => {
        const fields: ((entry: Obj) => void)[] = [
            (entry) => { entry.source = `return "${char}"` },
            (entry) => { entry.description = `Adds${char}` },
            (entry) => { propsOf(entry).a.description = `First${char}` },
        ]
        for (const apply of fields) {
            const read = readScripts(config(changed(apply)))
            expect(states(read)).toEqual(['held'])
            expect(read.entries[0].reason).toBe('characters')
            expect(read.entries[0].script).toBeDefined()
        }
    })

    test('tab, line feed, carriage return, emoji and Hangul are allowed', () => {
        for (const text of ['a\tb\r\nc', '\u{1F600}', '한글', '\u00A0', '\uFE0F']) {
            expect(forbiddenCharIn(text)).toBe(false)
        }
        expect(forbiddenCharIn('\u200B')).toBe(true)
        expect(forbiddenCharIn('\u200D')).toBe(true)
        expect(forbiddenCharIn('\u007F')).toBe(true)
        expect(forbiddenCharIn('\u0085')).toBe(true)
        expect(forbiddenCharIn('\uFEFF')).toBe(true)
    })

    test('malformed at and meta read ok', () => {
        expect(states(readScripts(config(changed((entry) => { entry.at = 'x'; entry.meta = 5 }))))).toEqual(['ok'])
    })

    test.each<[string, (entry: Obj) => void]>([
        ['parameter description: 5', (entry) => { propsOf(entry).a.description = 5 }],
        ['parameter description: undefined', (entry) => { propsOf(entry).a.description = undefined }],
        ['parameter description: null', (entry) => { propsOf(entry).a.description = null }],
        ['input: a string', (entry) => { entry.input = 'x' }],
        ['input: an array', (entry) => { entry.input = [] }],
        ['properties deleted', (entry) => { delete inputOf(entry).properties }],
        ['properties: an array', (entry) => { inputOf(entry).properties = [] }],
        ['properties: a string', (entry) => { inputOf(entry).properties = 'x' }],
        ['input type not object', (entry) => { inputOf(entry).type = 'array' }],
        ['a property that is not an object', (entry) => { propsOf(entry).a = 'x' as unknown as Obj }],
        ['a property type outside the four', (entry) => { propsOf(entry).a.type = 'object' }],
        ['a key outside the pattern', (entry) => { propsOf(entry)['1a'] = { type: 'string' } }],
        ['required not an array', (entry) => { inputOf(entry).required = 'a' }],
        ['required with a non-string', (entry) => { inputOf(entry).required = [1] }],
        ['required with a duplicate', (entry) => { inputOf(entry).required = ['a', 'a'] }],
        ['required naming a missing key', (entry) => { inputOf(entry).required = ['zz'] }],
        ['id not matching', (entry) => { entry.id = 'AAAAAAAA' }],
        ['name not matching', (entry) => { entry.name = 'a b' }],
        ['description not a string', (entry) => { entry.description = 5 }],
        ['source not a string', (entry) => { entry.source = null }],
    ])('corrupt structure with no script: %s', (_name, apply) => {
        const read = readScripts(config(changed(apply)))
        expect(states(read)).toEqual(['corrupt'])
        expect(read.entries[0].script).toBeUndefined()
    })

    test('a non-object entry reads corrupt', () => {
        expect(states(readScripts(config('x', null, 5)))).toEqual(['corrupt', 'corrupt', 'corrupt'])
    })

    test('an empty required array reads ok and is kept in the copy', () => {
        const read = readScripts(config(changed((entry) => { inputOf(entry).required = [] })))
        expect(states(read)).toEqual(['ok'])
        expect(read.entries[0].script!.input.required).toEqual([])
    })

    test('a property key __proto__ stays an own key of the copy and hashes like the stored shape', async () => {
        const entry = golden()
        entry.input = JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string"}}}')
        const read = readScripts(config(entry))
        expect(states(read)).toEqual(['ok'])
        const script = read.entries[0].script!
        expect(Object.hasOwn(script.input.properties, '__proto__')).toBe(true)
        expect(await scriptHash(script)).toBe(await scriptHash({ name: 'add_two', description: 'Adds two numbers.', input: entry.input as Script['input'], source: entry.source as string }))
    })

    test('the copy is assignable to the sandbox schema type', () => {
        const toSchema = (input: Script['input']): ScriptArgSchema => input
        expect(toSchema(readScripts(config(golden())).entries[0].script!.input).type).toBe('object')
    })
})

describe('the content hash', () => {
    const hashOf = async (change: (entry: Obj) => void = () => { }): Promise<string> => {
        const read = readScripts(config(changed(change)))
        return await scriptHash(read.entries[0].script!)
    }

    test('B5 the golden entry hashes to the pinned value, under the pinned tag', async () => {
        expect(SCRIPT_HASH_TAG).toBe('risu-script/1')
        expect(await hashOf()).toBe(GOLDEN_HASH)
    })

    test.each<[string, (entry: Obj) => void]>([
        ['name', (entry) => { entry.name = 'add_three' }],
        ['description', (entry) => { entry.description = 'Adds.' }],
        ['a parameter description', (entry) => { propsOf(entry).a.description = 'Second' }],
        ['a parameter type', (entry) => { propsOf(entry).b.type = 'integer' }],
        ['required', (entry) => { inputOf(entry).required = ['b', 'a'] }],
        ['source', (entry) => { entry.source = 'return 1' }],
    ])('changing the %s changes the hash', async (_name, apply) => {
        expect(await hashOf(apply)).not.toBe(GOLDEN_HASH)
    })

    test('id, at, meta and property key order do not change the hash', async () => {
        expect(await hashOf((entry) => { entry.id = 'bbbbbbbb'; entry.at = 5; entry.meta = { x: 1 } })).toBe(GOLDEN_HASH)
        expect(await hashOf((entry) => {
            inputOf(entry).properties = { b: { type: 'number' }, a: { description: 'First', type: 'number' } }
        })).toBe(GOLDEN_HASH)
    })
})

describe('the shared comparator of the hashed fields', () => {
    const scriptOf = (change: (entry: Obj) => void = () => { }): Script => readScripts(config(changed(change))).entries[0].script!

    test('a structural clone is equal to its original', () => {
        const script = scriptOf()
        expect(sameHashedFields(script, structuredClone(script))).toBe(true)
    })

    test.each<[string, (entry: Obj) => void]>([
        ['name', (entry) => { entry.name = 'add_three' }],
        ['description', (entry) => { entry.description = 'Adds.' }],
        ['source', (entry) => { entry.source = 'return 1' }],
        ['a parameter type', (entry) => { propsOf(entry).b.type = 'integer' }],
        ['a parameter description', (entry) => { propsOf(entry).a.description = 'Second' }],
        ['a required entry', (entry) => { inputOf(entry).required = ['a'] }],
    ])('a change to the %s makes the scripts differ', (_name, apply) => {
        expect(sameHashedFields(scriptOf(), scriptOf(apply))).toBe(false)
        expect(sameHashedFields(scriptOf(apply), scriptOf())).toBe(false)
    })

    test('the key order of the input does not matter, and id, at and meta are not compared', () => {
        const reordered = scriptOf((entry) => {
            inputOf(entry).properties = { b: { type: 'number' }, a: { description: 'First', type: 'number' } }
            entry.id = 'bbbbbbbb'
            entry.at = 5
            entry.meta = { x: 1 }
        })
        expect(sameHashedFields(scriptOf(), reordered)).toBe(true)
    })
})
