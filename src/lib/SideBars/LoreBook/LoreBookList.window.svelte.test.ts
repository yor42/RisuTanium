// @vitest-environment happy-dom

/**
 * `LoreBookList.svelte` with a long lorebook: only the rows near the view are in the page, an
 * open row stays mounted, and a drag-reorder writes the dragged entry to its new place in the
 * whole array. Mounts the REAL list and rows; `sortablejs` is a recorder whose `onEnd` the test
 * calls after moving the DOM row the way a drag does. "regression reproducer:" titles fail
 * against the list that mounted every entry.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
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
async function mountList(extra: { externalLoreBooks?: loreBook[] } = {}): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(LoreBookList, { target, props: { submenu: 0, ...extra } }) as unknown as Record<string, unknown>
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

class FakeResizeObserver {
    static instances: FakeResizeObserver[] = []
    observed = new Set<Element>()
    constructor(readonly callback: (records: unknown[]) => void) {
        FakeResizeObserver.instances.push(this)
    }
    observe(target: Element) {
        this.observed.add(target)
    }
    unobserve(target: Element) {
        this.observed.delete(target)
    }
    disconnect() {
        this.observed.clear()
    }
    report(target: Element, height: number) {
        this.callback([{ target, borderBoxSize: [{ blockSize: height }], contentRect: { height } }])
    }
}

/**
 * The layout the user sees after a drop of a long, measured list. `scroll` is a test variable that a
 * drop never changes (the scroll position is not written by the list); a row's wrapper is reported at
 * its entity's height, so the DOM walk below places rows where a browser would while the spacers carry
 * whatever the list's layout computed. The claim: the layout equals the true layout of the new order;
 * a short drop keeps the first visible entry and its offset exactly.
 */
describe('the windowed lorebook list keeps its place across a drop', () => {
    const BASE_PX = 40
    const BAND_PX = 600
    let scroll = 0
    let heightOf = new Map<string, number>()
    const sized = (comment: string) => heightOf.get(comment) ?? BASE_PX
    const globalLore = () => DBState.db.characters[0].globalLore
    const commentAt = (idx: number) => globalLore()[idx]?.comment ?? ''

    const listOf = (count: number, patch: Record<number, Partial<loreBook>> = {}) =>
        Array.from({ length: count }, (_, i) => entry(patch[i]?.comment ?? `x${i}`, patch[i] ?? {}))

    const rowIdx = (el: Element): number => parseInt(el.querySelector('[data-risu-idx]')?.getAttribute('data-risu-idx') ?? '-1')
    const rootList = (target: HTMLElement) => target.querySelector('[data-window-list][data-show-folder=""]') as HTMLElement
    const wrapperOf = (target: HTMLElement, idx: number) =>
        Array.from(rootList(target).children).find((c) => c.getAttribute('data-window-key') === String(idx)) as HTMLElement | undefined
    const rootSortable = () => [...sortables.created].reverse().find((s) => s.el.getAttribute('data-show-folder') === '' && s.el.isConnected)!

    type Piece = { kind: 'spacer' | 'row'; idx: number; start: number; end: number }
    function walk(target: HTMLElement): Piece[] {
        const pieces: Piece[] = []
        let pos = 0
        for (const child of Array.from(rootList(target).children)) {
            const spacer = child.hasAttribute('data-window-spacer')
            const idx = spacer ? -1 : rowIdx(child)
            const height = spacer ? parseFloat((child as HTMLElement).style.height) : sized(commentAt(idx))
            pieces.push({ kind: spacer ? 'spacer' : 'row', idx, start: pos, end: pos + height })
            pos += height
        }
        return pieces
    }
    const rowCount = (target: HTMLElement) => walk(target).filter((p) => p.kind === 'row').length
    // The entity under the viewport top and how far its top sits from it; null when a spacer covers the top.
    function firstVisible(target: HTMLElement): { entity: string; offset: number } | null {
        const piece = walk(target).find((p) => p.end > scroll)
        return piece && piece.kind === 'row' ? { entity: commentAt(piece.idx), offset: piece.start - scroll } : null
    }
    // The same answer from the data alone: every shown row stacked at its entity's true height.
    function oracle(): { entity: string; offset: number } | null {
        let pos = 0
        for (const book of globalLore()) {
            if (book.folder) continue
            const end = pos + sized(book.comment)
            if (end > scroll) return { entity: book.comment, offset: pos - scroll }
            pos = end
        }
        return null
    }
    const positionOf = (target: HTMLElement, idx: number) => {
        const piece = walk(target).find((p) => p.kind === 'row' && p.idx === idx)
        return piece ? piece.start - scroll : null
    }
    const topSpacerPx = (target: HTMLElement) => {
        const first = walk(target)[0]
        return first && first.kind === 'spacer' ? first.end - first.start : 0
    }

    function measureAll(): void {
        for (const observer of FakeResizeObserver.instances) {
            for (const el of Array.from(observer.observed)) {
                if (el.isConnected && el.hasAttribute('data-window-key')) {
                    observer.report(el, sized(commentAt(rowIdx(el))))
                }
            }
        }
    }
    async function settle(): Promise<void> {
        for (let round = 0; round < 3; round++) {
            flushSync()
            await Promise.resolve()
            await Promise.resolve()
            runFrames()
        }
    }
    // Steps like a real scroll so every row above has been mounted and measured when it stops; the real
    // widen wait runs once, after the last step.
    async function scrollTo(to: number): Promise<void> {
        while (scroll !== to) {
            scroll = scroll < to ? Math.min(scroll + 480, to) : Math.max(scroll - 480, to)
            window.dispatchEvent(new Event('scroll'))
            await settle()
            measureAll()
            await settle()
            measureAll()
            await settle()
        }
        await new Promise((r) => setTimeout(r, 200))
        await settle()
    }

    type Sample = { rows: number; first: { entity: string; offset: number } | null }
    // `after === null` is a touch with no move. Samples are taken while the drop is still settling.
    async function drop(target: HTMLElement, from: number, after: number | null, samples: Sample[] = []): Promise<void> {
        const sortable = rootSortable()
        const moved = wrapperOf(target, from)!
        const anchor = after === null ? undefined : wrapperOf(target, after)!
        sortable.options.onStart({ item: moved })
        anchor?.after(moved)
        let finished = false
        const pending = sortable.options.onEnd({ from: sortable.el, to: sortable.el, item: moved }).finally(() => { finished = true })
        while (!finished) {
            flushSync()
            samples.push({ rows: rowCount(target), first: firstVisible(target) })
            await Promise.resolve()
            flushSync()
            samples.push({ rows: rowCount(target), first: firstVisible(target) })
            await new Promise((r) => setTimeout(r, 0))
        }
        await pending
        flushSync()
        runFrames()
    }

    beforeEach(() => {
        scroll = 0
        heightOf = new Map()
        FakeResizeObserver.instances = []
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
        setWindowGeometryForTests({
            rectOf: (el) => (el.hasAttribute('data-window-list') ? { top: -scroll, height: 0 } : { top: 0, height: BAND_PX }),
            viewport: () => BAND_PX,
            scrollBy: () => {},
            schedule: (callback) => {
                frames.push(callback)
                return () => { frames = frames.filter((frame) => frame !== callback) }
            },
        })
    })
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    const TIMEOUT = 60000

    test('regression reproducer: a deep drop keeps the first visible entry and its offset, the dropped entry stays in the band', async () => {
        installDb(listOf(3000))
        const target = await mountList()
        await scrollTo(20000)
        expect(firstVisible(target)).toEqual(oracle())
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })

        await drop(target, 505, 507)
        expect(names()[507]).toBe('x505')
        // Sample A: before any row is measured again.
        expect(rowCount(target)).toBeGreaterThan(0)
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
        const placedA = positionOf(target, 507)
        expect(placedA).not.toBeNull()
        expect(placedA!).toBeGreaterThanOrEqual(0)
        expect(placedA!).toBeLessThan(BAND_PX)

        // Sample B: after the mounted rows are measured.
        measureAll()
        await settle()
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
        expect(positionOf(target, 507)).toBe(placedA)
    }, TIMEOUT)

    test('regression reproducer: consecutive drops show the same place at every sample with a mounted row', async () => {
        installDb(listOf(3000))
        const target = await mountList()
        await scrollTo(20000)
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })

        const samples: Sample[] = []
        await drop(target, 505, 507, samples)
        measureAll()
        await settle()
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
        await drop(target, 510, 512, samples)
        measureAll()
        await settle()
        const seen = samples.filter((s) => s.rows > 0)
        expect(seen.length).toBeGreaterThan(2)
        for (const sample of seen) {
            expect(sample.first).toEqual({ entity: 'x500', offset: 0 })
        }
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
    }, TIMEOUT)

    test('regression reproducer: a touch with no move keeps the place (position part)', async () => {
        installDb(listOf(3000))
        const target = await mountList()
        await scrollTo(20000)
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
        await drop(target, 505, null)
        expect(names()[505]).toBe('x505')
        expect(rowCount(target)).toBeGreaterThan(0)
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
    }, TIMEOUT)

    test('guard: a touch with no move binds a new drag to the live list element (passes before and after)', async () => {
        installDb(listOf(3000))
        const target = await mountList()
        await scrollTo(20000)
        const before = sortables.created.length
        await drop(target, 505, null)
        expect(sortables.created.length).toBeGreaterThan(before)
        expect(lastSortable().el).toBe(target.querySelector('[data-window-list]'))
        expect(lastSortable().el.isConnected).toBe(true)
    }, TIMEOUT)

    test('regression reproducer: entities of different heights keep the first visible entry and offset across a drop', async () => {
        for (let i = 0; i < 3000; i++) {
            heightOf.set(`x${i}`, i % 2 === 0 ? 30 : 50)
        }
        installDb(listOf(3000))
        const target = await mountList()
        await scrollTo(20000)
        expect(firstVisible(target)).toEqual(oracle())
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })

        await drop(target, 505, 520)
        expect(names()[520]).toBe('x505')
        expect(rowCount(target)).toBeGreaterThan(0)
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
        measureAll()
        await settle()
        expect(firstVisible(target)).toEqual({ entity: 'x500', offset: 0 })
    }, TIMEOUT)

    // A folder regroup shifts the keys of the shown rows between two hidden children; a tall entity at
    // that boundary is what a heights map keyed by position alone gets wrong. The external variant
    // changes the owner's array in place, so the heights have to be carried before that write.
    for (const external of [false, true]) {
        test(`regression reproducer: a folder regroup that shifts the rows above the view keeps the place${external ? ' (externalLoreBooks)' : ''}`, async () => {
            heightOf.set('tall', 300)
            installDb(listOf(3000, {
                480: { comment: 'F', mode: 'folder', key: 'folder:a' },
                481: { comment: 'c1', folder: 'folder:a' },
                482: { comment: 'tall' },
                700: { comment: 'c2', folder: 'folder:a' },
            }))
            const target = await mountList(external ? { externalLoreBooks: globalLore() } : {})
            await scrollTo(20000)
            const before = firstVisible(target)
            expect(before).not.toBeNull()
            expect(before).toEqual(oracle())

            await drop(target, 505, 507)
            // The regroup pulled the later child up behind its folder, so the tall entity moved down one.
            expect(commentAt(482)).toBe('c2')
            expect(commentAt(483)).toBe('tall')
            expect(rowCount(target)).toBeGreaterThan(0)
            expect(firstVisible(target)).toEqual(before)
            measureAll()
            await settle()
            expect(firstVisible(target)).toEqual(before)
        }, TIMEOUT)
    }

    test('regression reproducer: a long drop of a tall entity leaves the true layout, and the entity keeps its height', async () => {
        heightOf.set('x505', 300)
        installDb(listOf(3000))
        const target = await mountList()
        await scrollTo(20000)
        expect(firstVisible(target)).toEqual(oracle())
        const sortable = rootSortable()
        const dragged = wrapperOf(target, 505)!
        sortable.options.onStart({ item: dragged })
        await scrollTo(28000)
        expect(firstVisible(target)).toEqual(oracle())
        wrapperOf(target, 700)!.after(dragged)
        await sortable.options.onEnd({ from: sortable.el, to: sortable.el, item: dragged })
        flushSync()
        runFrames()

        expect(commentAt(700)).toBe('x505')
        expect(rowCount(target)).toBeGreaterThan(0)
        expect(firstVisible(target)).toEqual(oracle())

        // The band jumps with no new measurement: rows above the new window come from stored heights.
        scroll = 29200
        window.dispatchEvent(new Event('scroll'))
        await settle()
        const rows = walk(target).filter((p) => p.kind === 'row')
        expect(rows.length).toBeGreaterThan(0)
        let above = 0
        for (let j = 0; j < rows[0].idx; j++) {
            above += sized(commentAt(j))
        }
        expect(topSpacerPx(target)).toBe(above)
    }, TIMEOUT)

    test('an opened folder above the view stays mounted (guard, passes before and after) and the place is kept across a drop (reproducer)', async () => {
        heightOf.set('open', 300)
        installDb(listOf(3000, { 100: { comment: 'open', mode: 'folder', key: 'folder:o' } }))
        const target = await mountList()
        await scrollTo(3700)
        ;(wrapperOf(target, 100)!.querySelector('button') as HTMLButtonElement).click()
        flushSync()
        await scrollTo(20000)
        expect(target.querySelector('[data-risu-idx="100"]')).not.toBeNull()
        const before = firstVisible(target)
        expect(before).not.toBeNull()
        expect(before).toEqual(oracle())

        await drop(target, 505, 507)
        expect(target.querySelector('[data-risu-idx="100"]')).not.toBeNull()
        expect(rowCount(target)).toBeGreaterThan(0)
        expect(firstVisible(target)).toEqual(before)
        measureAll()
        await settle()
        expect(firstVisible(target)).toEqual(before)
    }, TIMEOUT)

    test('guard: a drop at the top of the list keeps the first entry (passes before and after)', async () => {
        installDb(listOf(3000))
        const target = await mountList()
        await settle()
        expect(firstVisible(target)).toEqual({ entity: 'x0', offset: 0 })
        await drop(target, 5, 7)
        expect(firstVisible(target)).toEqual({ entity: 'x0', offset: 0 })
        measureAll()
        await settle()
        expect(firstVisible(target)).toEqual({ entity: 'x0', offset: 0 })
    }, TIMEOUT)

    test('guard: heights of rows that were removed and added again are not reused (passes before and after)', async () => {
        installDb(listOf(200))
        const target = await mountList()
        await scrollTo(7400)
        await scrollTo(0)
        globalLore().splice(100)
        flushSync()
        await tick()
        globalLore().push(...Array.from({ length: 100 }, (_, i) => entry(`x${100 + i}`)))
        flushSync()
        await tick()
        await settle()
        const pieces = walk(target)
        const last = pieces[pieces.length - 1]
        expect(last.kind).toBe('spacer')
        const mounted = pieces.filter((p) => p.kind === 'row')
        let below = 0
        for (let j = mounted[mounted.length - 1].idx + 1; j < 200; j++) {
            below += j < 100 ? BASE_PX : 48
        }
        expect(last.end - last.start).toBe(below)
    }, TIMEOUT)

    test('guard: a short list reorders by a drop and keeps every row mounted (passes before and after)', async () => {
        installDb(listOf(20))
        const target = await mountList()
        const sortable = lastSortable()
        const wrappers = wrappersOf(sortable.el)
        sortable.options.onStart({ item: wrappers[0] })
        wrappers[2].after(wrappers[0])
        await sortable.options.onEnd({ from: sortable.el, to: sortable.el, item: wrappers[0] })
        flushSync()
        expect(names().slice(0, 4)).toEqual(['x1', 'x2', 'x0', 'x3'])
        expect(target.querySelectorAll('[data-risu-idx]').length).toBe(20)
    }, TIMEOUT)
})
