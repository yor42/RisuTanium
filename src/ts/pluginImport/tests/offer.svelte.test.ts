// @vitest-environment node
/**
 * The offer state of one owner (the shared core of T5-N5/N6's offers) and T5-N9, the CMv5 thumbnail before AssetGod's. New
 * behaviour. M2: AssetGod's thumbnail offered although CMv5 has one for the character. M9: Not now writes every source. M10:
 * the offer reads another owner (here: an archived character or a module stub is never opened, and a stub shows nothing).
 *
 * Plugin storage is built through `writePluginStorageValue` and `writePluginUnitToDb`; AssetGod values by `JSON.parse`; the
 * meta writers are the real ones. MOCKED: the app modules the importing cores drag in, `findChaIdHolders` (over the same
 * plain list) and the save state. The archived character is a slot carrying `coldstorage` and the module stub carries the
 * stub marker: the offer only tests those markers, and loading a real archive or a minted stub is the library run's
 * concern (T5-N6 over the real rig is owned by the offer component stage).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as Record<string, unknown>, stopped: false }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({
    saveAsset: vi.fn(),
    isSavingStopped: () => state.stopped,
    pieceStoreOrNull: vi.fn(async () => null),
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: state }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ readColdStorageItem: vi.fn() }))
vi.mock('src/ts/storage/store2/residencyActive', () => ({ getResidency: () => ({}) }))
vi.mock('src/ts/process/coldCharacterRestore', () => ({
    findChaIdHolders: (chaId: string): number[] => {
        const found: number[] = []
        const characters = (state.db.characters ?? []) as Array<{ chaId?: string }>
        characters.forEach((slot, index) => { if (slot.chaId === chaId) { found.push(index) } })
        return found
    },
}))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStoreKind: vi.fn(async () => 'tauri') }))
vi.mock('src/ts/storage/tauriByteTransport', () => ({
    isDesktopTransport: () => false,
    transportKind: () => 'web',
    readRangedPieces: vi.fn(),
    statStoredSize: vi.fn(),
}))

import { importMarker, setImportMarker, setThumb } from 'src/ts/characterMeta'
import type { CharMetaHost } from 'src/ts/characterMeta'
import { dismiss, offerState } from 'src/ts/pluginImport/offer'
import { writePluginStorageValue, writePluginUnitToDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from 'src/ts/storage/moduleStub'

type Db = Record<string, unknown> & CharMetaHost

const ASSET_GOD = '{"extentions":{"assetGod":{"folders":{"smile":"Faces","__folders__":["Empty"]},"thumbnail":"data:image/png;base64,AAAA"}}}'

function character(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        chaId,
        type: 'character',
        additionalAssets: [['smile', 'assets/smile.png', 'png']],
        ...JSON.parse(ASSET_GOD),
        ...extra,
    }
}

async function putPlugin(db: Db, key: string, value: unknown): Promise<void> {
    const plugin = db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

function page(characters: Array<Record<string, unknown>>, modules: Array<Record<string, unknown>> = []): Db {
    const db = { characters, modules } as Db
    state.db = db
    return db
}

beforeEach(() => {
    state.stopped = false
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    state.db = {}
    resetPageStorageModeForTests()
})

describe('the CMv5 offer', () => {
    test('shows the memo and the thumbnail this character has, and nothing for a character CMv5 does not know', async () => {
        const db = page([{ chaId: 'A' }, { chaId: 'B' }])
        await putPlugin(db, 'cmv5_memos', { A: 'note' })
        await putPlugin(db, 'cmv5_thumbs', { A: 'data:image/jpeg;base64,AAAA' })

        expect(await offerState('cmv5', { kind: 'character', chaId: 'A' })).toEqual({ importable: { source: 'cmv5', memo: 'note', thumb: 'data:image/jpeg;base64,AAAA' } })
        expect(await offerState('cmv5', { kind: 'character', chaId: 'B' })).toBe('hidden')
        expect(await offerState('cmv5', { kind: 'module', id: 'm' })).toBe('hidden')
    })

    test('the app values win: a character with its own memo and thumbnail has nothing left to offer', async () => {
        const db = page([{ chaId: 'A' }])
        db.risutaniumCharMeta = { v: 1, entries: [{ chaId: 'A', memo: 'mine', thumb: 'assets/mine.jpg' }] }
        await putPlugin(db, 'cmv5_memos', { A: 'note' })
        await putPlugin(db, 'cmv5_thumbs', { A: 'data:image/jpeg;base64,AAAA' })
        expect(await offerState('cmv5', { kind: 'character', chaId: 'A' })).toBe('hidden')
    })

    test('hidden when the page cannot save, when saving stopped, when the meta is unreadable, or after done or Not now', async () => {
        const db = page([{ chaId: 'A' }])
        await putPlugin(db, 'cmv5_memos', { A: 'note' })
        const owner = { kind: 'character', chaId: 'A' } as const
        expect(await offerState('cmv5', owner)).not.toBe('hidden')

        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'manifest' } as never)
        expect(await offerState('cmv5', owner)).toBe('hidden')
        resetPageStorageModeForTests()
        expect(await offerState('cmv5', owner)).toBe('hidden')
        setPageStorageMode({ kind: 'store2' })

        state.stopped = true
        expect(await offerState('cmv5', owner)).toBe('hidden')
        state.stopped = false

        db.risutaniumCharMeta = { v: 2 }
        expect(await offerState('cmv5', owner)).toBe('hidden')
        db.risutaniumCharMeta = undefined

        setImportMarker(db, 'cmv5', 'done', 1)
        expect(await offerState('cmv5', owner)).toBe('hidden')
    })

    test('Not now writes dismissed for that source only, and the other source still offers', async () => {
        const db = page([character('A')])
        await putPlugin(db, 'cmv5_memos', { A: 'note' })

        expect(dismiss('cmv5')).toBe('written')

        expect(importMarker(db, 'cmv5')).toEqual({ dismissed: expect.any(Number) })
        expect(importMarker(db, 'assetGod')).toBeUndefined()
        expect(await offerState('cmv5', { kind: 'character', chaId: 'A' })).toBe('hidden')
        expect(await offerState('assetGod', { kind: 'character', chaId: 'A' })).not.toBe('hidden')
    })
})

describe('the AssetGod offer', () => {
    test('offers the folders and the thumbnail of a live character, with the empty folder', async () => {
        page([character('A')])
        const offer = await offerState('assetGod', { kind: 'character', chaId: 'A' })
        expect(offer).not.toBe('hidden')
        if (offer === 'hidden' || offer.importable.source !== 'assetGod') {
            throw new Error('expected an AssetGod offer')
        }
        expect(offer.importable.thumbnail).toBe('data:image/png;base64,AAAA')
        expect(offer.importable.folders.created).toEqual(['Faces', 'Empty'])
    })

    test('T5-N9 a CMv5 thumbnail for the same character comes first: AssetGod\'s is not offered, its folders still are', async () => {
        const db = page([character('A')])
        await putPlugin(db, 'cmv5_thumbs', { A: 'data:image/jpeg;base64,BBBB' })

        const offer = await offerState('assetGod', { kind: 'character', chaId: 'A' })

        if (offer === 'hidden' || offer.importable.source !== 'assetGod') {
            throw new Error('expected an AssetGod offer')
        }
        expect(offer.importable.thumbnail).toBeNull()
        expect(offer.importable.folders.created).toEqual(['Faces', 'Empty'])
        expect(await offerState('cmv5', { kind: 'character', chaId: 'A' })).toEqual({ importable: { source: 'cmv5', memo: null, thumb: 'data:image/jpeg;base64,BBBB' } })
        // Another character without a CMv5 thumbnail is not held back by this one.
        page([character('A'), character('B')])
        await putPlugin(state.db as Db, 'cmv5_thumbs', { A: 'data:image/jpeg;base64,BBBB' })
        const other = await offerState('assetGod', { kind: 'character', chaId: 'B' })
        expect(other !== 'hidden' && other.importable.source === 'assetGod' ? other.importable.thumbnail : 'none').toBe('data:image/png;base64,AAAA')
    })

    test('an app thumbnail keeps its place: no thumbnail is offered over it', async () => {
        const db = page([character('A', { additionalAssets: [] })])
        setThumb(db, 'A', 'assets/mine.jpg')
        const offer = await offerState('assetGod', { kind: 'character', chaId: 'A' })
        expect(offer === 'hidden' ? offer : offer.importable.source === 'assetGod' ? offer.importable.thumbnail : 'x').toBeNull()
    })

    test('an archived character, a private one, a group and a module stub are never opened and show nothing', async () => {
        page(
            [character('arch', { coldstorage: 'unit-1' }), character('priv', { license: 'private' }), character('grp', { type: 'group' })],
            [{ id: 'stub', name: 'Stub', [MODULE_STUB_KEY]: MODULE_STUB_VALUE }],
        )
        expect(await offerState('assetGod', { kind: 'character', chaId: 'arch' })).toBe('hidden')
        expect(await offerState('assetGod', { kind: 'character', chaId: 'priv' })).toBe('hidden')
        expect(await offerState('assetGod', { kind: 'character', chaId: 'grp' })).toBe('hidden')
        expect(await offerState('assetGod', { kind: 'module', id: 'stub' })).toBe('hidden')
    })

    test('a resident module offers folders only, and two holders of an id offer nothing', async () => {
        const mod = { id: 'm1', name: 'M', assets: [['smile', 'assets/smile.png', 'png']], extentions: JSON.parse(ASSET_GOD).extentions }
        page([], [mod])
        const offer = await offerState('assetGod', { kind: 'module', id: 'm1' })
        if (offer === 'hidden' || offer.importable.source !== 'assetGod') {
            throw new Error('expected an AssetGod offer')
        }
        expect(offer.importable.thumbnail).toBeNull()
        expect(offer.importable.folders.created).toEqual(['Faces', 'Empty'])
        page([], [mod, { ...mod }])
        expect(await offerState('assetGod', { kind: 'module', id: 'm1' })).toBe('hidden')
    })

    test('an unreadable Studio folder document or unreadable plugin data offers nothing and is not touched', async () => {
        const unreadable = { v: 99 }
        page([character('A', { thumbnail: undefined, extentions: { ...JSON.parse(ASSET_GOD).extentions, risutanium_asset_folders: unreadable } })])
        const offer = await offerState('assetGod', { kind: 'character', chaId: 'A' })
        if (offer === 'hidden' || offer.importable.source !== 'assetGod') {
            throw new Error('the thumbnail alone should still be offered')
        }
        expect(offer.importable.folders.ops).toEqual([])
        expect(offer.importable.folders.unreadable).toBe(true)
        expect(unreadable).toEqual({ v: 99 })
        page([character('B', { extentions: { assetGod: { folders: { smile: 5 } } } })])
        expect(await offerState('assetGod', { kind: 'character', chaId: 'B' })).toBe('hidden')
    })
})
