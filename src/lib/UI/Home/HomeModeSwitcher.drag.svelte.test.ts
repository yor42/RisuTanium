// @vitest-environment jsdom

/**
 * `HomeModeSwitcher.svelte` touch drag: pointerdown/-move/-up/-cancel bubble from an option to the track, a touch
 * drag slides the thumb (`--pill-drag`, `data-dragging`) and a release activates the nearest option.
 *
 * Classes (plan "Required tests"): R = regression reproducer (the base has no drag), G = compatibility guard that
 * may pass on the base. Every test that asserts the absence of an action first asserts the positive mid-drag
 * precondition (`data-dragging` set after a qualifying move and a non-zero thumb offset), so the absence is
 * not satisfied by a drag that never started (Gate 1 amendment 1).
 *
 * jsdom has no layout and no real pointer capture: option rectangles are mocked and PointerEvents are dispatched at
 * an option so they bubble to the track, as the pressed option receives them under implicit touch capture. Nothing
 * here proves Android WebView arbitration; the device rows own that.
 *
 * MOCKED: `src/ts/stores.svelte` is reduced to a `$state` `DBState`; `hybridEntry.openUtilityEntry` is a spy;
 * `getBoundingClientRect` of each option. REAL: the toast host, `utilityVisible`, the pill gesture helpers.
 */

import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'

type ModeFields = { visibleModes: string[]; hideUnusedModes: boolean; lastHomeMode?: string }

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false } as ModeFields,
    })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

const h = vi.hoisted(() => ({ desktop: true, built: ['rp', 'hybrid'] as string[] }))

// Utility is built as Home content, so its tap switches. These tests pin the open path of a navigable mode that is not
// built, so the built list is faked to Roleplay and Hybrid (the real list is pinned in homeSwitcher.test.ts).
vi.mock('./homeSwitcher', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./homeSwitcher')>()),
    get BUILT_HOME_MODES() {
        return h.built as import('src/ts/storage/homeModes').HomeMode[]
    },
}))

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))

vi.mock('src/lib/Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/lib/Utility/hybridEntry')>()),
    openUtilityEntry: vi.fn(async () => false),
    openHybridEntry: vi.fn(async () => false),
}))

import { DBState } from 'src/ts/stores.svelte'
import { openUtilityEntry } from 'src/lib/Utility/hybridEntry'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import HomeModeSwitcher from './HomeModeSwitcher.svelte'
import { homeMode } from './homeMode.svelte'

// Test environments without a PointerEvent still need pointerId and pointerType on the events.
if (typeof globalThis.PointerEvent === 'undefined') {
    class PointerEventPolyfill extends MouseEvent {
        pointerId: number
        pointerType: string
        constructor(type: string, init: PointerEventInit = {}) {
            super(type, init)
            this.pointerId = init.pointerId ?? 0
            this.pointerType = init.pointerType ?? ''
        }
    }
    Object.defineProperty(globalThis, 'PointerEvent', { value: PointerEventPolyfill, configurable: true })
}

const mountedInstances: unknown[] = []

function mountSwitcher(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedInstances.push(mount(HomeModeSwitcher, { target }))
    flushSync()
    return target
}

function option(root: ParentNode, mode: string): HTMLButtonElement {
    const found = root.querySelector<HTMLButtonElement>(`[data-part="home-mode-option"][data-mode="${mode}"]`)
    if (!found) {
        throw new Error(`option ${mode} not found`)
    }
    return found
}

const trackOf = (root: ParentNode) => root.querySelector<HTMLElement>('[data-part="home-mode-switch"]')!
const thumbOf = (root: ParentNode) => root.querySelector<HTMLElement>('[data-part="home-mode-thumb"]')!
const db = (): ModeFields => DBState.db as unknown as ModeFields

/** Option centres with the default rectangles: three 100 px segments with a 2 px gap. */
const C = { rp: 50, hybrid: 152, utility: 254 }

/** Mocks the layout: each option reports `[left, width]`. */
function setRects(root: ParentNode, rects: Array<[number, number]>): void {
    const options = Array.from(root.querySelectorAll<HTMLElement>('[data-part="home-mode-option"]'))
    options.forEach((el, index) => {
        const [left, width] = rects[index]
        el.getBoundingClientRect = () => ({
            x: left, y: 0, left, top: 0, width, height: 44, right: left + width, bottom: 44, toJSON: () => ({}),
        })
    })
}

function mountWithRects(rects: Array<[number, number]> = [[0, 100], [102, 100], [204, 100]]): HTMLElement {
    const root = mountSwitcher()
    setRects(root, rects)
    return root
}

type FireOptions = { id?: number; type?: string; y?: number }

function fire(target: Element, type: string, x: number, o: FireOptions = {}): void {
    target.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: o.y ?? 10,
        pointerId: o.id ?? 1,
        pointerType: o.type ?? 'touch',
    }))
    flushSync()
}

const click = (el: HTMLElement) => { el.click(); flushSync() }

/** Presses `from` at its centre, then moves through `xs`, all dispatched at `from`. */
function press(root: ParentNode, from: keyof typeof C, xs: number[], o: FireOptions = {}): void {
    const el = option(root, from)
    fire(el, 'pointerdown', C[from], o)
    for (const x of xs) {
        fire(el, 'pointermove', x, o)
    }
}

const dragPx = (root: ParentNode) => parseFloat(trackOf(root).style.getPropertyValue('--pill-drag'))

/** The positive mid-drag precondition of Gate 1 amendment 1. */
function expectMidDrag(root: ParentNode): void {
    expect(thumbOf(root).hasAttribute('data-dragging')).toBe(true)
    expect(trackOf(root).style.getPropertyValue('--pill-drag')).toMatch(/px$/)
    expect(dragPx(root)).not.toBe(0)
}

function expectAtRest(root: ParentNode): void {
    expect(thumbOf(root).hasAttribute('data-dragging')).toBe(false)
    expect(trackOf(root).style.getPropertyValue('--pill-drag')).toBe('')
    expect(root.querySelector('[data-near]')).toBeNull()
}

function makeUtilityAvailable(): void {
    h.desktop = true
    setPageStorageMode({ kind: 'store2' })
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** A completed Hybrid activation with Utility available switches Home: the mode is stored and no Utility entry opens. */
function expectSwitchedToHybrid(root: ParentNode): void {
    expect(openUtilityEntry).not.toHaveBeenCalled()
    expect(db().lastHomeMode).toBe('hybrid')
    expect(option(root, 'hybrid').getAttribute('aria-checked')).toBe('true')
}

/** No Hybrid switch and no Utility entry happened: nothing was stored. */
function expectNothingActivated(): void {
    expect(openUtilityEntry).not.toHaveBeenCalled()
    expect(db().lastHomeMode).toBeUndefined()
}

beforeEach(() => {
    db().visibleModes = ['rp', 'hybrid', 'utility']
    db().hideUnusedModes = false
    delete db().lastHomeMode
    homeMode.selected = undefined
    h.desktop = true
    vi.mocked(openUtilityEntry).mockClear()
    resetToastHostForTests()
    vi.useFakeTimers()
})

afterEach(async () => {
    vi.useRealTimers()
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetPageStorageModeForTests()
    resetToastHostForTests()
})

describe('HomeModeSwitcher touch drag release', () => {
    // DR-1, class R: the base has no drag.
    test('DR-1: dragging the thumb to Hybrid and releasing switches to Hybrid once and the thumb rests on Hybrid', async () => {
        makeUtilityAvailable()
        const before = JSON.stringify(DBState.db)
        const root = mountWithRects()

        press(root, 'rp', [80])
        expectMidDrag(root)
        expect(dragPx(root)).toBe(30)
        fire(option(root, 'rp'), 'pointermove', C.hybrid)
        expect(dragPx(root)).toBe(C.hybrid - C.rp)
        expect(option(root, 'hybrid').hasAttribute('data-near')).toBe(true)
        expect(db().lastHomeMode).toBeUndefined()

        fire(option(root, 'rp'), 'pointerup', C.hybrid)
        await advance(0)

        expectSwitchedToHybrid(root)
        expectAtRest(root)
        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('false')
        expect(trackOf(root).style.getPropertyValue('--pill-i')).toBe('1')
        expect(JSON.parse(JSON.stringify(DBState.db))).toEqual({ ...JSON.parse(before), lastHomeMode: 'hybrid' })
    })

    // DR-2, class G: a tap with jitter stays a tap.
    test('DR-2: jitter within the slop is no drag; the click on the pressed option switches once', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'hybrid', [157, 160, 146])
        expectAtRest(root)
        fire(option(root, 'hybrid'), 'pointerup', 146)
        expectAtRest(root)
        expectNothingActivated()
        click(option(root, 'hybrid'))
        await advance(0)

        expectSwitchedToHybrid(root)
    })

    // The same tap on Utility opens, since Utility is a navigable mode that is not built.
    test('DR-2: jitter within the slop on Utility, then the click, opens Utility once', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'utility', [C.utility + 4, C.utility - 3])
        expectAtRest(root)
        fire(option(root, 'utility'), 'pointerup', C.utility - 3)
        expectNothingActivated()
        click(option(root, 'utility'))
        await advance(0)

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expect(db().lastHomeMode).toBeUndefined()
    })

    // DR-3, class R: nearest centre with unequal widths.
    test('DR-3: a release between segments resolves to the nearest centre with unequal widths', async () => {
        makeUtilityAvailable()
        // Centres 30, 92, 224; x = 170 is 78 from Hybrid and 54 from Utility. A width-proportional split would pick Hybrid.
        const root = mountWithRects([[0, 60], [62, 60], [124, 200]])

        press(root, 'rp', [100, 170])
        expectMidDrag(root)
        expect(dragPx(root)).toBe(170 - 30)
        expect(option(root, 'utility').hasAttribute('data-near')).toBe(true)
        fire(option(root, 'rp'), 'pointerup', 170)
        await advance(0)

        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expectAtRest(root)
    })

    // DR-4, class R.
    test('DR-4: a release over a held option opens nothing, posts one silent toast and the thumb returns', () => {
        const root = mountWithRects()

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointerup', C.hybrid)

        expectNothingActivated()
        expect(toastHost.visible.map((t) => t.text)).toEqual([language.homeModeHeldToast(language.settingsShellModesNameHybrid)])
        expect(toastHost.visible[0].kind).toBe('info')
        expectAtRest(root)
        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('true')
    })

    // DR-5, class R (precondition asserted).
    test('DR-5: dragging out and back to Roleplay and releasing does nothing and posts no toast', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointermove', 60)
        expect(dragPx(root)).toBe(10)
        fire(option(root, 'rp'), 'pointermove', C.rp)
        fire(option(root, 'rp'), 'pointerup', C.rp)
        await advance(0)

        expectNothingActivated()
        expect(toastHost.visible).toHaveLength(0)
        expectAtRest(root)
    })

    // DR-10, class R.
    test('DR-10: when the open resolves false the thumb is at rest, Roleplay stays checked and a second drag works', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'rp', [80, C.utility])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointerup', C.utility)
        await advance(0)
        expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
        expectAtRest(root)
        expect(option(root, 'rp').getAttribute('aria-checked')).toBe('true')
        expect(db().lastHomeMode).toBeUndefined()

        await advance(500)
        press(root, 'rp', [80, C.utility])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointerup', C.utility)
        await advance(0)

        expect(openUtilityEntry).toHaveBeenCalledTimes(2)
        expect(openUtilityEntry).toHaveBeenLastCalledWith('utility')
        expectAtRest(root)
    })
})

describe('HomeModeSwitcher touch drag filtering and aborts', () => {
    // DR-6, class R (precondition asserted).
    test('DR-6: pointercancel mid-drag does nothing, the thumb returns and a later click is not swallowed', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointercancel', C.hybrid)

        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
        expectAtRest(root)
        // A late pointerup of the cancelled pointer is ignored.
        fire(option(root, 'rp'), 'pointerup', C.hybrid)
        expectNothingActivated()
        // No click follows a cancel, so nothing is left to swallow.
        click(option(root, 'hybrid'))
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    // DR-6b, class R: capture events are never a session signal.
    test('DR-6b: lostpointercapture and gotpointercapture at an option do not abort; the release still switches to Hybrid', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const rp = option(root, 'rp')

        press(root, 'rp', [80])
        expectMidDrag(root)
        rp.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1, pointerType: 'touch' }))
        rp.dispatchEvent(new PointerEvent('gotpointercapture', { bubbles: true, pointerId: 1, pointerType: 'touch' }))
        option(root, 'hybrid').dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1, pointerType: 'touch' }))
        flushSync()
        expectMidDrag(root)

        fire(rp, 'pointermove', C.hybrid)
        expect(dragPx(root)).toBe(C.hybrid - C.rp)
        fire(rp, 'pointerup', C.hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)
        expectAtRest(root)

        // Capture events and pointer events after the end are ignored.
        rp.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1, pointerType: 'touch' }))
        await advance(500)
        fire(rp, 'pointermove', C.utility)
        fire(rp, 'pointerup', C.utility)
        await advance(0)
        expectSwitchedToHybrid(root)
        expectAtRest(root)
    })

    // DR-7, class R (precondition asserted).
    test('DR-7: a second pointer id going down, moving and up during a drag is ignored', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const rp = option(root, 'rp')

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        const offset = dragPx(root)

        fire(option(root, 'utility'), 'pointerdown', C.utility, { id: 2 })
        fire(option(root, 'utility'), 'pointermove', C.utility + 3, { id: 2 })
        fire(option(root, 'utility'), 'pointermove', C.utility + 40, { id: 2 })
        expectMidDrag(root)
        expect(dragPx(root)).toBe(offset)
        fire(option(root, 'utility'), 'pointerup', C.utility, { id: 2 })
        fire(option(root, 'utility'), 'pointercancel', C.utility, { id: 2 })
        expectMidDrag(root)
        expect(dragPx(root)).toBe(offset)
        expectNothingActivated()

        fire(rp, 'pointerup', C.hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    // DR-8, class R: a touch drag is the control that the same moves do drag.
    test('DR-8: mouse and pen moves never set the dragging state, and the click still works', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointercancel', C.hybrid)
        expectAtRest(root)

        for (const type of ['mouse', 'pen']) {
            press(root, 'rp', [80, C.hybrid, C.utility], { id: 7, type })
            expectAtRest(root)
            fire(option(root, 'rp'), 'pointerup', C.utility, { id: 7, type })
            expectAtRest(root)
        }
        expectNothingActivated()

        click(option(root, 'hybrid'))
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    // DR-9, class R (precondition asserted).
    test('DR-9: unmounting mid-drag aborts, balances the window and document listeners and later events do nothing', async () => {
        makeUtilityAvailable()
        const addWindow = vi.spyOn(window, 'addEventListener')
        const removeWindow = vi.spyOn(window, 'removeEventListener')
        const addDocument = vi.spyOn(document, 'addEventListener')
        const removeDocument = vi.spyOn(document, 'removeEventListener')
        try {
            const root = mountWithRects()
            const rp = option(root, 'rp')
            const hybrid = option(root, 'hybrid')

            press(root, 'rp', [80, C.hybrid])
            expectMidDrag(root)
            const blurAdded = addWindow.mock.calls.filter(([name]) => name === 'blur')
            const visibilityAdded = addDocument.mock.calls.filter(([name]) => name === 'visibilitychange')
            expect(blurAdded).toHaveLength(1)
            expect(visibilityAdded).toHaveLength(1)

            await unmount(mountedInstances.pop() as never)
            flushSync()

            expect(removeWindow.mock.calls.filter(([name]) => name === 'blur').map(([, fn]) => fn)).toEqual([blurAdded[0][1]])
            expect(removeDocument.mock.calls.filter(([name]) => name === 'visibilitychange').map(([, fn]) => fn)).toEqual([visibilityAdded[0][1]])

            fire(rp, 'pointermove', C.utility)
            fire(rp, 'pointerup', C.hybrid)
            fire(rp, 'pointercancel', C.hybrid)
            fire(hybrid, 'pointerdown', C.hybrid, { id: 3 })
            window.dispatchEvent(new Event('blur'))
            document.dispatchEvent(new Event('visibilitychange'))
            expect(openUtilityEntry).not.toHaveBeenCalled()
            expect(toastHost.visible).toHaveLength(0)
        } finally {
            addWindow.mockRestore()
            removeWindow.mockRestore()
            addDocument.mockRestore()
            removeDocument.mockRestore()
        }
    })

    // DR-12, class R: a horizontal drag is the control that the same switcher does start a drag.
    test('DR-12: vertical-dominant moves never start a drag', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointercancel', C.hybrid)
        expectAtRest(root)

        fire(option(root, 'rp'), 'pointerdown', C.rp, { id: 2 })
        fire(option(root, 'rp'), 'pointermove', C.rp + 30, { id: 2, y: 70 })
        fire(option(root, 'rp'), 'pointermove', C.hybrid, { id: 2, y: 400 })
        expectAtRest(root)
        fire(option(root, 'rp'), 'pointerup', C.hybrid, { id: 2, y: 400 })
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
    })

    // DR-13, class R (precondition asserted).
    test('DR-13: visibilitychange to hidden aborts the drag; a visible change does not', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        let state: DocumentVisibilityState = 'visible'
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
        try {
            press(root, 'rp', [80, C.hybrid])
            expectMidDrag(root)
            document.dispatchEvent(new Event('visibilitychange'))
            flushSync()
            expectMidDrag(root)

            state = 'hidden'
            document.dispatchEvent(new Event('visibilitychange'))
            flushSync()
            expectAtRest(root)
            fire(option(root, 'rp'), 'pointerup', C.hybrid)
            expect(openUtilityEntry).not.toHaveBeenCalled()
            expect(toastHost.visible).toHaveLength(0)
        } finally {
            delete (document as unknown as Record<string, unknown>).visibilityState
        }
    })

    test('DR-13: window blur aborts the drag', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()

        press(root, 'rp', [80, C.hybrid])
        expectMidDrag(root)
        window.dispatchEvent(new Event('blur'))
        flushSync()

        expectAtRest(root)
        fire(option(root, 'rp'), 'pointerup', C.hybrid)
        expect(openUtilityEntry).not.toHaveBeenCalled()
        expect(toastHost.visible).toHaveLength(0)
    })

    // A-13 slop half: the slop is read from the track.
    test('A-13: --home-tap-slop read from the track; 20px makes a 15 px move no drag and a 25 px move a drag', () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        trackOf(root).style.setProperty('--home-tap-slop', '20px')

        press(root, 'rp', [C.rp + 15])
        expectAtRest(root)
        fire(option(root, 'rp'), 'pointermove', C.rp + 25)
        expectMidDrag(root)
    })
})

describe('HomeModeSwitcher trailing click after a drag', () => {
    // DR-11, class R.
    test('DR-11: a drag from Hybrid released over Roleplay swallows the trailing click on Hybrid; a click 500 ms later switches', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const hybrid = option(root, 'hybrid')

        press(root, 'hybrid', [120])
        expectMidDrag(root)
        fire(hybrid, 'pointermove', C.rp)
        fire(hybrid, 'pointerup', C.rp)
        expectNothingActivated()

        click(hybrid)
        await advance(0)
        expectNothingActivated()
        expect(toastHost.visible).toHaveLength(0)

        await advance(500)
        click(hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    test('DR-11: with no trailing click the swallow expires, so a keyboard click 500 ms after the drag switches', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const hybrid = option(root, 'hybrid')

        press(root, 'hybrid', [120])
        expectMidDrag(root)
        fire(hybrid, 'pointermove', C.rp)
        fire(hybrid, 'pointerup', C.rp)
        await advance(500)

        click(hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    // DR-11b, class R: the release switches once and the trailing click adds no second write.
    test('DR-11b: a drag out and back released over Hybrid switches once; the trailing click inside 400 ms adds nothing', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const hybrid = option(root, 'hybrid')

        press(root, 'hybrid', [120, C.rp, 100, C.hybrid])
        expectMidDrag(root)
        fire(hybrid, 'pointerup', C.hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)

        // Roleplay is the only other built mode, so a swallowed or ignored trailing click leaves Hybrid stored.
        await advance(50)
        click(hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    // DR-11c: the swallow is re-armed at release even if a second finger's pointerdown cleared it mid-drag.
    test('DR-11c: a second finger going down mid-drag does not let the trailing click through', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const hybrid = option(root, 'hybrid')

        press(root, 'hybrid', [120])
        expectMidDrag(root)
        fire(option(root, 'utility'), 'pointerdown', C.utility, { id: 2 })
        expectMidDrag(root)
        fire(hybrid, 'pointermove', C.rp)
        fire(hybrid, 'pointerup', C.rp)

        click(hybrid)
        await advance(0)
        expectNothingActivated()
    })

    // Gate 1 amendment 4: the swallow clears on the next pointerdown of any pointerType.
    for (const type of ['mouse', 'pen', 'touch']) {
        test(`amendment 4: a ${type} pointerdown after a drag clears the swallow, so the next click switches`, async () => {
            makeUtilityAvailable()
            const root = mountWithRects()
            const hybrid = option(root, 'hybrid')

            press(root, 'hybrid', [120])
            expectMidDrag(root)
            fire(hybrid, 'pointermove', C.rp)
            fire(hybrid, 'pointerup', C.rp)

            fire(hybrid, 'pointerdown', C.hybrid, { id: 9, type })
            if (type === 'touch') {
                fire(hybrid, 'pointerup', C.hybrid, { id: 9, type })
            }
            click(hybrid)
            await advance(0)
            expectSwitchedToHybrid(root)
        })
    }
})

describe('HomeModeSwitcher stale session (Gate 1 amendment 3)', () => {
    test('a session with no event for over 1000 ms is replaced by a new pointerdown, which then drags and switches', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const rp = option(root, 'rp')

        fire(rp, 'pointerdown', C.rp, { id: 1 })
        await advance(1100)
        fire(rp, 'pointerdown', C.rp, { id: 2 })
        fire(rp, 'pointermove', 80, { id: 2 })
        expectMidDrag(root)
        fire(rp, 'pointermove', C.hybrid, { id: 2 })
        fire(rp, 'pointerup', C.hybrid, { id: 2 })
        await advance(0)

        expectSwitchedToHybrid(root)
        expectAtRest(root)
    })

    test('a session seen within 1000 ms is not replaced: the new pointer is ignored and the old one keeps dragging', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const rp = option(root, 'rp')

        fire(rp, 'pointerdown', C.rp, { id: 1 })
        await advance(500)
        fire(rp, 'pointerdown', C.rp, { id: 2 })
        fire(rp, 'pointermove', C.hybrid, { id: 2 })
        expectAtRest(root)
        fire(rp, 'pointermove', C.hybrid, { id: 1 })
        expectMidDrag(root)
    })

    test('moves keep a long drag fresh: a pointerdown 900 ms after the last move does not reset it', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        const rp = option(root, 'rp')

        press(root, 'rp', [80])
        await advance(900)
        fire(rp, 'pointermove', 90)
        await advance(900)
        fire(rp, 'pointerdown', C.rp, { id: 2 })
        fire(rp, 'pointermove', C.hybrid, { id: 2 })
        expectMidDrag(root)
        expect(dragPx(root)).toBe(90 - C.rp)
    })
})

describe('HomeModeSwitcher release swallow when the release activates (DR-15)', () => {
    // DR-15, class R: a releasing pointerup arms the click swallow even when the release itself activated a switch.
    // The settle window is 0 ms so a trailing click on the pressed option is not rescued by the settle guard; only
    // the swallow keeps the stored Hybrid. Fails if the swallow is armed only when the release activates nothing.
    test('DR-15: with a 0 ms settle window, a drag from Roleplay released over Hybrid swallows the trailing click on Roleplay', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        trackOf(root).style.setProperty('--home-mode-settle', '0ms')

        press(root, 'rp', [120, C.hybrid])
        expectMidDrag(root)
        fire(option(root, 'rp'), 'pointerup', C.hybrid)
        await advance(0)
        expectSwitchedToHybrid(root)

        await advance(50)
        click(option(root, 'rp'))
        await advance(0)
        expectSwitchedToHybrid(root)
    })

    // DR-15 control, class G: without a drag nothing is swallowed, so the same 0 ms settle lets a click switch back.
    test('DR-15 control: with a 0 ms settle window and no drag, a click on Roleplay after a Hybrid tap switches back', async () => {
        makeUtilityAvailable()
        const root = mountWithRects()
        trackOf(root).style.setProperty('--home-mode-settle', '0ms')

        click(option(root, 'hybrid'))
        await advance(0)
        expectSwitchedToHybrid(root)

        await advance(50)
        click(option(root, 'rp'))
        await advance(0)
        expect(db().lastHomeMode).toBe('rp')
    })
})

describe('HomeModeSwitcher pointer capture (DR-14)', () => {
    // Class G: passes on the base trivially; documents that no explicit capture is taken.
    test('DR-14: setPointerCapture is never called on the track or an option during a tap or a drag', async () => {
        makeUtilityAvailable()
        const capture = vi.fn()
        const proto = Element.prototype as unknown as { setPointerCapture?: (id: number) => void }
        const had = Object.getOwnPropertyDescriptor(Element.prototype, 'setPointerCapture')
        Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, writable: true, value: capture })
        try {
            const root = mountWithRects()
            const track = trackOf(root)
            const own = vi.fn()
            track.setPointerCapture = own
            for (const mode of ['rp', 'hybrid', 'utility']) {
                option(root, mode).setPointerCapture = own
            }

            // A tap.
            press(root, 'hybrid', [])
            fire(option(root, 'hybrid'), 'pointerup', C.hybrid)
            click(option(root, 'hybrid'))
            await advance(500)
            // A drag.
            press(root, 'rp', [80, C.utility])
            expectMidDrag(root)
            fire(option(root, 'rp'), 'pointerup', C.utility)
            await advance(0)

            // The tap switched to Hybrid; the drag opened Utility.
            expect(db().lastHomeMode).toBe('hybrid')
            expect(openUtilityEntry).toHaveBeenCalledExactlyOnceWith('utility')
            expect(capture).not.toHaveBeenCalled()
            expect(own).not.toHaveBeenCalled()
        } finally {
            if (had) {
                Object.defineProperty(Element.prototype, 'setPointerCapture', had)
            } else {
                delete proto.setPointerCapture
            }
        }
    })
})
