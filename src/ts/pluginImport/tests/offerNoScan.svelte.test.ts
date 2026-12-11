/**
 * T5-N6: a per-owner offer reads that one owner and plugin storage, and loads nothing else. New behaviour. M10: the offer dry
 * run loads other owners (an archived character is read or restored, a module stub is acquired).
 *
 * The archived characters are real stubs over real stored units (an in-memory page store), so a read of any unit shows in
 * `reads`; the cold reader, the restore and the module acquire are spies over the real functions. MOCKED: the app store, the
 * stores module, the save API and alerts. Not covered: a native backend.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { compressSync } from 'fflate'

const h = vi.hoisted(() => ({ units: new Map<string, Uint8Array>(), reads: [] as string[] }))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: true,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { createForageBackedStore } = await import('src/ts/storage/tests/forageBackedStore')
    const store = createForageBackedStore({
        getItem: async (key) => { h.reads.push(key); return h.units.get(key) ?? null },
        setItem: async (key, value) => { h.units.set(key, value) },
        keys: async () => Array.from(h.units.keys()),
        removeItem: async (key) => { h.units.delete(key) },
    })
    return { getAppStore: async () => store } as unknown as typeof import('src/ts/storage/store/appStore')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as import('src/ts/storage/database.svelte').Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    isSavingStopped: () => false,
    saveAsset: async () => 'assets/none.jpg',
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertNormal: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/process/coldCharacterRestore'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, readColdCharacterCopy: vi.fn(actual.readColdCharacterCopy), restoreColdCharacter: vi.fn(actual.restoreColdCharacter) }
})

vi.mock(import('src/ts/storage/store2/moduleAcquire'), async (importOriginal) => {
    const actual = await importOriginal()
    return { ...actual, acquireModule: vi.fn(actual.acquireModule) }
})

import { DBState } from 'src/ts/stores.svelte'
import { readColdCharacterCopy, restoreColdCharacter } from 'src/ts/process/coldCharacterRestore'
import { acquireModule } from 'src/ts/storage/store2/moduleAcquire'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from 'src/ts/storage/moduleStub'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { Residency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { writePluginStorageValue, writePluginUnitToDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { Database, character } from 'src/ts/storage/database.svelte'
import { offerState } from '../offer'

const ASSET_GOD = '{"extentions":{"assetGod":{"folders":{"smile":"Faces"},"thumbnail":"data:image/png;base64,AAAA"}}}'

function source(chaId: string): character {
    return { chaId, name: `Name ${chaId}`, type: 'character', chatPage: 0, additionalAssets: [['smile', 'assets/smile.png', 'png']], ...JSON.parse(ASSET_GOD) } as unknown as character
}

async function putPlugin(key: string, value: unknown): Promise<void> {
    const plugin = DBState.db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

beforeEach(() => {
    h.units.clear()
    h.reads.length = 0
    setPageStorageMode({ kind: 'store2' })
    // The plugin value is read from the database on a page with a residency; the offer never asks it for a body.
    registerResidency({ entryOf: () => null, moduleEntryOf: () => null } as unknown as Residency)
    // Three owners: a live character, an archived character (a stub over a stored unit) and a module stub.
    const archived = source('B')
    h.units.set('coldstorage/unit-B', compressSync(new TextEncoder().encode(JSON.stringify({ character: archived }))))
    DBState.db = {
        formatversion: 5,
        plugins: [],
        characters: [
            source('A'),
            { chaId: 'B', name: archived.name, type: 'character', coldstorage: 'unit-B', chats: [], chatPage: 0 },
        ],
        modules: [{ id: 'M', name: 'Stub module', [MODULE_STUB_KEY]: MODULE_STUB_VALUE }],
    } as unknown as Database
    vi.mocked(readColdCharacterCopy).mockClear()
    vi.mocked(restoreColdCharacter).mockClear()
    vi.mocked(acquireModule).mockClear()
})

afterEach(() => {
    resetResidencyForTest()
    resetPageStorageModeForTests()
})

describe('T5-N6 opening an offer loads no other owner', () => {
    test('the live owner shows its folders; an archived character and a module stub show nothing and nothing is read, restored or acquired', async () => {
        await putPlugin('cmv5_memos', { A: 'note A', B: 'note B' })
        h.reads.length = 0

        const live = await offerState('assetGod', { kind: 'character', chaId: 'A' })
        expect(live).not.toBe('hidden')
        expect(await offerState('assetGod', { kind: 'character', chaId: 'B' })).toBe('hidden')
        expect(await offerState('assetGod', { kind: 'module', id: 'M' })).toBe('hidden')
        // The CMv5 offer needs no body at all: an archived character's memo comes from plugin storage and its meta.
        expect(await offerState('cmv5', { kind: 'character', chaId: 'B' })).not.toBe('hidden')

        expect(readColdCharacterCopy).not.toHaveBeenCalled()
        expect(restoreColdCharacter).not.toHaveBeenCalled()
        expect(acquireModule).not.toHaveBeenCalled()
        expect(h.reads).not.toContain('coldstorage/unit-B')
    })

    test('the spies and the read log are live: reading the archived copy shows in both', async () => {
        await readColdCharacterCopy(DBState.db.characters[1])
        expect(readColdCharacterCopy).toHaveBeenCalledTimes(1)
        expect(h.reads).toContain('coldstorage/unit-B')
    })
})
