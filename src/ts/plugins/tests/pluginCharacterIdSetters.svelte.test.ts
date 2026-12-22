/**
 * A plugin's write to the character list is refused when it would leave the
 * page with something that cannot be saved: `characters` or `modules` that is
 * not a list, an entry that is not a character, or an id that cannot be saved
 * (the fork's difference from upstream; see `plugins.md`).
 *
 * Drives the REAL V2 setters (`src/ts/plugins/plugins.svelte.ts`, through the
 * `getDatabase()` wrapper they hand out) over a real reactive `DBState.db`;
 * every other module `plugins.svelte.ts` imports is mocked so it loads. The
 * rejected writes use detached objects, so a refusal is the only thing that
 * keeps the page's list unchanged.
 *
 * Title labels: (R) marks a reproducer that fails against setters with no
 * check; (G) marks a guard that passes with or without it.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'

//#region module mocks

const memStore = new Map<string, unknown>()

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => memStore.get(key) ?? null),
            setItem: vi.fn(async (key: string, value: unknown) => {
                memStore.set(key, value)
            }),
            removeItem: vi.fn(async (key: string) => {
                memStore.delete(key)
            }),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('../../platform'))

vi.mock(import('../../storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(),
    getDatabase: vi.fn(() => (globalThis as unknown as { __testDB: Database }).__testDB),
    setDatabase: vi.fn((db: Database) => {
        ;(globalThis as unknown as { __testDB: Database }).__testDB = db
        const state = (globalThis as unknown as { __testDBState: { db: Database } }).__testDBState
        state.db = db
    }),
    setDatabaseLite: vi.fn(),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('../../storage/database.svelte'))

vi.mock(import('../../alert'), () => ({
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertPluginConfirm: vi.fn(async () => true),
    alertToast: vi.fn(),
    doingAlert: vi.fn(() => false),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../util'), () => ({
    selectSingleFile: vi.fn(),
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../util'))

vi.mock(import('../../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    readImage: vi.fn(),
    saveAsset: vi.fn(),
    toGetter: vi.fn((obj: unknown) => obj),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    ;(globalThis as unknown as { __testDBState: { db: Database } }).__testDBState = state
    return {
        DBState: state,
        hotReloading: writable(false),
        selectedCharID: writable(-1),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../pluginSafeClass'), () => ({
    SafeDocument: class {},
    SafeIdbFactory: class {},
    SafeLocalStorage: class {
        getItem = vi.fn()
        setItem = vi.fn()
        removeItem = vi.fn()
        clear = vi.fn()
        key = vi.fn()
        keys = vi.fn()
    },
}) as unknown as typeof import('../pluginSafeClass'))

vi.mock(import('../apiV3/v3.svelte'), () => ({
    loadV3Plugins: vi.fn(async () => {}),
}) as unknown as typeof import('../apiV3/v3.svelte'))

vi.mock(import('../apiV3/transpiler'), () => ({
    pluginCodeTranspiler: vi.fn((code: string) => code),
}) as unknown as typeof import('../apiV3/transpiler'))

//#endregion

import { getV2PluginAPIs } from '../plugins.svelte'
import { DBState, selectedCharID } from '../../stores.svelte'
import { resetIdlessCopyNoticeForTest } from '../idlessCopyNotice'
import { checkCharOrder } from '../../globalApi.svelte'

// An id-less write over an existing character arms the notice's real flush timer; it must not outlive its test.
afterEach(() => {
    resetIdlessCopyNoticeForTest()
})

type Entry = Record<string, unknown>

function installDb(extra: Entry[] = []): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characterOrder: [],
        characters: [
            { chaId: 'a', name: 'A', type: 'character', chats: [] },
            { chaId: 'b', name: 'B', type: 'character', chats: [] },
            ...extra,
        ],
    } as unknown as Database
    ;(globalThis as unknown as { __testDB: Database }).__testDB = DBState.db
    selectedCharID.set(0)
}

const live = () => DBState.db.characters as unknown as Entry[]
const liveIds = () => live().map((c) => c.chaId)

const api = () => getV2PluginAPIs()

beforeEach(() => {
    installDb()
})

describe('malformed whole-database writes are refused (S11)', () => {
    const SHAPES: Array<[string, () => Entry]> = [
        ['characters that is not a list', () => ({ characters: {} })],
        ['characters that is a string', () => ({ characters: 'text' })],
        ['an entry that is a number', () => ({ characters: [{ chaId: 'a' }, 5] })],
        ['an entry that is null', () => ({ characters: [{ chaId: 'a' }, null] })],
        ['an entry that is a list', () => ({ characters: [[]] })],
        ['an id that is a block name', () => ({ characters: [{ chaId: 'a' }, { chaId: 'preset' }] })],
        ['an id of 300 characters', () => ({ characters: [{ chaId: 'x'.repeat(300) }] })],
        ['an id that is a Symbol', () => ({ characters: [{ chaId: Symbol('id') }] })],
        ['an id that is an object', () => ({ characters: [{ chaId: {} }] })],
        ['modules that is not a list', () => ({ modules: {} })],
    ]

    test.each(SHAPES)('(R) setDatabase rejects %s and leaves the page as it was', async (_label, shape) => {
        await expect(api().setDatabase(shape())).rejects.toThrow()
        expect(liveIds()).toEqual(['a', 'b'])
        expect(Array.isArray(DBState.db.modules)).toBe(true)
    })

    test.each(SHAPES)('(R) setDatabaseLite rejects %s with a rejected promise and leaves the page as it was', async (_label, shape) => {
        const result = api().setDatabaseLite(shape())
        await expect(Promise.resolve(result)).rejects.toThrow()
        expect(liveIds()).toEqual(['a', 'b'])
        expect(Array.isArray(DBState.db.modules)).toBe(true)
    })

    test('(R) assigning characters or modules through the wrapper is refused', () => {
        const wrapper = api().getDatabase() as unknown as Entry
        expect(() => { wrapper.characters = 5 }).toThrow()
        expect(() => { wrapper.characters = [3] }).toThrow()
        expect(() => { wrapper.characters = [{ chaId: 'config' }] }).toThrow()
        expect(() => { wrapper.modules = {} }).toThrow()
        expect(liveIds()).toEqual(['a', 'b'])
    })

    test('(R) T2-12 assigning a list that holds a light entry through the wrapper is refused, though the entry is valid', () => {
        const wrapper = api().getDatabase() as unknown as Entry
        const light = { lightEntry: true, chaId: 'a', name: 'A', type: 'character', creatorNotes: '', chatCount: 0, archived: false }
        expect(() => { wrapper.characters = [light] }).toThrow(/setDatabase/)
        expect(liveIds()).toEqual(['a', 'b'])
        expect(live()[0].lightEntry).toBeUndefined()
    })

    test('(R) setChar rejects an object that is not a character and an id that cannot be saved', () => {
        expect(() => api().setChar(5)).toThrow()
        expect(() => api().setChar({ chaId: 'preset', name: 'bad', type: 'character', chats: [] })).toThrow()
        expect(() => api().setChar({ chaId: Symbol('id'), name: 'bad', type: 'character', chats: [] })).toThrow()
        expect(liveIds()).toEqual(['a', 'b'])
    })
})

describe('a character whose chats or messages the save codec refuses is refused (SA1)', () => {
    const goodChat = () => ({ id: 'c1', name: 'c', note: '', localLore: [], message: [{ role: 'user', data: 'x', time: 1 }] })
    const character = (chats: unknown): Entry => ({ chaId: 'a', name: 'A edited', type: 'character', chats })
    const BAD: Array<[string, () => Entry]> = [
        ['chats that is an object', () => character({})],
        ['a chat slot that is null', () => character([goodChat(), null])],
        ['message that is an object', () => character([{ ...goodChat(), message: {} }])],
        ['a message slot that is a string', () => character([{ ...goodChat(), message: ['x'] }])],
    ]
    const unchanged = () => {
        expect(liveIds()).toEqual(['a', 'b'])
        expect(live()[0].name).toBe('A')
        expect(live()[0].chats).toEqual([])
    }

    test.each(BAD)('(R) setDatabase rejects %s and leaves the page as it was', async (_label, make) => {
        await expect(api().setDatabase({ characters: [make(), { ...live()[1] }] })).rejects.toThrow()
        unchanged()
    })

    test.each(BAD)('(R) setDatabaseLite rejects %s and leaves the page as it was', async (_label, make) => {
        await expect(Promise.resolve(api().setDatabaseLite({ characters: [make(), { ...live()[1] }] }))).rejects.toThrow()
        unchanged()
    })

    test.each(BAD)('(R) assigning characters with %s through the wrapper is refused', (_label, make) => {
        const wrapper = api().getDatabase() as unknown as Entry
        expect(() => { wrapper.characters = [make(), { ...live()[1] }] }).toThrow()
        unchanged()
    })

    test.each(BAD)('(R) setChar rejects %s and leaves the page as it was', (_label, make) => {
        expect(() => api().setChar(make())).toThrow()
        unchanged()
    })

    test('(G) chats absent, null, empty, and a chat with message absent, null or empty are accepted', async () => {
        for (const chats of [undefined, null, [], [{ id: 'c1', name: 'c' }], [{ id: 'c1', message: null }], [{ id: 'c1', message: [] }], [goodChat()]]) {
            expect(() => api().setChar(character(chats))).not.toThrow()
            await expect(api().setDatabase({ characters: [character(chats), { ...live()[1] }] })).resolves.toBeUndefined()
        }
    })
})

describe('while a character holds a chats shape the save codec refuses (N4, MC-15264)', () => {
    const brokenA = (extra: Entry = {}): Entry => ({ chaId: 'a', name: 'A', type: 'character', chats: {}, ...extra })

    beforeEach(() => {
        // Set through the nested path, as a plugin reaches it: the page now holds a broken `a` and a well-formed `b`.
        ;(DBState.db.characters[0] as unknown as Entry).chats = {}
        selectedCharID.set(0)
    })

    test('(R) N4-R1 the round trip of the wrapper through setDatabase and setDatabaseLite is accepted', async () => {
        await expect(api().setDatabase(api().getDatabase())).resolves.toBeUndefined()
        await expect(Promise.resolve(api().setDatabaseLite(api().getDatabase()))).resolves.toBeUndefined()
        expect(liveIds()).toEqual(['a', 'b'])
    })

    test('(R) N4-R2 a snapshot round trip is accepted', async () => {
        const snapshot = $state.snapshot(DBState.db) as Database
        await expect(api().setDatabase(snapshot)).resolves.toBeUndefined()
        await expect(Promise.resolve(api().setDatabaseLite(snapshot))).resolves.toBeUndefined()
        expect(liveIds()).toEqual(['a', 'b'])
    })

    test('(R) N4-R3 setChar of a copy of the broken character is written', () => {
        api().setChar(brokenA({ name: 'A edited' }))
        expect(live()[0].name).toBe('A edited')
    })

    test('(G) N4-R4 a list that adds a second holder of the id is refused and the page is unchanged', async () => {
        const snapshot = $state.snapshot(DBState.db.characters) as unknown as Entry[]
        await expect(api().setDatabase({ characters: [snapshot[0], brokenA(), snapshot[1]] })).rejects.toThrow(/chats/)
        await expect(api().setDatabase({ characters: [snapshot[0], { ...snapshot[0], chats: [] }, snapshot[1]] })).rejects.toThrow()
        expect(liveIds()).toEqual(['a', 'b'])
    })

    test('(G) N4-G1 a broken character with a new id, or the well-formed id of the page, is refused', async () => {
        const snapshot = $state.snapshot(DBState.db.characters) as unknown as Entry[]
        await expect(api().setDatabase({ characters: [snapshot[0], snapshot[1], { chaId: 'c', name: 'C', type: 'character', chats: {} }] })).rejects.toThrow(/chats/)
        await expect(api().setDatabase({ characters: [snapshot[0], { ...snapshot[1], chats: {} }] })).rejects.toThrow(/chats/)
        expect(liveIds()).toEqual(['a', 'b'])
    })

    test('(G) setChar of a broken character over a well-formed slot is refused', () => {
        selectedCharID.set(1)
        expect(() => api().setChar({ chaId: 'b', name: 'B', type: 'character', chats: {} })).toThrow(/chats/)
        expect(live()[1].chats).toEqual([])
    })
})

describe('well-formed writes behave as before (G)', () => {
    test('(G) a list with a new well-formed character is written', async () => {
        await api().setDatabase({ characters: [...live().map((c) => ({ ...c })), { chaId: 'c', name: 'C', type: 'character', chats: [] }] })
        expect(liveIds()).toEqual(['a', 'b', 'c'])
    })

    test('(G) an entry with no id is written and given one', async () => {
        await api().setDatabase({ characters: [{ name: 'No id', type: 'character', chats: [] }] })
        expect(typeof live()[0].chaId).toBe('string')
        expect(live()[0].chaId).not.toBe('')
    })

    test('(G) a numeric id and a name that Object.prototype also has are accepted', async () => {
        await api().setDatabase({ characters: [{ chaId: 7, name: 'Seven', type: 'character', chats: [] }, { chaId: 'constructor', name: 'C', type: 'character', chats: [] }] })
        expect(liveIds()).toEqual([7, 'constructor'])
    })

    test('(G) setChar replaces the selected character', () => {
        api().setChar({ chaId: 'a', name: 'A edited', type: 'character', chats: [] })
        expect(live()[0].name).toBe('A edited')
    })

    test('(G) the round trip of the wrapper itself is accepted', async () => {
        await expect(api().setDatabase(api().getDatabase())).resolves.toBeUndefined()
        expect(liveIds()).toEqual(['a', 'b'])
    })
})

describe('while a character holds an id that cannot be saved (S20)', () => {
    beforeEach(() => {
        live()[1].chaId = 'config'
    })

    test('(G) the round trip still works: the id is already on the page', async () => {
        const snapshot = $state.snapshot(DBState.db) as Database
        await expect(api().setDatabase(snapshot)).resolves.toBeUndefined()
        await expect(Promise.resolve(api().setDatabaseLite(snapshot))).resolves.toBeUndefined()
        await expect(api().setDatabase(api().getDatabase())).resolves.toBeUndefined()
        expect(liveIds()).toEqual(['a', 'config'])
    })

    test('(G) setChar of the selected character that carries the held id back is accepted', () => {
        selectedCharID.set(1)
        expect(() => api().setChar({ chaId: 'config', name: 'B edited', type: 'character', chats: [] })).not.toThrow()
        expect(live()[1].name).toBe('B edited')
    })

    test('(R) a write that adds another holder of the same id is refused', async () => {
        const snapshot = $state.snapshot(DBState.db.characters) as unknown as Entry[]
        await expect(api().setDatabase({ characters: [...snapshot, { chaId: 'config', name: 'second', type: 'character', chats: [] }] })).rejects.toThrow()
        expect(live()).toHaveLength(2)
    })

    test('(R) setChar cannot move the held id onto another slot', () => {
        selectedCharID.set(0)
        expect(() => api().setChar({ chaId: 'config', name: 'A renamed', type: 'character', chats: [] })).toThrow(/cannot be saved/)
        expect(live()[0].chaId).toBe('a')
    })

    test('(R) a different id that cannot be saved is still refused', async () => {
        const snapshot = $state.snapshot(DBState.db.characters) as unknown as Entry[]
        await expect(api().setDatabase({ characters: [snapshot[0], { ...snapshot[1], chaId: 'preset' }] })).rejects.toThrow()
        expect(liveIds()).toEqual(['a', 'config'])
    })
})

describe('setChar writes only the selected character, and only when one is selected', () => {
    const names = () => live().map((c) => c.name)

    test('(R) a character whose id is not the selected one is refused when the selection changed', () => {
        selectedCharID.set(1)
        expect(() => api().setChar({ chaId: 'a', name: 'A edited', type: 'character', chats: [] })).toThrow(/not the selected character/i)
        expect(liveIds()).toEqual(['a', 'b'])
        expect(names()).toEqual(['A', 'B'])
    })

    test('(R) nothing selected is refused and adds no slot or key', () => {
        selectedCharID.set(-1)
        const payload: Entry = { name: 'C', type: 'character', chats: [] }
        expect(() => api().setChar(payload)).toThrow(/no character is selected/i)
        expect(Object.keys(DBState.db.characters)).toEqual(['0', '1'])
        expect(payload.chaId).toBeUndefined()
        expect(liveIds()).toEqual(['a', 'b'])
    })

    test.each([[2], [5]])('(R) a selection at index %i past the end of the list is refused and adds no slot', (index) => {
        selectedCharID.set(index)
        expect(() => api().setChar({ chaId: 'c', name: 'C', type: 'character', chats: [] })).toThrow(/no character is selected/i)
        expect(live()).toHaveLength(2)
        expect(Object.keys(DBState.db.characters)).toEqual(['0', '1'])
    })

    test('(R) a selected slot that is not a character entry is refused', () => {
        ;(DBState.db.characters as unknown as unknown[])[1] = 5
        selectedCharID.set(1)
        expect(() => api().setChar({ chaId: 'b', name: 'B edited', type: 'character', chats: [] })).toThrow(/no character is selected/i)
        expect((DBState.db.characters as unknown as unknown[])[1]).toBe(5)
    })

    test('(G) a character with no id is written into the selected slot and given one', () => {
        selectedCharID.set(1)
        api().setChar({ name: 'B no id', type: 'character', chats: [] })
        expect(live()[1].name).toBe('B no id')
        expect(typeof live()[1].chaId).toBe('string')
        expect(live()[1].chaId).not.toBe('')
        expect(liveIds()[0]).toBe('a')
    })

    test('(R) NEW-charorder: a character with no id takes the place of the replaced one in the order under its new id', () => {
        DBState.db.characterOrder = ['a', { id: 'f', name: 'F', color: '', data: ['b'] }]
        selectedCharID.set(1)
        api().setChar({ name: 'B no id', type: 'character', chats: [] })
        const given = live()[1].chaId
        expect($state.snapshot(DBState.db.characterOrder)).toEqual(['a', { id: 'f', name: 'F', color: '', data: [given] }])
        expect(checkCharOrder).toHaveBeenCalled()
    })

    test('(G) NEW-charorder: the same id given back as a number leaves the order as it was and asks no repair', () => {
        live()[0].chaId = '7'
        DBState.db.characterOrder = ['7', 'b']
        vi.mocked(checkCharOrder).mockClear()
        selectedCharID.set(0)
        api().setChar({ chaId: 7, name: 'Seven edited', type: 'character', chats: [] })
        expect($state.snapshot(DBState.db.characterOrder)).toEqual(['7', 'b'])
        expect(checkCharOrder).not.toHaveBeenCalled()
    })

    test('(R) the same id as number and as text is the same character; another number is refused', () => {
        live()[0].chaId = '7'
        selectedCharID.set(0)
        expect(() => api().setChar({ chaId: 7, name: 'Seven edited', type: 'character', chats: [] })).not.toThrow()
        expect(live()[0].name).toBe('Seven edited')
        expect(() => api().setChar({ chaId: 8, name: 'Eight', type: 'character', chats: [] })).toThrow(/not the selected character/i)
        expect(live()[0].name).toBe('Seven edited')
        expect(live()[0].chaId).toBe(7)
    })

    test('(G) a selected slot with no id of its own accepts any id', () => {
        delete live()[0].chaId
        selectedCharID.set(0)
        expect(() => api().setChar({ chaId: 'z', name: 'Z', type: 'character', chats: [] })).not.toThrow()
        expect(live()[0].chaId).toBe('z')
    })
})

describe('a plugin write to characters keeps the live retained field', () => {
    const KEY = 'risutanium_asset_retained'
    const LIVE = [['x', 'assets/K.png'], ['y', 'assets/Y.png']]
    const STALE = [['x', 'assets/K.png']]
    const FOREIGN = [['z', 'assets/Z.png']]
    const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown
    const keyAt = (index: number) => plain(live()[index][KEY])
    /** The character as a plugin holds it: a copy taken at read time. */
    const copy = (chaId: string, extra: Entry = {}): Entry => ({ chaId, name: chaId.toUpperCase(), type: 'character', chats: [], ...extra })

    beforeEach(() => {
        live()[0][KEY] = structuredClone(LIVE)
    })

    describe.each(['setDatabase', 'setDatabaseLite'] as const)('%s', (setter) => {
        const write = async (characters: Entry[]) => { await Promise.resolve(api()[setter]({ characters })) }

        test('a copy that lacks the field, at the same index, takes the live value', async () => {
            await write([copy('a'), copy('b')])
            expect(keyAt(0)).toEqual(LIVE)
        })

        test('a reordered list with unique ids carries the field to the character it continues', async () => {
            await write([copy('b'), copy('a')])
            expect(liveIds()).toEqual(['b', 'a'])
            expect(keyAt(1)).toEqual(LIVE)
            expect(Object.hasOwn(live()[0], KEY)).toBe(false)
        })

        test('a stale copy loses to the live value', async () => {
            await write([copy('a', { [KEY]: structuredClone(STALE) }), copy('b')])
            expect(keyAt(0)).toEqual(LIVE)
        })

        test('a live character without the field leaves the written character without one', async () => {
            await write([copy('a'), copy('b', { [KEY]: structuredClone(FOREIGN) })])
            expect(Object.hasOwn(live()[1], KEY)).toBe(false)
        })

        test('a new id keeps the value it holds, or none', async () => {
            await write([copy('a'), copy('b'), copy('c', { [KEY]: structuredClone(FOREIGN) }), copy('d')])
            expect(keyAt(2)).toEqual(FOREIGN)
            expect(Object.hasOwn(live()[3], KEY)).toBe(false)
        })

        test('an id held twice at other indices is unmatched, so each copy keeps its own value', async () => {
            await write([copy('b'), copy('a', { [KEY]: structuredClone(STALE) }), copy('a', { [KEY]: structuredClone(FOREIGN) })])
            expect(keyAt(1)).toEqual(STALE)
            expect(keyAt(2)).toEqual(FOREIGN)
        })

        test('a light entry is untouched by the carry, and its live holder keeps the live value after the swap', async () => {
            const light = { lightEntry: true, chaId: 'a', name: 'A', type: 'character', creatorNotes: '', chatCount: 0, archived: false }
            await write([light, copy('b')])
            expect(live()[0].lightEntry).toBeUndefined()
            expect(keyAt(0)).toEqual(LIVE)
        })

        test('with a live id held twice, the live holder swapped in for a light entry keeps its own retained value', async () => {
            const R1 = [['n', 'assets/X1.png']]
            const R2 = [['n', 'assets/X2.png']]
            installDb([
                { chaId: 'x', name: 'X', type: 'character', chats: [], [KEY]: structuredClone(R1) },
                { chaId: 'x', name: 'X', type: 'character', chats: [], [KEY]: structuredClone(R2) },
            ])
            const holder = live()[2]
            const light = { lightEntry: true, chaId: 'x', name: 'X', type: 'character', creatorNotes: '', chatCount: 0, archived: false }
            await write([copy('a'), copy('b'), copy('x', { name: 'X edited' }), light])
            expect(live()[3]).toBe(holder)
            expect(keyAt(3)).toEqual(R1)
        })
    })

    describe('setChar', () => {
        test('a copy that lacks the field takes the live value', () => {
            api().setChar(copy('a', { name: 'A edited' }))
            expect(live()[0].name).toBe('A edited')
            expect(keyAt(0)).toEqual(LIVE)
        })

        test('a stale copy loses to the live value', () => {
            api().setChar(copy('a', { [KEY]: structuredClone(STALE) }))
            expect(keyAt(0)).toEqual(LIVE)
        })

        test('a live character without the field leaves the written character without one', () => {
            delete live()[0][KEY]
            api().setChar(copy('a', { [KEY]: structuredClone(FOREIGN) }))
            expect(Object.hasOwn(live()[0], KEY)).toBe(false)
        })
    })
})
