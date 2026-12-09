// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

//#region module mocks for the legacy RisuSave encoder (the set of trashOriginsCarry.test.ts)

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => { throw new Error('no live database in tests') }),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

//#endregion

import { assembleDatabase, checkUnit, unitMapSource } from 'src/ts/storage/store2/codec'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { UNIT_TYPE } from 'src/ts/storage/store2/format'
import { importLegacyTree, type ImportRequest } from 'src/ts/storage/store2/legacy/importTree'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { decodeRisuSave } from 'src/ts/storage/risuSave'
import { RisuSaveEncoder } from 'src/ts/storage/tests/risuSaveEncoder'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import type { Database } from 'src/ts/storage/database.svelte'
import { asDatabase, buildSmall, encodeWith, fakeLists, type Obj } from './codecFixtures'
import { committerOf, parsedCommit } from './commitFixtures'
import { readerOver } from './legacyFixtures'

/**
 * `risutaniumCharMeta` is a config-root field of the profile. It is in neither `CONFIG_PARTITIONED_FIELDS` nor the legacy
 * encoder's leave-out list, so the store2 config unit, the legacy root block and a `.bin` import all carry it with no
 * schema change, whatever its shape. Guards: all pass with and without the `Database` interface field.
 */

const READABLE = {
    v: 1,
    entries: [
        { chaId: 'c1', memo: 'a note', thumb: 'assets/metathumb0123456789.jpg', log: [[1_700_000_000_000, 'import', 3]] },
        { chaId: 'c2', memo: '가'.repeat(40) },
    ],
    imports: { cmv5: { done: 1_700_000_000_000 }, futureSource: { anything: [1, 2] } },
}
const UNREADABLE = { v: 99, entries: [{ chaId: 'c1', thumb: 'assets/metathumb0123456789.jpg', x: 1 }] }

function withMeta(risutaniumCharMeta: unknown) {
    return asDatabase({ ...(JSON.parse(JSON.stringify(buildSmall(2))) as Obj), risutaniumCharMeta })
}

describe('risutaniumCharMeta in the store2 config unit', () => {
    test('G1 guard: the decoded config body holds the value as it was set', () => {
        const tree = encodeWith(withMeta(READABLE))
        const checked = checkUnit(unitMapSource(tree.units), tree.manifest.fixed.config, UNIT_TYPE.configRoot)
        expect(checked.status).toBe('ok')
        const fields = (checked as unknown as { body: { f: Record<string, unknown> } }).body.f
        expect(fields.risutaniumCharMeta).toEqual(READABLE)
    })

    test('G1 guard: a value this build cannot read, and values that are not objects, come back as they were set', () => {
        for (const value of [UNREADABLE, [], {}, 'x', 5, null]) {
            const tree = encodeWith(withMeta(value))
            const assembled = assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as Record<string, unknown>
            expect(assembled.risutaniumCharMeta).toEqual(value)
        }
    })

    test('G1 guard: a database without the field assembles without it', () => {
        const tree = encodeWith(buildSmall(2))
        const assembled = assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as Record<string, unknown>
        expect('risutaniumCharMeta' in assembled).toBe(false)
    })
})

describe('risutaniumCharMeta through the legacy RisuSave root block', () => {
    function legacyDb(extra: Obj = {}): Database {
        return {
            formatversion: 5, botPresets: [], botPresetsId: 0, modules: [], loadouts: [], plugins: [], pluginCustomStorage: {},
            characters: [{ chaId: 'char1', type: 'character', name: 'Test Character', chats: [] }],
            ...extra,
        } as unknown as Database
    }

    test('G1 guard: a full encode and decode keep a readable value and a value this build cannot read', async () => {
        for (const value of [READABLE, UNREADABLE]) {
            const encoder = new RisuSaveEncoder()
            await encoder.init(legacyDb({ risutaniumCharMeta: value }))
            const decoded = await decodeRisuSave(new Uint8Array(encoder.encode()!)) as unknown as Record<string, unknown>
            expect(decoded.risutaniumCharMeta).toEqual(value)
        }
    })

    test('G1 guard: a pass that marks nothing still writes a changed value, because the root is rewritten on every pass', async () => {
        const db = legacyDb()
        const encoder = new RisuSaveEncoder()
        await encoder.init(db)
        const before = await decodeRisuSave(new Uint8Array(encoder.encode()!)) as unknown as Record<string, unknown>
        expect('risutaniumCharMeta' in before).toBe(false)

        ;(db as unknown as Obj).risutaniumCharMeta = READABLE
        await encoder.set(db, { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false })
        const after = await decodeRisuSave(new Uint8Array(encoder.encode()!)) as unknown as Record<string, unknown>

        expect(after.risutaniumCharMeta).toEqual(READABLE)
    })
})

describe('risutaniumCharMeta over a `.bin` import into a store2 page', () => {
    const OPTIONS = { newId: () => 'placeholder-chat-id', now: () => 1_700_000_000_001 }
    const accept = { async confirmIncomplete() { return true } }

    async function importedStore(file: Database): Promise<Record<string, unknown>> {
        const memory = createMemoryBackend()
        const clock = createClock()
        await seedTree(memory, JSON.parse(JSON.stringify(asDatabase({ ...buildSmall(2) as unknown as Obj }))) as Database, testEnv(clock, 1), fakeLists)
        const committer = committerOf(memory, clock, 100)
        clock.advance(1000)
        const request: ImportRequest = {
            source: { tree: file },
            reader: readerOver(new Map()),
            committer,
            backend: memory,
            lists: fakeLists,
            env: testEnv(clock, 300),
            resolve: OPTIONS,
        }
        expect((await importLegacyTree(request, accept)).status).toBe('committed')
        const key = (await parsedCommit(memory)).current
        const read = await readTreeBytes(memory, key?.key ?? '')
        if (read.status !== 'ok') {
            throw new Error(`The stored tree reads ${read.status}.`)
        }
        return assembleDatabase(read.tree.manifest, read.tree.source) as unknown as Record<string, unknown>
    }

    test('G2 guard: a file that carries the field, readable or not, lands in the store byte-equal', async () => {
        for (const value of [READABLE, UNREADABLE]) {
            expect((await importedStore(withMeta(value))).risutaniumCharMeta).toEqual(value)
        }
    })

    test('G3 guard: an upstream-shaped file without the field leaves the store without it', async () => {
        const stored = await importedStore(asDatabase({ ...buildSmall(3) as unknown as Obj }))
        expect('risutaniumCharMeta' in stored).toBe(false)
    })
})
