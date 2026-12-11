// @vitest-environment jsdom
/**
 * T5-N27 and T5-N38, the Studio asset list's AssetGod offer over the real history service on the memory doubles. New
 * behaviour. M29: the offer writes the folders directly instead of through `assetFolder` (no Studio step). M-E7: a stale
 * `offerState` answer is applied after the owner switched.
 *
 * AssetGod values are `JSON.parse` of text (an own `__proto__` key stays an own key); the folder documents are the stored
 * shape the codec writes. MOCKED: the stores module (a plain `DBState`), the save API, alerts, the toast host's Undo toast (a
 * spy), plugin cold storage (nothing stored) and the thumbnail decoder/encoder. A pass says nothing about the real list
 * layout or a device.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0, postUndoToast: vi.fn(), alertToast: vi.fn() }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
    isSavingStopped: () => false,
    saveAsset: vi.fn(async () => 'assets/thumb.jpg'),
    pieceStoreOrNull: vi.fn(async () => null),
}))
vi.mock('src/ts/alert', () => ({ alertToast: h.alertToast, alertNormal: vi.fn(), alertError: vi.fn() }))
vi.mock('src/ts/process/coldstorage.svelte', () => ({ readColdStorageItem: vi.fn(async () => null) }))
vi.mock('src/ts/toast/toastHost.svelte', async (importOriginal) => ({ ...await importOriginal<typeof import('src/ts/toast/toastHost.svelte')>(), postUndoToast: h.postUndoToast }))

const db = $state({ db: { characters: [] as unknown[], modules: [] as unknown[], useAdditionalAssetsPreview: false } })
const selection = $state({ selId: 0 })

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        get DBState() { return db },
        get selIdState() { return selection },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        frozenSaveKeysStore: writable([]),
        clearCharEmotionCache: () => {},
    }
})

vi.mock('src/ts/pluginImport/offer', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/pluginImport/offer')>()
    return { ...actual, offerState: vi.fn(actual.offerState) }
})

import { language } from 'src/lang'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { importMarker, readCharMeta } from 'src/ts/characterMeta'
import { offerState } from 'src/ts/pluginImport/offer'
import type { OfferState } from 'src/ts/pluginImport/offer'
import type { ImportThumbDeps } from 'src/ts/pluginImport/cmv5'
import { resetStudioToastsForTests, retireAssetToasts } from 'src/ts/studio/edit/studioToasts'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { resetToastHostForTests } from 'src/ts/toast/toastHost.svelte'
import { ASSET_FOLDER_KEY } from '../../../ts/studio/assets/assetOwnerKeys'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey, type OwnerKey } from '../../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks } from '../../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../../ts/studio/history/tests/studioStoreDoubles'
import StudioPluginImportOffer from './StudioPluginImportOffer.svelte'

const A = characterOwnerKey('A')
const B = characterOwnerKey('B')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const PNG = `data:image/png;base64,${btoa('synthetic')}`

interface LiveCharacter {
    chaId: string
    type: string
    desc: string
    alternateGreetings: string[]
    chats: { id: string, note: string }[]
    chatPage: number
    additionalAssets: string[][]
    emotionImages: string[][]
    extentions: Record<string, unknown>
}

const folderDoc = (order: string[], of: [string, string][]): unknown => ({ v: 1, additional: { order, of } })

function character(chaId: string, assetGod: string, folders?: unknown): LiveCharacter {
    return {
        chaId, type: 'character', desc: 'd0', alternateGreetings: [], chats: [{ id: 'c1', note: '' }], chatPage: 0,
        additionalAssets: [['smile', 'assets/smile.png', 'png'], ['grin', 'assets/grin.png', 'png'], ['frown', 'assets/frown.png', 'png'], ['hat', 'assets/hat.png', 'png']],
        emotionImages: [],
        extentions: { assetGod: JSON.parse(assetGod), ...(folders === undefined ? {} : { [ASSET_FOLDER_KEY]: folders }) },
    }
}

const FOLDERS_A = '{"folders":{"smile":"Faces","grin":"Faces","hat":"Hats","__folders__":["Empty","Props"]},"thumbnail":"' + PNG + '"}'

let service: OwnerHistoryService
let mounted: { app: ReturnType<typeof mount>, host: HTMLElement }[] = []
const thumbDeps: ImportThumbDeps = {
    decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
    encodeJpeg: async () => new Uint8Array(1000),
    save: async () => 'assets/thumb.jpg',
}
const props = $state({ owner: A as OwnerKey, chaId: 'A', moduleId: undefined as string | undefined, editable: true, thumbDeps })

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 10))
    await drainMicrotasks()
    flushSync()
}

async function show(): Promise<HTMLElement> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioPluginImportOffer, { target: host, props }), host })
    flushSync()
    await settle()
    return host
}

const part = (name: string): HTMLElement | null => document.querySelector(`[data-part="${name}"]`)
const stored = (index = 0): { additional: { order: string[], of: [string, string][] } } | undefined => (db.db.characters[index] as LiveCharacter).extentions[ASSET_FOLDER_KEY] as never
const labels = (owner: OwnerKey = A): unknown[] => service.view(owner).done.map((entry) => entry.label)

beforeEach(async () => {
    h.marks = 0
    h.postUndoToast.mockClear()
    h.alertToast.mockClear()
    vi.mocked(offerState).mockClear()
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    setPageStorageMode({ kind: 'store2' })
    db.db.modules = []
    delete (db.db as { risutaniumCharMeta?: unknown }).risutaniumCharMeta
    db.db.characters = [character('A', FOLDERS_A, folderDoc(['Props'], [['frown', 'Props']])), character('B', '{"folders":{"smile":"Bees"}}')]
    selection.selId = 0
    studioScreen.chaId = 'A'
    props.owner = A
    props.chaId = 'A'
    props.moduleId = undefined
    props.editable = true
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
        onLanded: retireAssetToasts,
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests({ noteEdit: () => {}, dispose: () => {} } as never)
    await service.whenReady(A)
    await service.whenReady(B)
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    vi.restoreAllMocks()
    resetStudioToastsForTests()
    resetToastHostForTests()
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetPageStorageModeForTests()
})

describe('T5-N27 the Studio offer files folders as Studio steps', () => {
    test('one assetMove step per non-empty folder, one create step per new empty folder, an existing folder makes no step', async () => {
        await show()
        expect(part('studio-plugin-import-offer')?.textContent).toContain(language.pluginImportOfferAssetGod)

        part('studio-plugin-import-run')!.click()
        await settle()

        expect(labels()).toEqual([
            { kind: 'assetMove', count: 2, folder: 'Faces' },
            { kind: 'assetMove', count: 1, folder: 'Hats' },
            { kind: 'folderCreate', name: 'Empty' },
        ])
        expect(Object.fromEntries(stored()!.additional.of)).toEqual({ frown: 'Props', smile: 'Faces', grin: 'Faces', hat: 'Hats' })
        expect(stored()!.additional.order).toEqual(['Props', 'Faces', 'Hats', 'Empty'])
    })

    test('Studio Undo reverts the last folder only; the character thumbnail is imported with its own Undo toast', async () => {
        await show()
        part('studio-plugin-import-run')!.click()
        await settle()

        const meta = readCharMeta((db.db as unknown as { risutaniumCharMeta?: unknown }).risutaniumCharMeta)
        expect(meta.kind === 'readable' ? meta.value.entries.find((entry) => entry.chaId === 'A')?.thumb : undefined).toBe('assets/thumb.jpg')
        expect(h.postUndoToast).toHaveBeenCalledTimes(1)
        expect(h.postUndoToast.mock.calls[0][0].text).toBe(language.pluginImportOfferDoneFolders(3, 1))

        expect(service.undo(A).ok).toBe(true)
        expect(stored()!.additional.order).toEqual(['Props', 'Faces', 'Hats'])
        expect(labels()).toHaveLength(2)
    })

    test('a folder whose assets are all filed elsewhere is not created, and nothing else is offered once it is done', async () => {
        db.db.characters = [character('A', '{"folders":{"frown":"Pose"}}', folderDoc(['Props'], [['frown', 'Props']])), character('B', '{"folders":{"smile":"Bees"}}')]
        await show()
        // Only a folder with nothing to file: no ops, so there is nothing to offer.
        expect(part('studio-plugin-import-offer')).toBeNull()
        expect(stored()!.additional.order).toEqual(['Props'])
        expect(labels()).toEqual([])
    })

    test('Not now writes assetGod.dismissed only', async () => {
        await show()
        part('studio-plugin-import-dismiss')!.click()
        await settle()
        expect(importMarker(db.db as never, 'assetGod')?.dismissed).toBeTypeOf('number')
        expect(importMarker(db.db as never, 'cmv5')).toBeUndefined()
        expect(part('studio-plugin-import-offer')).toBeNull()
        expect(labels()).toEqual([])
    })

    test('a module owner gets its folders and no thumbnail', async () => {
        const M = moduleOwnerKey('M')
        const moduleService = createOwnerHistoryService({
            store: createMemoryStudioStore(),
            claim: createClaimDouble(),
            clock: createFakeClock(),
            pageSession: 'p2',
            registerLeaveFlush: () => () => {},
            openModuleId: () => 'M',
            onModuleSlotReplaced: () => {},
        })
        setStudioHistoryServiceForTests(moduleService)
        db.db.modules = [{
            id: 'M', name: 'Module M', lorebook: [], regex: [], assets: [['smile', 'assets/smile.png', 'png'], ['grin', 'assets/grin.png', 'png']],
            extensions: { assetGod: JSON.parse(`{"folders":{"smile":"Faces","__folders__":["Empty"]},"thumbnail":"${PNG}"}`) },
        }]
        await moduleService.whenReady(M)
        props.owner = M
        props.moduleId = 'M'
        await show()

        part('studio-plugin-import-run')!.click()
        await settle()

        expect(moduleService.view(M).done.map((entry) => entry.label)).toEqual([{ kind: 'assetMove', count: 1, folder: 'Faces' }, { kind: 'folderCreate', name: 'Empty' }])
        expect(h.postUndoToast).not.toHaveBeenCalled()
        expect(h.alertToast).toHaveBeenCalledWith(language.pluginImportOfferDoneFolders(2, 0))
    })
    test('a loaded character and a loaded module without the AssetGod key show nothing and never ask the offer core', async () => {
        const bare = { ...character('A', '{}'), extentions: {} }
        db.db.characters = [bare]
        await show()
        expect(part('studio-plugin-import-offer')).toBeNull()
        expect(vi.mocked(offerState)).not.toHaveBeenCalled()

        props.owner = moduleOwnerKey('M')
        props.moduleId = 'M'
        db.db.modules = [{ id: 'M', name: 'Module M', lorebook: [], regex: [], assets: [['smile', 'assets/smile.png', 'png']] }]
        flushSync()
        await settle()
        expect(part('studio-plugin-import-offer')).toBeNull()
        expect(vi.mocked(offerState)).not.toHaveBeenCalled()
    })
    test('not shown when the list is not editable', async () => {
        props.editable = false
        await show()
        expect(part('studio-plugin-import-offer')).toBeNull()
        expect(vi.mocked(offerState)).not.toHaveBeenCalled()
    })
})

describe('T5-N38 the offer follows its owner', () => {
    test('a late answer for the previous owner is dropped after the switch', async () => {
        let late: (state: OfferState) => void = () => {}
        vi.mocked(offerState).mockImplementationOnce(() => new Promise<OfferState>((resolve) => { late = resolve }))
        await show()
        expect(part('studio-plugin-import-offer')).toBeNull()

        // B has nothing to import (its only AssetGod member is a name it does not own).
        db.db.characters = [db.db.characters[0], character('B', '{"folders":{"ghost":"Bees"}}')]
        selection.selId = 1
        studioScreen.chaId = 'B'
        props.owner = B
        props.chaId = 'B'
        flushSync()
        await settle()
        expect(part('studio-plugin-import-offer')).toBeNull()

        late({ importable: { source: 'assetGod', folders: { ops: [{} as never] } as never, thumbnail: null } })
        await settle()
        expect(part('studio-plugin-import-offer')).toBeNull()
    })

    test('Import plans against the live view of the owner now shown', async () => {
        await show()
        expect(part('studio-plugin-import-offer')).not.toBeNull()
        selection.selId = 1
        studioScreen.chaId = 'B'
        props.owner = B
        props.chaId = 'B'
        flushSync()
        await settle()
        expect(part('studio-plugin-import-offer')).not.toBeNull()

        part('studio-plugin-import-run')!.click()
        await settle()

        expect(labels(B)).toEqual([{ kind: 'assetMove', count: 1, folder: 'Bees' }])
        expect(labels(A)).toEqual([])
        expect(stored(0)!.additional.order).toEqual(['Props'])
        expect(Object.fromEntries(stored(1)!.additional.of)).toEqual({ smile: 'Bees' })
    })

    test('a switch to another owner while Import is waiting writes nothing into the new owner (dropping the stale check after the awaits turns it red)', async () => {
        const actual = await vi.importActual<typeof import('src/ts/pluginImport/offer')>('src/ts/pluginImport/offer')
        await show()
        expect(part('studio-plugin-import-offer')).not.toBeNull()
        const aState = await actual.offerState('assetGod', { kind: 'character', chaId: 'A' })
        expect(aState).not.toBe('hidden')
        // The re-derivation inside Import is held open, as a plugin-storage read or a first chunk load would be.
        let release: (state: OfferState) => void = () => {}
        vi.mocked(offerState).mockImplementationOnce(() => new Promise<OfferState>((resolve) => { release = resolve }))

        part('studio-plugin-import-run')!.click()
        await settle()
        selection.selId = 1
        studioScreen.chaId = 'B'
        props.owner = B
        props.chaId = 'B'
        flushSync()
        await settle()
        release(aState)
        await settle()

        expect(labels(B)).toEqual([])
        expect(labels(A)).toEqual([])
        expect(stored(1)).toBeUndefined()
        expect(h.postUndoToast).not.toHaveBeenCalled()
    })
})
