// @vitest-environment jsdom
/**
 * The full-screen asset viewer and Copy tag of the Studio asset list: View in the row menu opens a dialog with
 * next and previous over the rows the list shows, Back and Escape close it and hand focus back to the row's menu
 * button, and Copy tag writes the macro that matches the file's kind. The real list runs on the memory doubles.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    getFileSrc: async (path: string, use: string) => `blob:${use}:${path}`,
}))

const db = $state({ db: fixtureDb([]) })
const selection = $state({ selId: 0 })
const quickSettings = $state({ open: true })

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const stores = {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
        clearCharEmotionCache: () => {},
    }
    return {
        ...stores,
        get DBState() { return db },
        get selIdState() { return selection },
        get QuickSettings() { return quickSettings },
    }
})
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('src/ts/process/moduleRefList', () => ({ moduleListOf: () => [] }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    const call = (key: string) => (...args: (string | number)[]) => `${key}(${args.join(',')})`
    const table: Record<string, unknown> = { sidebarUi: { noAssets: 'noAssets' } }
    for (const key of ['studioAssetEmotionsElsewhere', 'studioAssetRowMenu', 'studioAssetDeletedOne', 'studioStepAssetDeleteOne', 'studioStepAssetRename', 'studioStepAssetMerge', 'studioStepAssetAdd', 'studioAssetFileGone', 'studioAssetFileUnchecked', 'studioAssetViewerPosition']) table[key] = call(key)
    return { language: new Proxy(table, { get: (target, key) => (typeof key === 'symbol' ? undefined : key in target ? target[key] : base[key]) }) }
})

import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { AssetSizeJob, StoredSize } from 'src/ts/studio/assets/assetSizes'
import { resetStudioToastsForTests, retireAssetToasts } from 'src/ts/studio/edit/studioToasts'
import { makeCharacter, makeChat, makeInput, studioDbOf } from 'src/ts/studio/studioFixtures.test-helpers'
import { openStudio, resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { setStudioEnabled } from 'src/ts/studio/studioSwitch.svelte'
import { createToastHost, resetToastHostForTests, type ToastHost } from 'src/ts/toast/toastHost.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks } from '../../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../../ts/studio/history/tests/studioStoreDoubles'
import { assetRow } from '../../../ts/studio/assets/assetFixtures.test-helpers'
import StudioScreen from '../StudioScreen.svelte'
import StudioAssetList, { setSessionAssetSizeJobForTests } from './StudioAssetList.svelte'

// No size is ever read: the production size job is not loaded.
const noSizes: AssetSizeJob = { peek: () => undefined, snapshot: () => new Map<string, StoredSize>(), ensure: async () => true }

function fixtureDb(rows: string[][]) {
    const base = studioDbOf(makeInput({ character: makeCharacter({ chaId: 'A' }) }))
    const chat = { ...makeChat({ id: 'c1', name: 'First chat' }), note: 'n0', fmIndex: 2 }
    const character = { ...base.characters[0], desc: 'd0', alternateGreetings: ['g0'], chats: [chat], additionalAssets: rows, emotionImages: [] as string[][] }
    return { ...base, characters: [character], useAdditionalAssetsPreview: false }
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const displayTarget = { owner: { type: 'character', id: 'A' }, kind: 'display', item: 'A/display:0', from: 'chat' } as const

const THREE = () => [assetRow('a', 'assets/a.png'), assetRow('b', 'assets/b.png'), assetRow('c', 'assets/c.png')]

class ResizeObserverStub {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(): void {
        this.callback([{ contentRect: { width: 1200 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve(): void {}
    disconnect(): void {}
}

let service: OwnerHistoryService
let toastHost: ToastHost
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function install(rows: string[][], configure?: (claim: ReturnType<typeof createClaimDouble>) => void): void {
    db.db = fixtureDb(rows)
    const claim = createClaimDouble()
    configure?.(claim)
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim,
        clock: createFakeClock(),
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
        onLanded: retireAssetToasts,
    })
    setStudioHistoryServiceForTests(service)
}

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
    await drainMicrotasks()
}

function mountInto(component: Parameters<typeof mount>[0], props: Record<string, unknown> = {}): HTMLElement {
    const host = document.createElement('div')
    host.style.position = 'relative'
    document.body.appendChild(host)
    mounted.push({ app: mount(component, { target: host, props }), host })
    flushSync()
    return host
}

async function showList(picker?: { open(): void }): Promise<void> {
    mountInto(StudioAssetList, { chaId: 'A', host: toastHost, ...(picker ? { picker } : {}) })
    await settle()
}

async function showScreen(options: { panel: boolean; target?: Parameters<typeof openStudio>[0] }): Promise<void> {
    openStudio(options.target ?? displayTarget, null)
    mountInto(StudioScreen, { toastHost })
    await settle()
    if (options.panel) {
        part('studio-history-toggle')?.click()
        await settle()
    }
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))
const rowOf = (name: string): HTMLElement => parts('studio-asset-row').find((row) => (row.querySelector('[data-part="studio-asset-name"]') as HTMLInputElement).value === name) as HTMLElement
const moreOf = (name: string): HTMLElement => rowOf(name).querySelector('[data-part="studio-asset-row-more"]') as HTMLElement
const rowNames = () => db.db.characters[0].additionalAssets.map((row) => row[0])

// The two roots a lost focus falls back to: the screen's and the History panel's. Neither may ever take focus.
const rootFocusSpies = () => [part('studio'), part('studio-history')].flatMap((root) => (root ? [vi.spyOn(root, 'focus')] : []))
const expectNoRootFocus = (spies: ReturnType<typeof rootFocusSpies>) => {
    expect(spies.length).toBeGreaterThan(0)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
}

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetBackHandlersForTests()
    resetStudioScreenForTests()
    selection.selId = 0
    studioScreen.chaId = 'A'
    setStudioEnabled(true)
    setSessionAssetSizeJobForTests(noSizes)
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    toastHost = createToastHost({ clock: { now: () => 0, after: () => () => {} } })
    // The chip the detail shows reads the ack's state.
    setStudioVisitAckForTests({ display: 'saved', canRetry: () => false, retry: () => false, noteEdit: () => {}, dispose: () => {} } as never)
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    setSessionAssetSizeJobForTests(undefined)
    resetStudioToastsForTests()
    resetToastHostForTests()
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetBackHandlersForTests()
    resetStudioScreenForTests()
    setStudioEnabled(false)
})


// A timer turn after the settle lets work that was put off to a later task finish before the assertions read the page.
const laterTask = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

async function openMenu(name: string): Promise<void> {
    moreOf(name).focus()
    moreOf(name).click()
    await settle()
}

async function view(name: string): Promise<void> {
    await openMenu(name)
    rowOf(name).querySelector<HTMLElement>('[data-part="studio-asset-menu-view"]')!.click()
    await settle()
}

const viewer = () => part('studio-asset-viewer')
const viewerName = () => part('studio-asset-viewer-name')?.textContent

describe('full-screen viewer', () => {
    test('the row menu offers View, which opens a modal dialog on that file', async () => {
        install(THREE())
        await showList()
        await openMenu('b')
        expect(rowOf('b').querySelector('[data-part="studio-asset-menu-view"]')).not.toBeNull()
        rowOf('b').querySelector<HTMLElement>('[data-part="studio-asset-menu-view"]')!.click()
        await settle()
        expect(viewer()?.getAttribute('role')).toBe('dialog')
        expect(viewer()?.getAttribute('aria-modal')).toBe('true')
        expect(viewerName()).toBe('b')
        expect(part('studio-asset-viewer-position')?.textContent).toContain('2,3')
        expect(part('studio-asset-viewer-image')?.getAttribute('src')).toBe('blob:whole:assets/b.png')
    })

    test('next and previous walk the rows the list shows and stop at the ends', async () => {
        install(THREE())
        await showList()
        await view('a')
        expect((part('studio-asset-viewer-prev') as HTMLButtonElement).disabled).toBe(true)
        part('studio-asset-viewer-next')!.click()
        await settle()
        expect(viewerName()).toBe('b')
        part('studio-asset-viewer-next')!.click()
        await settle()
        expect(viewerName()).toBe('c')
        expect((part('studio-asset-viewer-next') as HTMLButtonElement).disabled).toBe(true)
        part('studio-asset-viewer-prev')!.click()
        await settle()
        expect(viewerName()).toBe('b')
    })

    test('a filtered list is what next and previous walk', async () => {
        install([assetRow('cat1', 'assets/1.png'), assetRow('dog', 'assets/2.png'), assetRow('cat2', 'assets/3.png')])
        await showList()
        const field = document.querySelector<HTMLInputElement>('input[type="search"]') ?? document.querySelector<HTMLInputElement>('[data-part="studio-asset-filter"]')
        expect(field).not.toBeNull()
        field!.value = 'cat'
        field!.dispatchEvent(new Event('input', { bubbles: true }))
        await settle()
        await view('cat1')
        part('studio-asset-viewer-next')!.click()
        await settle()
        expect(viewerName()).toBe('cat2')
    })

    test('Escape closes the viewer and focus returns to the row menu button', async () => {
        install(THREE())
        await showList()
        await view('b')
        viewer()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        await settle()
        await laterTask()
        expect(viewer()).toBeNull()
        expect(document.activeElement).toBe(moreOf('b'))
    })

    test('the Back gesture closes the viewer and leaves the Studio screen open', async () => {
        install(THREE())
        await showList()
        await view('b')
        expect(dispatchBack()).toBe(true)
        await settle()
        await laterTask()
        expect(viewer()).toBeNull()
        expect(part('studio-asset-list')).not.toBeNull()
        expect(document.activeElement).toBe(moreOf('b'))
    })

    test('a viewed row that is deleted elsewhere closes the viewer', async () => {
        install(THREE())
        await showList()
        await view('b')
        db.db.characters[0].additionalAssets = [assetRow('a', 'assets/a.png'), assetRow('c', 'assets/c.png')]
        await settle()
        await laterTask()
        expect(viewer()).toBeNull()
    })
})

describe('Copy tag', () => {
    let written: string[]
    beforeEach(() => {
        written = []
        vi.stubGlobal('navigator', { clipboard: { writeText: async (text: string) => { written.push(text) } } })
    })

    async function copyFromMenu(name: string): Promise<void> {
        await openMenu(name)
        rowOf(name).querySelector<HTMLElement>('[data-part="studio-asset-menu-copy-tag"]')!.click()
        await settle()
        await laterTask()
    }

    test('the tag matches the kind of the file', async () => {
        install([assetRow('pic', 'assets/p.png'), assetRow('song', 'assets/s.mp3', 'mp3'), assetRow('clip', 'assets/c.mp4', 'mp4')])
        await showList()
        await copyFromMenu('pic')
        await copyFromMenu('song')
        await copyFromMenu('clip')
        expect(written).toEqual(['{{image::pic}}', '{{audio::song}}', '{{video::clip}}'])
        expect(part('studio-asset-tag-answer')).not.toBeNull()
    })

    test('a file with no kind of its own has no Copy tag item', async () => {
        install([assetRow('doc', 'assets/d.txt', 'txt')])
        await showList()
        await openMenu('doc')
        expect(rowOf('doc').querySelector('[data-part="studio-asset-menu-copy-tag"]')).toBeNull()
    })

    test('the viewer copies the tag of the file it shows and says so', async () => {
        install([assetRow('pic', 'assets/p.png'), assetRow('song', 'assets/s.mp3', 'mp3')])
        await showList()
        await view('song')
        part('studio-asset-viewer-copy')!.click()
        await settle()
        await laterTask()
        expect(written).toEqual(['{{audio::song}}'])
        expect(part('studio-asset-viewer-copy-answer')).not.toBeNull()
    })

    test('a refused clipboard write is reported, not swallowed', async () => {
        vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied') } } })
        install(THREE())
        await showList()
        await copyFromMenu('a')
        expect(part('studio-asset-tag-answer')?.textContent).toBe('studioAssetTagCopyFailed')
    })
})
