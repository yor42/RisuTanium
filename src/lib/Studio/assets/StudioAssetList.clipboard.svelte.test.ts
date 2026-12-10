// @vitest-environment jsdom
/**
 * The clipboard controls of the Studio asset list over the real history service on the memory doubles: which actions a
 * character list and a module list offer, where Paste shows, and the Finish offer of a Move across the two owners
 * (Cut in the character, Paste in the module, the commit, Finish in the character). Feature guards: none of this
 * exists at the stage's base.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const loop = vi.hoisted(() => ({ marks: 0, committed: 0, callbacks: new Set<() => void>() }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => loop.marks,
    getCommittedSaveMarkCount: () => loop.committed,
    afterNextSaveCommit: (callback: () => void) => { loop.callbacks.add(callback) },
    requestSaveNow: () => { loop.marks += 1 },
    isSavingStopped: () => false,
    onSavingStopped: () => () => {},
    isCharacterUnsavable: () => false,
    moduleCommitVerdict: () => 'saved',
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/process/coldRetained', () => ({
    findChaIdHolders: (chaId: string): number[] => {
        const found: number[] = []
        ;(db.db.characters as { chaId: string }[]).forEach((character, index) => {
            if (character.chaId === chaId) found.push(index)
        })
        return found
    },
}))

const db = $state({ db: { characters: [] as LiveCharacter[], useAdditionalAssetsPreview: false, modules: [] as LiveModule[] } })
const selection = $state({ selId: 0 })

// Getters: the statically imported modules are evaluated before these consts are initialised.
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
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    const table: Record<string, unknown> = { sidebarUi: { noAssets: 'noAssets' }, uiCommon: { close: 'close' } }
    return { language: new Proxy(table, { get: (target, key) => (typeof key === 'symbol' ? undefined : key in target ? target[key] : base[key]) }) }
})

import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { AssetSizeJob, StoredSize } from 'src/ts/studio/assets/assetSizes'
import { resetStudioToastsForTests, retireAssetToasts } from 'src/ts/studio/edit/studioToasts'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createToastHost, resetToastHostForTests, type ToastClock, type ToastHost } from 'src/ts/toast/toastHost.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey } from '../../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks } from '../../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../../ts/studio/history/tests/studioStoreDoubles'
import { assetRow, hashPath } from '../../../ts/studio/assets/assetFixtures.test-helpers'
import { resetAssetClipboardForTests } from '../../../ts/studio/assets/assetClipboard.svelte'
import StudioAssetList, { setSessionAssetSizeJobForTests } from './StudioAssetList.svelte'

const noSizes: AssetSizeJob = { peek: () => undefined, snapshot: () => new Map<string, StoredSize>(), ensure: async () => true }

interface LiveCharacter {
    chaId: string
    name: string
    type: string
    license?: string
    desc: string
    alternateGreetings: string[]
    chats: { id: string; note: string }[]
    chatPage: number
    additionalAssets: string[][]
    emotionImages: string[][]
    extentions: Record<string, unknown>
}

interface LiveModule {
    id: string
    name: string
    assets: string[][]
}

const A = characterOwnerKey('A')
const M1 = moduleOwnerKey('M1')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

const characterRows = () => [assetRow('smile', hashPath('a', 'png')), assetRow('grin', hashPath('b', 'png')), assetRow('wave', hashPath('c', 'png'))]
const makeCharacter = (): LiveCharacter => ({ chaId: 'A', name: 'Alice', type: 'character', desc: 'd0', alternateGreetings: [], chats: [{ id: 'c1', note: '' }], chatPage: 0, additionalAssets: characterRows(), emotionImages: [], extentions: {} })
const makeModule = (): LiveModule => ({ id: 'M1', name: 'Mod', assets: [assetRow('old', hashPath('f', 'png'))] })

let service: OwnerHistoryService
let toastHost: ToastHost
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []
let openModule: string | null = null

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
    await drainMicrotasks()
}

function showCharacter(): void {
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioAssetList, { target: host, props: { chaId: 'A', host: toastHost } }), host })
    flushSync()
}

function showModule(): void {
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioAssetList, { target: host, props: { moduleId: 'M1', moduleIndex: 0, host: toastHost } }), host })
    flushSync()
}

async function hide(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

const parts = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)).filter((element) => element.closest('[hidden]') === null)
const part = (name: string) => parts(name)[0]
const rowOf = (name: string): HTMLElement => parts('studio-asset-row').find((row) => (row.querySelector('[data-part="studio-asset-name"]') as HTMLInputElement).value === name) as HTMLElement
const boxOf = (name: string) => rowOf(name).querySelector('[data-part="studio-asset-select"]') as HTMLInputElement

async function click(element: HTMLElement): Promise<void> {
    element.click()
    await settle()
}

async function pickRows(...names: string[]): Promise<void> {
    await click(part('studio-asset-select-toggle'))
    for (const name of names) await click(boxOf(name))
}

// The save loop commits what is marked; the callbacks that asked for the next commit run after the snapshot is set.
function commit(): void {
    loop.committed = loop.marks
    for (const callback of [...loop.callbacks]) {
        loop.callbacks.delete(callback)
        callback()
    }
}

beforeEach(async () => {
    loop.marks = 0
    loop.committed = 0
    loop.callbacks.clear()
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { loop.marks += 1 } })
    resetStudioScreenForTests()
    resetAssetClipboardForTests()
    setSessionAssetSizeJobForTests(noSizes)
    db.db.characters = [makeCharacter()]
    db.db.modules = [makeModule()]
    selection.selId = 0
    studioScreen.chaId = 'A'
    openModule = null
    toastHost = createToastHost({ clock: { now: () => 0, after: () => () => {} } satisfies ToastClock })
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => openModule,
        onLanded: retireAssetToasts,
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests({ noteEdit: () => {}, dispose: () => {} } as never)
    await service.whenReady(A)
    await service.whenReady(M1)
})

afterEach(async () => {
    await hide()
    vi.restoreAllMocks()
    setSessionAssetSizeJobForTests(undefined)
    resetStudioToastsForTests()
    resetToastHostForTests()
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetAssetClipboardForTests()
})

describe('T6d-N4: which clipboard actions a list offers', () => {
    test('a character list offers Copy and Cut; a module list offers Copy and no Cut', async () => {
        showCharacter()
        await settle()
        await pickRows('smile')
        expect(parts('studio-asset-bulk-copy')).toHaveLength(1)
        expect(parts('studio-asset-bulk-cut')).toHaveLength(1)
        await hide()
        openModule = 'M1'
        showModule()
        await settle()
        await pickRows('old')
        expect(parts('studio-asset-bulk-copy')).toHaveLength(1)
        expect(parts('studio-asset-bulk-cut')).toHaveLength(0)
    })

    test('Copy and Cut stay disabled with nothing selected', async () => {
        showCharacter()
        await settle()
        await click(part('studio-asset-select-toggle'))
        expect((part('studio-asset-bulk-copy') as HTMLButtonElement).disabled).toBe(true)
        expect((part('studio-asset-bulk-cut') as HTMLButtonElement).disabled).toBe(true)
    })
})

describe('Paste is offered in another owner and never in the source', () => {
    test('after a Copy the source list shows no Paste and the module list shows one that names the count', async () => {
        showCharacter()
        await settle()
        expect(parts('studio-asset-paste')).toHaveLength(0)
        await pickRows('smile', 'grin')
        await click(part('studio-asset-bulk-copy'))
        expect(parts('studio-asset-paste')).toHaveLength(0)
        await hide()
        openModule = 'M1'
        showModule()
        await settle()
        expect(part('studio-asset-paste')?.textContent).toBe('studioAssetPaste(2)')
    })
})

describe('a Move across the owners in the list', () => {
    test('Cut in the character, Paste in the module, then Finish appears in the character only after the commit and removes the rows', async () => {
        showCharacter()
        await settle()
        await pickRows('smile', 'grin')
        await click(part('studio-asset-bulk-cut'))
        // Nothing left the source by the Cut.
        expect(db.db.characters[0].additionalAssets.map((row) => row[0])).toEqual(['smile', 'grin', 'wave'])
        await hide()
        openModule = 'M1'
        showModule()
        await settle()
        part('studio-asset-paste').click()
        await vi.waitFor(() => expect(db.db.modules[0].assets.map((row) => row[0])).toEqual(['old', 'smile', 'grin']))
        // The paste's mark waits for a commit: no Finish offer yet.
        await vi.waitFor(() => expect(loop.callbacks.size).toBeGreaterThan(0))
        await hide()
        openModule = null
        showCharacter()
        await settle()
        expect(parts('studio-asset-finish')).toHaveLength(0)
        commit()
        await settle()
        expect(parts('studio-asset-finish')).toHaveLength(1)
        expect(part('studio-asset-finish').textContent).toContain('studioAssetFinishOffer(2,Alice)')
        part('studio-asset-finish-button').click()
        await vi.waitFor(() => expect(loop.callbacks.size).toBeGreaterThan(0))
        commit()
        await vi.waitFor(() => expect(db.db.characters[0].additionalAssets.map((row) => row[0])).toEqual(['wave']))
        await settle()
        expect(parts('studio-asset-finish')).toHaveLength(0)
        expect(part('studio-asset-clipboard-notice')?.textContent).toBe('studioAssetFinishDone(2)')
    })

    test('a second tap on Finish while the first waits starts no second wait', async () => {
        showCharacter()
        await settle()
        await pickRows('smile')
        await click(part('studio-asset-bulk-cut'))
        await hide()
        openModule = 'M1'
        showModule()
        await settle()
        part('studio-asset-paste').click()
        await vi.waitFor(() => expect(db.db.modules[0].assets.map((row) => row[0])).toEqual(['old', 'smile']))
        await vi.waitFor(() => expect(loop.callbacks.size).toBeGreaterThan(0))
        await hide()
        openModule = null
        showCharacter()
        await settle()
        commit()
        await settle()
        const marksBefore = loop.marks
        const button = part('studio-asset-finish-button')
        button.click()
        await vi.waitFor(() => expect(loop.callbacks.size).toBeGreaterThan(0))
        // The first wait is running; the second tap comes with the lazy modules already loaded.
        button.click()
        await new Promise<void>((resolve) => setTimeout(resolve, 100))
        await settle()
        // Each Finish wait asks for one save; two waits would have raised two marks.
        expect(loop.marks - marksBefore).toBe(1)
        expect(loop.callbacks.size).toBe(1)
        commit()
        await vi.waitFor(() => expect(db.db.characters[0].additionalAssets.map((row) => row[0])).toEqual(['grin', 'wave']))
        // A second wait that the guard let through would end later against the reduced source and replace the notice.
        await new Promise<void>((resolve) => setTimeout(resolve, 300))
        await settle()
        expect(part('studio-asset-clipboard-notice')?.textContent).toBe('studioAssetFinishDone(1)')
    })
})
