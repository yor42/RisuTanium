// @vitest-environment jsdom

/**
 * The manager surface as App mounts it: the cover, the lazy screen, the Back stack and the covers that open over it.
 * T1.15 (unit, diagnostic): Settings opened and closed over the manager keep its view, its draft and its dialog host node.
 * T1.13 (mounted half): a page that stops offering Utility removes the surface with no alert. A1 and A3 are driven through
 * the real entries and the real Back stack. The width is unmeasured in jsdom, so the screen is in its stacked layout (the
 * phone one) throughout; the split boundary is `managerLayoutOf`'s own test.
 *
 * REAL: the cover, the screen, the list and editor, the preset actions, the Back stack, the manager flag, the page-mode
 * store. MOCKED: `stores.svelte` (a `$state` `DBState` and writable cover flags), the desktop-transport probe, the confirm
 * dialog and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 }, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }) } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { dispatchBack, registerBackHandler, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, managerOpen, openManager } from 'src/ts/manager/managerOpen'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import ManagerCover from './ManagerCover.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

// jsdom lays nothing out and has no ResizeObserver; the stub lets a test report a new clientWidth to the screen's width binding.
let reportResize: ((entries: Array<{ target: Element }>) => void) | null = null
class ResizeObserverStub {
    constructor(callback: (entries: Array<{ target: Element }>) => void) {
        reportResize = callback
    }
    observe() {}
    unobserve() {}
    disconnect() {}
}
let width = 0

function seed(): void {
    DBState.db = {
        taskPresets: [
            { id: 'a', name: 'one', instructions: 'x', model: 'gpt4o' },
            { id: 'b', name: 'two', instructions: 'y', model: 'gpt4o' },
        ],
    } as never
}

function mountCover(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
// Svelte writes inert as a property where the element has one and as an attribute where it does not.
const isInert = (el: HTMLElement) => (el as HTMLElement & { inert?: boolean }).inert === true || el.hasAttribute('inert')
const rows = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLButtonElement>('[data-testid="manager-preset-row"]'))

async function openAndMount(request: Parameters<typeof openManager>[0] = {}): Promise<HTMLElement> {
    const root = mountCover()
    expect(openManager(request)).toBe(true)
    await vi.waitFor(() => expect(byId(root, 'manager-screen')).not.toBeNull(), { timeout: 5000 })
    flushSync()
    return root
}

// The cover loads the screen with a dynamic import; the first transform of its tree is slow, so it is paid once up front.
beforeAll(async () => {
    await import('./ManagerScreen.svelte')
}, 120_000)

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    width = 0
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width })
    seed()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    settingsOpen.set(false)
    studioOpen.set(false)
    closeManager()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    closeManager()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    settingsOpen.set(false)
    studioOpen.set(false)
    vi.unstubAllGlobals()
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

describe('opening', () => {
    test('nothing is mounted until the manager opens', () => {
        const root = mountCover()

        expect(byId(root, 'manager-cover')).toBeNull()
    })

    test('A1: an entry that asks for a new preset adds one and shows its editor', async () => {
        const root = await openAndMount({ tab: 'presets', mode: 'hybrid', newPreset: true })

        expect(DBState.db.taskPresets).toHaveLength(3)
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()
        expect(root.querySelector<HTMLInputElement>('[id$="-name"]')!.value).toBe('')
    })

    test('an entry that focuses a preset shows its editor', async () => {
        const root = await openAndMount({ focusPresetId: 'b' })

        expect(root.querySelector<HTMLInputElement>('[id$="-name"]')!.value).toBe('two')
    })

    test('a plain open shows the list and no editor', async () => {
        const root = await openAndMount()

        expect(rows(root).map((row) => row.textContent)).toEqual([expect.stringContaining('one'), expect.stringContaining('two')])
        expect(byId(root, 'manager-preset-editor')).toBeNull()
    })

    test('A6 / T1.13: a page that stops offering Utility removes the surface, with no alert', async () => {
        const root = await openAndMount()

        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        flushSync()

        expect(get(managerOpen)).toBe(false)
        expect(byId(root, 'manager-cover')).toBeNull()
    })
})

describe('the split layout', () => {
    test('A3: from 720 px the list and the editor show together, and Back closes the manager at once', async () => {
        width = 800
        const root = await openAndMount({ focusPresetId: 'a' })

        expect(byId(root, 'manager-screen')!.dataset.layout).toBe('split')
        expect(byId(root, 'manager-list-pane')).not.toBeNull()
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(managerOpen)).toBe(false)
    })

    // jsdom computes no layout, so this pins the class: a scrolling pane that is not positioned leaves its visually hidden
    // inputs positioned against the page, which then scrolls on Android when a field is brought above the soft keyboard.
    test('every scrolling pane is the containing block of its positioned descendants', async () => {
        width = 800
        const root = await openAndMount({ focusPresetId: 'a' })
        const panes = [byId(root, 'manager-list-pane')!, byId(root, 'manager-editor-pane')!]
        byId(root, 'manager-tab-assistants')!.click()
        flushSync()
        panes.push(byId(root, 'manager-assistants-pane')!)
        for (const pane of panes) {
            expect(pane.classList.contains('overflow-y-auto'), pane.dataset.testid).toBe(true)
            expect(pane.classList.contains('relative'), pane.dataset.testid).toBe(true)
        }
    })
})

describe('Back at a phone width (stacked)', () => {
    test('A3: Back goes editor, list, close', async () => {
        const root = await openAndMount()
        expect(byId(root, 'manager-screen')!.dataset.layout).toBe('stack')

        rows(root)[1].click()
        flushSync()
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()
        expect(byId(root, 'manager-list-pane')).toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-preset-editor')).toBeNull()
        expect(byId(root, 'manager-list-pane')).not.toBeNull()
        expect(get(managerOpen)).toBe(true)

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(managerOpen)).toBe(false)
        expect(byId(root, 'manager-cover')).toBeNull()
    })

    test('the header button steps back the same way', async () => {
        const root = await openAndMount()
        rows(root)[0].click()
        flushSync()

        byId(root, 'manager-back')!.click()
        flushSync()
        expect(byId(root, 'manager-list-pane')).not.toBeNull()

        byId(root, 'manager-back')!.click()
        flushSync()
        expect(get(managerOpen)).toBe(false)
    })

    test('a deleted preset leaves the editor for the list', async () => {
        const root = await openAndMount({ focusPresetId: 'a' })

        DBState.db.taskPresets!.splice(0, 1)
        flushSync()

        expect(byId(root, 'manager-preset-editor')).toBeNull()
        expect(byId(root, 'manager-list-pane')).not.toBeNull()
    })
})

describe('a cover over the manager', () => {
    test('T1.15: Settings opened and closed over it keep the view, the draft and the host node', async () => {
        const root = await openAndMount({ focusPresetId: 'a' })
        const host = byId(root, 'manager-dialog-host')!
        const editor = byId(root, 'manager-preset-editor')!
        const name = root.querySelector<HTMLInputElement>('[id$="-name"]')!
        name.value = 'half typed'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()

        settingsOpen.set(true)
        flushSync()
        const cover = byId(root, 'manager-cover')!
        expect(cover.style.display).toBe('none')
        expect(isInert(cover)).toBe(true)

        settingsOpen.set(false)
        flushSync()

        expect(byId(root, 'manager-cover')).toBe(cover)
        expect(cover.style.display).toBe('contents')
        expect(isInert(cover)).toBe(false)
        expect(byId(root, 'manager-dialog-host')).toBe(host)
        expect(byId(root, 'manager-preset-editor')).toBe(editor)
        expect(root.querySelector<HTMLInputElement>('[id$="-name"]')).toBe(name)
        expect(name.value).toBe('half typed')
        expect(DBState.db.taskPresets![0].name).toBe('half typed')
    })

    test('a width measured while visible survives the cover hiding the manager, and Back goes to the cover first', async () => {
        width = 800
        const root = await openAndMount()
        rows(root)[0].click()
        flushSync()
        expect(byId(root, 'manager-screen')!.dataset.layout).toBe('split')
        const closeSettings = vi.fn(() => { settingsOpen.set(false); return true })
        const unregister = registerBackHandler(closeSettings)

        settingsOpen.set(true)
        width = 0
        reportResize!([{ target: byId(root, 'manager-screen')! }])
        flushSync()
        expect(byId(root, 'manager-cover')!.style.display).toBe('none')
        expect(byId(root, 'manager-screen')!.dataset.layout).toBe('split')

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(closeSettings).toHaveBeenCalledTimes(1)
        expect(get(managerOpen)).toBe(true)
        unregister()
    })

    test('T1.15: Studio opened and closed over it does the same', async () => {
        const root = await openAndMount({ focusPresetId: 'a' })
        const editor = byId(root, 'manager-preset-editor')!

        studioOpen.set(true)
        flushSync()
        expect(isInert(byId(root, 'manager-cover')!)).toBe(true)
        studioOpen.set(false)
        flushSync()

        expect(byId(root, 'manager-preset-editor')).toBe(editor)
    })
})
