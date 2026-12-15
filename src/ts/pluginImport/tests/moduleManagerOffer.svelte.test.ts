// @vitest-environment node
/**
 * The module-manager offer state and its Import click, over the real plugin storage writers and the real meta and preset
 * writers (the plain database of `offer.svelte.test.ts`). New behaviour; each test names the rule whose removal turns it red.
 * MOCKED: the app modules the offer drags in, the save state, and the run module (this file asserts what the click hands to
 * it, the run itself is `moduleManagerImport.svelte.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as Record<string, unknown>, stopped: false, running: false }))
const runSpy = vi.hoisted(() => ({ run: vi.fn(async () => ({ stop: null })) }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({
    saveAsset: vi.fn(),
    isSavingStopped: () => state.stopped,
    pieceStoreOrNull: vi.fn(async () => null),
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: state }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ readColdStorageItem: vi.fn() }))
vi.mock('src/ts/storage/store2/residencyActive', () => ({ getResidency: () => ({}) }))
vi.mock('src/ts/process/coldCharacterRestore', () => ({ findChaIdHolders: (): number[] => [] }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStoreKind: vi.fn(async () => 'tauri') }))
vi.mock('src/ts/storage/tauriByteTransport', () => ({
    isDesktopTransport: () => false,
    transportKind: () => 'web',
    readRangedPieces: vi.fn(),
    statStoredSize: vi.fn(),
}))
vi.mock('src/ts/pluginImport/run', () => ({
    pluginImportRunning: () => state.running,
    productionRunDeps: () => ({ marker: 'production' }),
    runPluginImport: runSpy.run,
}))

import { charMetaIndex, importMarker, setImportMarker } from 'src/ts/characterMeta'
import type { CharMetaHost } from 'src/ts/characterMeta'
import { dismiss, importModuleManager, moduleManagerOfferState, offerState } from 'src/ts/pluginImport/offer'
import { writePluginStorageValue, writePluginUnitToDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'

type Db = Record<string, unknown> & CharMetaHost

const MM_FOLDERS_KEY = '__mmAssetFolders__'

function hiddenModule(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
    return { id, name: `Hidden ${id}`, description: '', displayOrder: 300, lorebook: [], regex: [], trigger: [], ...over }
}

async function putHidden(db: Db, value: unknown): Promise<void> {
    const plugin = db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, '__mm_disabledModules__', value, writePluginUnitToDb(() => plugin), () => 'unit-hidden', true)
}

const PLUGIN = { name: 'module-manager', realArg: { global_presets: JSON.stringify({ presets: { Light: [{ id: 'm-a', enabled: true, globalEnabled: true }] } }) } }

function page(over: Record<string, unknown> = {}): Db {
    const db = { characters: [], modules: [{ id: 'm-a', name: 'A', lorebook: [] }], enabledModules: [], plugins: [PLUGIN], ...over } as Db
    state.db = db
    return db
}

beforeEach(() => {
    state.stopped = false
    state.running = false
    runSpy.run.mockClear()
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    state.db = {}
    resetPageStorageModeForTests()
})

describe('moduleManagerOfferState', () => {
    test('counts the presets, the hidden modules no row holds and the owners whose folders would change; a low-level module something names is not counted', async () => {
        const db = page({
            moduleIntergration: 'ns-in-use',
            modules: [
                { id: 'm-a', name: 'A', lorebook: [], assets: [['bg1', 'assets/bg1.png', 'png']], [MM_FOLDERS_KEY]: { _folders: [{ id: 'f1', name: 'Scenes', order: 0 }], _mapping: { bg1: 'f1' } } },
            ],
        })
        await putHidden(db, [
            hiddenModule('m-h1'),
            hiddenModule('m-a'),
            hiddenModule('m-ll-used', { lowLevelAccess: true, namespace: 'ns-in-use' }),
            hiddenModule('m-ll-free', { lowLevelAccess: true }),
        ])

        const offer = await moduleManagerOfferState()

        expect(offer).toEqual({ presets: 1, sets: 0, modules: 2, folderOwners: 1 })
    })

    test('a low-level module named only by a preset the import would copy as the phone or PC default is not counted (MC-12138)', async () => {
        const arg = {
            defaultMobile: 'Light',
            defaultDesktop: 'Dark',
            presets: {
                Light: [{ id: 'm-ll-phone', enabled: true, globalEnabled: true }],
                Dark: [{ id: 'm-ll-pc', enabled: true, globalEnabled: true }],
            },
        }
        const db = page({ plugins: [{ name: 'module-manager', realArg: { global_presets: JSON.stringify(arg) } }] })
        await putHidden(db, [
            hiddenModule('m-ll-phone', { lowLevelAccess: true }),
            hiddenModule('m-ll-pc', { lowLevelAccess: true }),
            hiddenModule('m-ll-free', { lowLevelAccess: true }),
        ])

        expect(await moduleManagerOfferState()).toEqual({ presets: 2, sets: 0, modules: 1, folderOwners: 0 })
    })

    test('a preset the app already has under that name is not counted: the offer counts what the writer would write', async () => {
        const db = page({ risutaniumModulePresets: { v: 1, presets: [{ name: 'Light', modules: ['m-x'] }] } })
        await putHidden(db, [hiddenModule('m-h1')])

        expect(await moduleManagerOfferState()).toEqual({ presets: 0, sets: 0, modules: 1, folderOwners: 0 })
    })

    test('hidden while a run is in progress, when saving stopped, after done or Not now, and when nothing would be written', async () => {
        const db = page()
        expect(await moduleManagerOfferState(true)).toBe('hidden')
        state.stopped = true
        expect(await moduleManagerOfferState()).toBe('hidden')
        state.stopped = false
        expect(await moduleManagerOfferState()).toEqual({ presets: 1, sets: 0, modules: 0, folderOwners: 0 })
        expect(dismiss('moduleManager')).toBe('written')
        expect(await moduleManagerOfferState()).toBe('hidden')
        expect(importMarker(db, 'moduleManager')?.dismissed).toBeTypeOf('number')

        const other = page({ plugins: [] })
        expect(await moduleManagerOfferState()).toBe('hidden')
        setImportMarker(other, 'moduleManager', 'done', 5)
        expect(importMarker(other, 'moduleManager')).toEqual({ done: 5 })
    })

    test('a low-level module whose namespace equals an enabled id is not counted (MC-12138)', async () => {
        const db = page({ enabledModules: ['ns-on'], plugins: [] })
        await putHidden(db, [hiddenModule('m-ll-ns', { lowLevelAccess: true, namespace: 'ns-on' }), hiddenModule('m-plain', { namespace: 'ns-on' })])

        expect(await moduleManagerOfferState()).toEqual({ presets: 0, sets: 0, modules: 1, folderOwners: 0 })
    })

    test('the marker of this source is a known one: a malformed value makes the meta unreadable and the offer hidden', async () => {
        const db = page({ risutaniumCharMeta: { v: 1, entries: [], imports: { moduleManager: { done: 'not a number' } } } })

        expect(charMetaIndex(db).kind).toBe('unreadable')
        expect(await moduleManagerOfferState()).toBe('hidden')
    })

    test('the owner-level offer never shows a module-manager entry', async () => {
        page()
        expect(await offerState('moduleManager', { kind: 'module', id: 'm-a' })).toBe('hidden')
        expect(await offerState('moduleManager', { kind: 'character', chaId: 'A' })).toBe('hidden')
    })

    test('a hidden-list read that throws shows nothing', async () => {
        const db = page({ pluginCustomStorage: { _coldplugin: { '__mm_disabledModules__': 'unit-hidden' } } })
        Object.defineProperty(db.pluginCustomStorage as object, 'unit-hidden', { get() { throw new Error('unreadable unit') }, enumerable: true })
        expect(await moduleManagerOfferState()).toBe('hidden')
    })
})

describe('importModuleManager', () => {
    test('runs the module-manager phase alone with the given deps', async () => {
        page()
        const deps = { marker: 'given' } as never

        const result = await importModuleManager(deps)

        expect(result.status).toBe('ran')
        expect(runSpy.run).toHaveBeenCalledWith({ only: 'moduleManager', deps })
    })

    test('the lock is checked at the click: a running import is busy and nothing runs', async () => {
        page()
        state.running = true

        expect(await importModuleManager()).toEqual({ status: 'busy' })
        expect(runSpy.run).not.toHaveBeenCalled()
    })

    test('a page that cannot save runs nothing', async () => {
        page()
        state.stopped = true

        expect(await importModuleManager()).toEqual({ status: 'cannot-import' })
        expect(runSpy.run).not.toHaveBeenCalled()
    })
})
