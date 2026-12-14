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
 * Upstream-shaped plugin entries and `risutaniumPluginMeta` over the `.bin` route (I7, guards that pass before and after
 * the change): a block-format `.bin` written by the real `RisuSaveEncoder` decodes to the same plugin entries (the keys
 * plugin-manager stored on them included) and the same field, and an import of the decoded tree into a store2 page lands
 * them byte-equal. The update path's loss of such keys is a separate defect (#2056), not this file's subject.
 */

const PM_ENTRIES: Obj[] = [
    {
        name: 'Alpha', script: '// plugin', version: '3.0', arguments: { mode: ['a', 'b'] }, realArg: { mode: 'b' }, customLink: [], argMeta: {},
        enabled: true, displayName: 'Alpha Plugin', alias: 'Mine', displayOrder: 0,
        __pmPresets__: [{ name: 'p', values: { mode: 'a' } }], argDescriptions: { mode: 'Pick a mode' },
    },
    {
        name: 'Plugin Manager', script: '// plugin', version: '3.0', arguments: { global_presets: 'string' }, realArg: { global_presets: JSON.stringify([{ name: 'preset', values: {} }]) },
        customLink: [], argMeta: {}, enabled: true, displayOrder: 100,
    },
    { name: 'Gamma', script: '// plugin', version: '3.0', arguments: {}, realArg: {}, customLink: [], argMeta: {}, enabled: false, alias: 'G', displayOrder: 200 },
]

const READABLE = { v: 1, aliases: [{ name: 'Alpha', alias: 'Mine' }, { name: 'Gamma', alias: 'G' }] }
const UNREADABLE = { v: 99, aliases: [{ name: 'Alpha', alias: 'x', extra: true }] }

const entriesCopy = (): Obj[] => JSON.parse(JSON.stringify(PM_ENTRIES)) as Obj[]

describe('plugin entries and risutaniumPluginMeta through the legacy RisuSave blocks', () => {
    function legacyDb(extra: Obj = {}): Database {
        return {
            formatversion: 5, botPresets: [], botPresetsId: 0, modules: [], loadouts: [], plugins: entriesCopy(), pluginCustomStorage: {},
            characters: [{ chaId: 'char1', type: 'character', name: 'Test Character', chats: [] }],
            ...extra,
        } as unknown as Database
    }

    test('I7 guard: a full encode and decode keep every entry key and the field, readable or not', async () => {
        for (const value of [READABLE, UNREADABLE]) {
            const encoder = new RisuSaveEncoder()
            await encoder.init(legacyDb({ risutaniumPluginMeta: value }))
            const decoded = await decodeRisuSave(new Uint8Array(encoder.encode()!)) as unknown as Record<string, unknown>
            expect(decoded.plugins).toEqual(PM_ENTRIES)
            expect(decoded.risutaniumPluginMeta).toEqual(value)
        }
    })
})

describe('plugin entries and risutaniumPluginMeta over a `.bin` import into a store2 page', () => {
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

    test('I7 guard: a file that carries plugin entries with plugin-manager keys and the field lands byte-equal', async () => {
        for (const value of [READABLE, UNREADABLE]) {
            const file = asDatabase({ ...(JSON.parse(JSON.stringify(buildSmall(2))) as Obj), plugins: entriesCopy(), risutaniumPluginMeta: value })
            const stored = await importedStore(file)
            expect(stored.plugins).toEqual(PM_ENTRIES)
            expect(stored.risutaniumPluginMeta).toEqual(value)
        }
    })
})