// @vitest-environment happy-dom

/**
 * `LoreBookList.svelte` with a long lorebook: only the rows near the view are in the page, an
 * open row stays mounted, and a drag-reorder writes the dragged entry to its new place in the
 * whole array. Mounts the REAL list and rows; `sortablejs` is a recorder whose `onEnd` the test
 * calls after moving the DOM row the way a drag does. "regression reproducer:" titles fail
 * against the list that mounted every entry.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Database, loreBook } from 'src/ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from 'src/ts/platform'
import { language } from 'src/lang'

//#region module mocks

const confirms = vi.hoisted(() => {
    const pending: Array<{ message: string, settle: (answer: boolean) => void }> = []
    return {
        pending,
        ask: (message: string) => new Promise<boolean>((settle) => { pending.push({ message, settle }) }),
    }
})

const sortables = vi.hoisted(() => ({ created: [] as Array<{ el: HTMLElement, options: Record<string, unknown> & { onEnd: (evt: unknown) => Promise<void>, onStart: (evt: unknown) => void }, destroy: () => void }> }))

vi.mock('sortablejs/modular/sortable.core.esm.js', () => ({
    default: {
        create: (el: HTMLElement, options: never) => {
            const entry = { el, options, destroy() {} }
            sortables.created.push(entry)
            return entry
        },
    },
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const stub: Record<string, unknown> = {
        forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
        checkCharOrder: vi.fn(),
        requiresFullEncoderReload: { state: false },
        AppendableBuffer: class {}, VirtualWriter: class {}, LocalWriter: class {}, BlankWriter: class {},
        changeChatTo: vi.fn(), downloadFile: vi.fn(), openURL: vi.fn(), loadAsset: vi.fn(), saveAsset: vi.fn(),
        readImage: vi.fn(), globalFetch: vi.fn(), fetchNative: vi.fn(), toGetter: vi.fn((o: unknown) => o),
        aiWatermarkingLawApplies: vi.fn(() => false), aiLawApplies: vi.fn(() => false),
        hubURL: '', getFetchLogs: vi.fn(() => []), getFetchData: vi.fn(() => ({})),
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/globalApi.svelte')
})

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = {
        alertConfirm: confirms.ask,
        alertStore: writable({ type: 'none', msg: '' }),
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/storage/database.svelte'), async (importOriginal) => {
    const actual = await importOriginal()
    const { DBState } = await import('src/ts/stores.svelte')
    return { ...actual, getDatabase: vi.fn((_o?: { snapshot?: boolean }) => DBState.db) }
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false, isNodeServer: false, isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'), getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(),
    remove: vi.fn(), readDir: vi.fn(async () => []), BaseDirectory: { AppData: 0 },
}))

vi.mock('src/ts/tokenizer', () => ({ tokenizeAccurate: vi.fn(async () => 0) }))

// The detail editor's text area pulls in the highlighter and the hotkey table, which an
// entry's delete button never touches.
vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({
    default: () => {},
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        MobileGUIStack: writable([]), CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }), MobileSearch: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { state: -1 }, SettingsMenuIndex: writable(0), ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false), botMakerMode: writable(false), DynamicGUI: writable(false),
        sideBarClosing: writable(false), sideBarStore: writable({ tab: 0 }), PlaygroundStore: writable({ open: false }),
        QuickSettings: writable([]), additionalHamburgerMenu: writable([]), CharConfigSubMenu: writable(0),
        MobileGUI: writable(false), hypaV3ModalOpen: writable(false), ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false), alertGenerationInfoStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

//#endregion
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import LoreBookList from './LoreBookList.svelte'

const ROWS = 300
let frames: (() => void)[] = []
function runFrames(): void {
    const pending = frames
    frames = []
    for (const frame of pending) frame()
    flushSync()
}

function entry(comment: string, extra: Partial<loreBook> = {}): loreBook {
    return {
        key: 'k' + comment, comment, content: '', mode: 'normal', insertorder: 100,
        alwaysActive: false, secondkey: '', selective: false, ...extra,
    } as loreBook
}

function installDb(globalLore: loreBook[]): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: ['c0'], hideAllImages: false,
        loreBook: [{ data: [] }], loreBookPage: 0,
        characters: [{
            chaId: 'c0', name: 'c0', type: 'character', image: '', creatorNotes: '', chatPage: 0, lastInteraction: 0,
            globalLore, chats: [{ id: 'chat', message: [], note: '', name: '', localLore: [] }],
        }],
    } as unknown as Database
    selectedCharID.set(0)
}

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []
async function mountList(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(LoreBookList, { target, props: { submenu: 0 } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    await Promise.resolve()
    flushSync()
    runFrames()
    return target
}

const lastSortable = () => sortables.created[sortables.created.length - 1]
const names = () => DBState.db.characters[0].globalLore.map((l) => l.comment)
const wrappersOf = (el: HTMLElement) => Array.from(el.children).filter((c) => c.hasAttribute('data-window-key'))

beforeEach(() => {
    frames = []
    sortables.created.length = 0
    setWindowGeometryForTests({
        rectOf: () => ({ top: 0, height: 600 }),
        viewport: () => 600,
        scrollBy: () => {},
        schedule: (callback) => {
            frames.push(callback)
            return () => { frames = frames.filter((frame) => frame !== callback) }
        },
    })
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    setWindowGeometryForTests(undefined)
    document.body.innerHTML = ''
})

const many = () => Array.from({ length: ROWS }, (_, i) => entry(`x${i}`))

describe('the windowed lorebook list', () => {
    test('regression reproducer: 300 entries mount only the rows near the view', async () => {
        installDb(many())
        const target = await mountList()
        const count = target.querySelectorAll('[data-risu-idx]').length
        expect(count).toBeGreaterThan(0)
        expect(count).toBeLessThan(60)
    })

    test('guard: a short list mounts every entry (passes before and after)', async () => {
        installDb(many().slice(0, 20))
        const target = await mountList()
        expect(target.querySelectorAll('[data-risu-idx]').length).toBe(20)
    })

    test('guard: an open entry stays mounted far outside the view (passes on the unwindowed list too)', async () => {
        installDb(many())
        const target = await mountList()
        const first = target.querySelector('[data-risu-idx="0"] button') as HTMLButtonElement
        first.click()
        flushSync()
        // The band moves away from row 0: every other row is outside it.
        setWindowGeometryForTests({
            rectOf: () => ({ top: -100000, height: 600 }),
            viewport: () => 600,
            scrollBy: () => {},
            schedule: (callback) => { frames.push(callback); return () => {} },
        })
        runFrames()
        runFrames()
        expect(target.querySelector('[data-risu-idx="0"]')).not.toBeNull()
    })

    test('regression reproducer: a drag-reorder of a mounted row moves that entry in the whole array', async () => {
        installDb(many())
        const target = await mountList()
        const sortable = lastSortable()
        expect(sortable.options.draggable).toBe('[data-window-key]')
        const wrappers = wrappersOf(sortable.el)
        sortable.options.onStart({ item: wrappers[0] })
        // Row 0 is dropped after row 2.
        wrappers[2].after(wrappers[0])
        await sortable.options.onEnd({ from: sortable.el, to: sortable.el, item: wrappers[0] })
        flushSync()
        const after = names()
        expect(after.length).toBe(ROWS)
        expect(after.slice(0, 4)).toEqual(['x1', 'x2', 'x0', 'x3'])
        expect(new Set(after).size).toBe(ROWS)
    })

    test('regression reproducer: after a drop the re-created list still mounts rows, binds the drag and follows a band move', async () => {
        installDb(many())
        const target = await mountList()
        const sortable = lastSortable()
        const wrappers = wrappersOf(sortable.el)
        sortable.options.onStart({ item: wrappers[0] })
        wrappers[2].after(wrappers[0])
        await sortable.options.onEnd({ from: sortable.el, to: sortable.el, item: wrappers[0] })
        flushSync()
        await Promise.resolve()
        runFrames()
        runFrames()
        await new Promise((r) => setTimeout(r, 20))
        runFrames()

        expect(names().slice(0, 4)).toEqual(['x1', 'x2', 'x0', 'x3'])
        const count = target.querySelectorAll('[data-risu-idx]').length
        expect(count).toBeGreaterThan(0)
        expect(count).toBeLessThan(60)
        const lists = Array.from(target.querySelectorAll('[data-window-list]'))
        expect(lists.length).toBe(1)
        expect(lastSortable().el).toBe(lists[0])

        // The band moves to row 200 of the re-created list.
        setWindowGeometryForTests({
            rectOf: () => ({ top: -9600, height: 600 }),
            viewport: () => 600,
            scrollBy: () => {},
            schedule: (callback) => { frames.push(callback); return () => {} },
        })
        window.dispatchEvent(new Event('scroll'))
        runFrames()
        runFrames()
        expect(target.querySelector('[data-risu-idx="200"]')).not.toBeNull()
        expect(target.querySelector('[data-risu-idx="0"]')).toBeNull()
    })

    test('guard: a drop into an empty folder list gives the entry that folder and keeps the order otherwise', async () => {
        const list = [entry('F', { mode: 'folder', key: 'folder:a' }), entry('b'), entry('c')]
        installDb(list)
        const target = await mountList()
        const sortable = lastSortable()
        const wrappers = wrappersOf(sortable.el)
        const innerList = document.createElement('div')
        innerList.setAttribute('data-show-folder', 'folder:a')
        document.body.appendChild(innerList)
        sortable.options.onStart({ item: wrappers[1] })
        innerList.appendChild(wrappers[1])
        await sortable.options.onEnd({ from: sortable.el, to: innerList, item: wrappers[1] })
        flushSync()
        expect(names()).toEqual(['F', 'b', 'c'])
        expect(DBState.db.characters[0].globalLore[1].folder).toBe('folder:a')
        expect(target.querySelectorAll('[data-risu-idx="1"]').length).toBe(0)
    })

    test('regression reproducer: a list that starts empty gets its drag once entries are added', async () => {
        installDb([])
        await mountList()
        const before = sortables.created.length
        DBState.db.characters[0].globalLore.push(entry('a'), entry('b'))
        flushSync()
        await new Promise((r) => setTimeout(r, 20))
        expect(sortables.created.length).toBeGreaterThan(before)
        expect(sortables.created[sortables.created.length - 1].el.isConnected).toBe(true)
    })

    test('regression reproducer: crossing 60 rows in either direction binds the drag to the new list element', async () => {
        installDb(many().slice(0, 60))
        const target = await mountList()
        const lists = () => Array.from(target.querySelectorAll('[data-window-list]'))
        expect(lastSortable().el.isConnected).toBe(true)
        DBState.db.characters[0].globalLore.push(entry('extra'))
        flushSync()
        await new Promise((r) => setTimeout(r, 20))
        expect(lists().length).toBe(1)
        expect(lastSortable().el).toBe(lists()[0])
        DBState.db.characters[0].globalLore.pop()
        flushSync()
        await new Promise((r) => setTimeout(r, 20))
        expect(lastSortable().el).toBe(lists()[0])
    })
})
