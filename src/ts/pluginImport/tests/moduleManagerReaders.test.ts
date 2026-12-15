// @vitest-environment node
/**
 * The pure readers of the module-manager import. Fixtures are synthetic and shaped like what the plugin stores: the
 * arguments are JSON strings as the plugin's argument setter writes them, and a hidden module is a full module object
 * minus its `enabled` key, from the producer's `const { enabled, ...rest } = module` partition. Feature acceptance for a
 * new module (the import fails before it exists); the mutants in the plan break one rule each.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
    MM_ARG_MAX_UNITS,
    MM_HIDDEN_MAX,
    findModuleManagerArgs,
    copyHiddenModule,
    readGlobalPresets,
    readHiddenModules,
    readModuleManagerFolders,
    readPersonaModules,
} from '../moduleManager'

afterEach(() => {
    vi.restoreAllMocks()
})

const A = (id: string, enabled: boolean, globalEnabled: boolean): { id: string, enabled: boolean, globalEnabled: boolean } => ({ id, enabled, globalEnabled })

const PRESETS = {
    active: 'Night',
    defaultMobile: 'Light',
    defaultDesktop: null,
    lastDeviceType: 'mobile',
    presets: {
        '기본': [A('m-a', true, true), A('m-b', true, false)],
        Light: [A('m-b', true, true), A('m-a', false, false), A('m-gone', true, true)],
        Night: { moduleStates: { 'm-a': { enabled: true, displayOrder: 0 }, 'm-b': { enabled: false, displayOrder: 100 }, 'm-c': { enabled: true, displayOrder: 200 } }, globalEnabledIds: ['m-a', 'm-b'] },
    },
}

const presetsOf = (value: unknown): { name: string, modules: string[] }[] => {
    const read = readGlobalPresets(value)
    if (typeof read === 'string') {
        throw new Error('not readable: ' + read)
    }
    return read.presets
}

describe('findModuleManagerArgs', () => {
    test('finds the first entry named module-manager and reads its two arguments', () => {
        const found = findModuleManagerArgs([
            { name: 'other', realArg: { global_presets: 'x' } },
            { name: 'module-manager', realArg: { global_presets: JSON.stringify(PRESETS), persona_modules: '' } },
            { name: 'module-manager', realArg: { global_presets: 'second' } },
        ])
        expect(found).toEqual({ globalPresets: JSON.stringify(PRESETS), personaModules: '' })
    })

    test('an inherited name or a non-list reads as no plugin and never throws', () => {
        expect(findModuleManagerArgs([Object.create({ name: 'module-manager', realArg: { global_presets: 'x' } })])).toBeNull()
        expect(findModuleManagerArgs(undefined)).toBeNull()
        expect(findModuleManagerArgs('module-manager')).toBeNull()
        const hostile = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('boom') } })
        expect(findModuleManagerArgs([hostile])).toBeNull()
    })

    test('an entry without arguments is found with empty values', () => {
        expect(findModuleManagerArgs([{ name: 'module-manager' }])).toEqual({ globalPresets: undefined, personaModules: undefined })
    })
})

describe('readGlobalPresets', () => {
    test('shape A keeps the ids enabled and globally enabled; shape B keeps globalEnabledIds minus disabled states (M1, M2)', () => {
        expect(presetsOf(JSON.stringify(PRESETS))).toEqual([
            { name: '기본', modules: ['m-a'] },
            { name: 'Light', modules: ['m-b', 'm-gone'] },
            { name: 'Night', modules: ['m-a'] },
        ])
    })

    test('an entry that is globally enabled but not enabled is left out of both shapes (M3)', () => {
        const value = { presets: { A: [A('x', false, true), A('y', true, true)], B: { moduleStates: { x: { enabled: false } }, globalEnabledIds: ['x', 'y'] } } }
        expect(presetsOf(value).map((entry) => entry.modules)).toEqual([['y'], ['y']])
    })

    test('a plain object reads like its JSON string; absent inputs are absent', () => {
        expect(presetsOf(PRESETS)).toEqual(presetsOf(JSON.stringify(PRESETS)))
        for (const value of ['', null, undefined]) {
            expect(readGlobalPresets(value)).toBe('absent')
        }
    })

    test('both defaults give defaults; one gives lone; null and absent give neither', () => {
        const read = (extra: Record<string, unknown>) => readGlobalPresets({ presets: { '기본': [A('a', true, true)] }, ...extra })
        expect(read({ defaultMobile: 'Light', defaultDesktop: '기본' })).toMatchObject({ defaults: { mobile: 'Light', desktop: '기본' }, lone: false })
        expect(read({ defaultMobile: 'Light', defaultDesktop: null })).toMatchObject({ defaults: null, lone: true })
        expect(read({ defaultDesktop: '기본' })).toMatchObject({ defaults: null, lone: true })
        expect(read({ defaultMobile: null })).toMatchObject({ defaults: null, lone: false })
        expect(read({})).toMatchObject({ defaults: null, lone: false })
    })

    test('a default name is normalised like a preset name', () => {
        expect(readGlobalPresets({ presets: { x: [A('a', true, true)] }, defaultMobile: ' Light ', defaultDesktop: 'Dark' })).toMatchObject({ defaults: { mobile: 'Light', desktop: 'Dark' } })
    })

    test('an array with no entries is skipped and counted, never imported (M46)', () => {
        const read = readGlobalPresets({ presets: { Empty: [], Full: [A('a', true, true)] } })
        expect(read).toMatchObject({ empty: 1, presets: [{ name: 'Full' }] })
    })

    test('a name that is empty, cut or only spaces is refused and counted', () => {
        const read = readGlobalPresets({ presets: { '   ': [A('a', true, true)], ['x'.repeat(51)]: [A('a', true, true)], Ok: [A('a', true, true)] } })
        expect(read).toMatchObject({ refusedName: 2, presets: [{ name: 'Ok' }] })
    })

    test('a preset in neither shape is counted unreadable and the others still read', () => {
        const read = readGlobalPresets({ presets: { Str: 'x', Num: 5, Obj: { a: 1 }, Ok: [A('a', true, true)] } })
        expect(read).toMatchObject({ unreadablePresets: 3, presets: [{ name: 'Ok' }] })
    })

    test('a __proto__ name reads as an ordinary name and pollutes nothing', () => {
        const read = readGlobalPresets('{"presets":{"__proto__":[{"id":"a","enabled":true,"globalEnabled":true}]}}')
        expect(read).toMatchObject({ presets: [{ name: '__proto__', modules: ['a'] }] })
        expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'id')).toBe(false)
    })

    test('refs are one to 1024 units, de-duplicated; a hostile entry is skipped', () => {
        const read = presetsOf({ presets: { X: [A('a', true, true), A('a', true, true), A('', true, true), A('z'.repeat(1025), true, true), 5, null, { id: 7, enabled: true, globalEnabled: true }] } })
        expect(read).toEqual([{ name: 'X', modules: ['a'] }])
    })

    test('an unreadable argument never throws: bad JSON, a number, a missing presets object, a throwing getter', () => {
        expect(readGlobalPresets('{')).toBe('unreadable')
        expect(readGlobalPresets(5)).toBe('unreadable')
        expect(readGlobalPresets('[]')).toBe('unreadable')
        expect(readGlobalPresets({ presets: [] })).toBe('unreadable')
        expect(readGlobalPresets({})).toBe('unreadable')
        expect(readGlobalPresets({ get presets(): unknown { throw new Error('boom') } })).toBe('unreadable')
    })

    test('a string over the size cap is never parsed (M29)', () => {
        const parse = vi.spyOn(JSON, 'parse')
        expect(readGlobalPresets('x'.repeat(MM_ARG_MAX_UNITS + 1))).toBe('unreadable')
        expect(parse).not.toHaveBeenCalled()
    })

    test('the read caps hold: 1001 presets read 1000; a preset over 20000 entries is unreadable', () => {
        const many: Record<string, unknown> = {}
        for (let at = 0; at < 1001; at++) {
            many['p' + at] = [A('a', true, true)]
        }
        const read = readGlobalPresets({ presets: many })
        expect(typeof read === 'string' ? 0 : read.presets.length).toBe(1000)
        expect(read).toMatchObject({ truncated: true })
        const big = Array.from({ length: 20001 }, (_unused, at) => A('m' + at, true, true))
        expect(readGlobalPresets({ presets: { Big: big } })).toMatchObject({ unreadablePresets: 1, presets: [] })
    })

    test('the read does not write through the source', () => {
        const source = JSON.parse(JSON.stringify(PRESETS))
        const before = JSON.stringify(source)
        const read = readGlobalPresets(source)
        if (typeof read !== 'string') {
            read.presets[0].modules.push('mutated')
        }
        expect(JSON.stringify(source)).toBe(before)
    })
})

describe('readPersonaModules', () => {
    test('reads persona id to refs from the string argument; empty is absent', () => {
        const arg = JSON.stringify({ 'persona-uuid-1': ['m-a', 'm-b'], 'persona-uuid-2': ['m-b'], 'persona-deleted': ['m-a'] })
        expect(readPersonaModules(arg)).toMatchObject({
            sets: [
                { persona: 'persona-uuid-1', modules: ['m-a', 'm-b'] },
                { persona: 'persona-uuid-2', modules: ['m-b'] },
                { persona: 'persona-deleted', modules: ['m-a'] },
            ],
        })
        expect(readPersonaModules('')).toBe('absent')
        expect(readPersonaModules(undefined)).toBe('absent')
    })

    test('a non-array value is counted; refs are cleaned; an empty list is skipped', () => {
        const read = readPersonaModules({ a: 'm', b: ['x', 'x', '', 5], c: [], d: { 0: 'x' } })
        expect(read).toMatchObject({ sets: [{ persona: 'b', modules: ['x'] }], notArray: 2 })
    })

    test('hostile values never throw and an over-cap string is never parsed (M29)', () => {
        const parse = vi.spyOn(JSON, 'parse')
        expect(readPersonaModules('y'.repeat(MM_ARG_MAX_UNITS + 1))).toBe('unreadable')
        expect(parse).not.toHaveBeenCalled()
        expect(readPersonaModules('[1]')).toBe('unreadable')
        expect(readPersonaModules(new Proxy({}, { ownKeys() { throw new Error('boom') } }))).toBe('unreadable')
        expect(readPersonaModules('{"__proto__":["m"]}')).toMatchObject({ sets: [{ persona: '__proto__', modules: ['m'] }] })
    })

    test('a persona id outside 1 to 1024 units is counted, not read', () => {
        expect(readPersonaModules({ ['p'.repeat(1025)]: ['m'], ok: ['m'] })).toMatchObject({ sets: [{ persona: 'ok' }], notArray: 1 })
    })
})

describe('readHiddenModules and copyHiddenModule', () => {
    const full = (id: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
        id, name: 'Name ' + id, description: '', enabled: false, displayOrder: 300,
        lorebook: [{ key: 'k', comment: 'c', content: 'x', _id: 'lorebook_lm1_ab12cd' }], regex: [], trigger: [], ...extra,
    })
    // The producer's partition: the stored hidden element is the module minus `enabled`.
    const hiddenOf = (module: Record<string, unknown>): Record<string, unknown> => {
        const { enabled: _enabled, ...rest } = module
        return rest
    }

    test('reads the list; the first element per id wins; the copy has no enabled key and is independent (M11, M17)', () => {
        const first = hiddenOf(full('m-hidden'))
        const storage = { __mm_disabledModules__: [first, hiddenOf(full('m-hidden', { name: 'second' })), hiddenOf(full('m-hidden-ll', { lowLevelAccess: true, namespace: 'ns-ll' }))], personaInjectedToChar: { c: ['m-a'] } }
        const before = JSON.stringify(storage)
        const read = readHiddenModules(storage)
        if (typeof read === 'string') {
            throw new Error('unreadable')
        }
        expect(read.modules.map((one) => [one.id, one.name, one.namespace, one.lowLevelAccess])).toEqual([
            ['m-hidden', 'Name m-hidden', undefined, false],
            ['m-hidden-ll', 'Name m-hidden-ll', 'ns-ll', true],
        ])
        const copied = copyHiddenModule(read.modules[0])
        expect(copied).not.toBeNull()
        expect(Object.hasOwn(copied!.body, 'enabled')).toBe(false)
        expect(copied!.body).toEqual(first)
        expect(copied!.body).not.toBe(first)
        expect(copied!.body.lorebook).not.toBe(first.lorebook)
        ;(copied!.body.lorebook as { key: string }[])[0].key = 'changed'
        expect(JSON.stringify(storage)).toBe(before)
    })

    test('a hostile enabled key is removed from the copy', () => {
        const read = readHiddenModules({ __mm_disabledModules__: [full('a', { enabled: true })] })
        if (typeof read === 'string') {
            throw new Error('unreadable')
        }
        expect(copyHiddenModule(read.modules[0])!.body).not.toHaveProperty('enabled')
    })

    test('the reader itself copies no body (E4)', () => {
        const stringify = vi.spyOn(JSON, 'stringify')
        readHiddenModules({ __mm_disabledModules__: [hiddenOf(full('a')), hiddenOf(full('b'))] })
        expect(stringify).not.toHaveBeenCalled()
    })

    test('absent and unreadable: the key missing or null is absent, a non-array is unreadable', () => {
        expect(readHiddenModules({})).toBe('absent')
        expect(readHiddenModules(undefined)).toBe('absent')
        expect(readHiddenModules({ __mm_disabledModules__: null })).toBe('absent')
        expect(readHiddenModules({ __mm_disabledModules__: {} })).toBe('unreadable')
        expect(readHiddenModules({ __mm_disabledModules__: 'x' })).toBe('unreadable')
    })

    test('each refused element is counted and the rest still read', () => {
        const stubbed = { ...hiddenOf(full('stub')), 'moduleStub': 1 }
        const list = [
            5, null, [], 'x',
            stubbed,
            hiddenOf(full('')),
            hiddenOf(full('z'.repeat(1025))),
            hiddenOf(full('noname', { name: 7 })),
            hiddenOf(full('ok')),
        ]
        const read = readHiddenModules({ __mm_disabledModules__: list })
        expect(read).toMatchObject({ refused: 8, modules: [{ id: 'ok' }] })
    })

    test('a copy that fails reads as null: a getter that throws, a BigInt, a cycle', () => {
        const getter = hiddenOf(full('g'))
        Object.defineProperty(getter, 'boom', { enumerable: true, get() { throw new Error('boom') } })
        const big = hiddenOf(full('b', { n: BigInt(1) }))
        const cyc = hiddenOf(full('c'))
        cyc.self = cyc
        const read = readHiddenModules({ __mm_disabledModules__: [getter, big, cyc, hiddenOf(full('ok'))] })
        if (typeof read === 'string') {
            throw new Error('unreadable')
        }
        expect(read.modules.map((one) => [one.id, copyHiddenModule(one) !== null])).toEqual([['g', false], ['b', false], ['c', false], ['ok', true]])
    })

    test('elements over the cap are counted tooMany (new rule)', () => {
        const list = Array.from({ length: MM_HIDDEN_MAX + 3 }, (_unused, at) => hiddenOf(full('m' + at)))
        const read = readHiddenModules({ __mm_disabledModules__: list })
        expect(typeof read === 'string' ? 0 : read.modules.length).toBe(MM_HIDDEN_MAX)
        expect(read).toMatchObject({ tooMany: 3 })
    })

    test('an accessor is not a data property: it reads as absent and is never invoked; a proxy that throws is unreadable', () => {
        expect(readHiddenModules({ get __mm_disabledModules__(): unknown { throw new Error('boom') } })).toBe('absent')
        const hostile = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('boom') } })
        expect(readHiddenModules(hostile)).toBe('unreadable')
    })
})

describe('readModuleManagerFolders', () => {
    const body = (folders: unknown, mapping: unknown): { __mmAssetFolders__: unknown } => ({ __mmAssetFolders__: { _folders: folders, _mapping: mapping } })

    test('reads the producer example: nested names, leaf Orphan / Deep, members by mapping (M18, M19)', () => {
        const read = readModuleManagerFolders(body(
            [{ id: 'f_lm1a', name: 'Scenes', order: 0 }, { id: 'f_lm1b', name: 'Scenes/Night', order: 1 }, { id: 'f_lm1c', name: 'Orphan/Deep', order: 2 }],
            { bg1: 'f_lm1b', bg2: 'f_lm1a', bg3: 'f_dead' },
        ))
        expect(read).toEqual([
            { name: 'Scenes', members: ['bg2'] },
            { name: 'Scenes / Night', members: ['bg1'] },
            { name: 'Orphan / Deep', members: [] },
        ])
    })

    test('an orphan mapping value creates no folder (M20)', () => {
        expect(readModuleManagerFolders(body([], { bg1: 'f_dead' }))).toEqual([])
    })

    test('an empty folder that has a child is not emitted; a leaf is (new rule)', () => {
        const read = readModuleManagerFolders(body(
            [{ id: 'a', name: 'A', order: 0 }, { id: 'ab', name: 'A/B', order: 1 }, { id: 'c', name: 'C', order: 2 }],
            {},
        ))
        expect(read).toEqual([{ name: 'A / B', members: [] }, { name: 'C', members: [] }])
    })

    test('a folder with members is emitted even when it has a child', () => {
        const read = readModuleManagerFolders(body([{ id: 'a', name: 'A', order: 0 }, { id: 'ab', name: 'A/B', order: 1 }], { x: 'a' }))
        expect(read).toEqual([{ name: 'A', members: ['x'] }, { name: 'A / B', members: [] }])
    })

    test('a name is split on slash, trimmed and joined; an all-slash name has nothing left and stays empty', () => {
        const read = readModuleManagerFolders(body([{ id: 'a', name: '/A//B/', order: 0 }, { id: 'b', name: ' / / ', order: 1 }, { id: 'c', name: ' X /  Y ', order: 2 }], {}))
        expect(read).toEqual([{ name: 'A / B', members: [] }, { name: '', members: [] }, { name: 'X / Y', members: [] }])
    })

    test('the first folder per id wins, entries without id or name are dropped, the order is stable by order', () => {
        const read = readModuleManagerFolders(body(
            [{ id: 'a', name: 'Late', order: 5 }, { id: 'a', name: 'Dup', order: 0 }, { id: 'b', name: 'Tie1', order: 1 }, { id: 'c', name: 'Tie2', order: 1 }, { name: 'NoId', order: 0 }, { id: 'd', order: 0 }, null, { id: 'e', name: 'Zero' }],
            {},
        ))
        expect(read).toEqual([{ name: 'Zero', members: [] }, { name: 'Tie1', members: [] }, { name: 'Tie2', members: [] }, { name: 'Late', members: [] }])
    })

    test('a non-array _folders reads as none and a non-object _mapping as none', () => {
        expect(readModuleManagerFolders(body('x', 5))).toEqual([])
        expect(readModuleManagerFolders(body([{ id: 'a', name: 'A', order: 0 }], [1]))).toEqual([{ name: 'A', members: [] }])
    })

    test('absent when the key is missing or null; unreadable when it is not an object or over the cap', () => {
        expect(readModuleManagerFolders({})).toBe('absent')
        expect(readModuleManagerFolders({ __mmAssetFolders__: null })).toBe('absent')
        expect(readModuleManagerFolders({ __mmAssetFolders__: 'x' })).toBe('unreadable')
        expect(readModuleManagerFolders({ __mmAssetFolders__: [] })).toBe('unreadable')
        const folders = Array.from({ length: 5001 }, (_unused, at) => ({ id: 'f' + at, name: 'F' + at, order: at }))
        expect(readModuleManagerFolders(body(folders, {}))).toBe('unreadable')
    })

    test('a throwing getter never throws; a __proto__ asset name is an ordinary member', () => {
        expect(readModuleManagerFolders({ get __mmAssetFolders__(): unknown { throw new Error('boom') } })).toBe('absent')
        expect(readModuleManagerFolders(new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('boom') } }))).toBe('unreadable')
        const proto = JSON.parse('{"__mmAssetFolders__":{"_folders":[{"id":"a","name":"A","order":0}],"_mapping":{"__proto__":"a"}}}')
        expect(readModuleManagerFolders(proto)).toEqual([{ name: 'A', members: ['__proto__'] }])
    })

    test('the read does not write through the source', () => {
        const source = body([{ id: 'a', name: 'A/B', order: 0 }], { x: 'a' })
        const before = JSON.stringify(source)
        readModuleManagerFolders(source)
        expect(JSON.stringify(source)).toBe(before)
    })
})
