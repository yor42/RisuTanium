// @vitest-environment jsdom
/**
 * The regex list's drag by its handle, through the real pane, history service and window host.
 *
 * Invariants:
 * - A drop is one `regexMove { to }` step addressed by the row as it was when the drag started, wherever the target row is
 *   mounted or not; the drop line and the commit come from one layout computation.
 * - Cancel, Escape, a list change during the drag, and a tap write nothing and show no text.
 * - Inert rows have no handle; the handle is out of the tab order and hidden from the accessibility tree.
 *
 * MOCKED as in StudioRegexList.svelte.test.ts. Geometry: one mutable `segmentTop` feeds both the window seam and the
 * element rect reads; rows are 44 px with no gap unless a test stubs one. jsdom has no layout, touch arbitration or native
 * pointer capture, so those belong to the device row.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0, saveAsset: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertMd: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [], modules: [] } as unknown })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        selectedCharID: writable(0),
    }
})

import { language } from 'src/lang'
import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
import { setStudioHistoryServiceForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import { makeCharacter } from '../../ts/studio/history/tests/objService.test-helpers'
import { studioScreen } from '../../ts/studio/studioScreen.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import { controls } from '../a11yNames.test-helpers'
import { click, focusedPart, mountInto, part, parts, settle, setupRig, teardownRig } from './StudioLorePane.rig.test-helpers'
import StudioRegexPane from './StudioRegexPane.svelte'

type Entry = Record<string, unknown>

const A = characterOwnerKey('A')
const ROW = 44
const addShape = (comment: string): Entry => ({ comment, in: 'find-' + comment, out: 'out-' + comment, type: 'editinput' })
const rowsOf = (n: number): Entry[] => Array.from({ length: n }, (_, index) => addShape(`r${index}`))

let service: OwnerHistoryService
let segmentTop = 100
let windowFrames: (() => void)[] = []
let rafFrames = new Map<number, FrameRequestCallback>()
let nextFrame = 1

async function start(list: unknown): Promise<void> {
    DBState.db = { characters: [makeCharacter({ customscript: list } as never)], modules: [] } as unknown as typeof DBState.db
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({}),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
    })
    service.setModuleAck('M1', { noteEdit: () => {} })
    setStudioHistoryServiceForTests(service)
    await service.whenReady(A)
}

// Runs the queued window frames and animation frames once each.
function pump(rounds = 1): void {
    for (let round = 0; round < rounds; round++) {
        const pending = windowFrames
        windowFrames = []
        for (const frame of pending) frame()
        const queued = [...rafFrames.values()]
        rafFrames.clear()
        for (const callback of queued) callback(0)
        flushSync()
    }
}

async function mountList(list: Entry[] | unknown[]): Promise<void> {
    await start(list)
    studioScreen.selectedOwnerKey = 'character:A'
    studioScreen.selectedKind = 'regex'
    const props: Record<string, unknown> = { ownerType: 'character', ownerId: 'A', chaId: 'A', moduleId: null, moduleSlotIndex: null }
    Object.defineProperty(props, 'itemId', { enumerable: true, get: () => studioScreen.selectedItemId })
    mountInto(StudioRegexPane, props)
    await settle()
    pump(2)
    await settle()
}

const live = (): Entry[] => (DBState.db.characters as unknown as { customscript: Entry[] }[])[0].customscript
const names = (): unknown[] => live().map((row) => row?.comment)
const done = (): number => service.view(A).done.length
const handle = (key: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-window-key="${key}"] [data-part="studio-regex-drag-handle"]`)
const mountedRow = (key: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-window-key="${key}"]`)
const dropLine = (): HTMLElement | null => part('studio-regex-drop-line')
const announce = (): string => part('studio-regex-announce')?.textContent ?? ''

function ptr(type: string, clientY: number, pointerType = 'mouse'): PointerEvent {
    return new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType, clientY, bubbles: true, cancelable: true })
}
function down(element: HTMLElement | null, clientY: number, pointerType = 'mouse'): void {
    if (element === null) throw new Error('no handle to press')
    element.dispatchEvent(ptr('pointerdown', clientY, pointerType))
    flushSync()
}
function move(clientY: number, pointerType = 'mouse'): void {
    document.body.dispatchEvent(ptr('pointermove', clientY, pointerType))
    flushSync()
}
async function up(clientY: number, pointerType = 'mouse'): Promise<void> {
    document.body.dispatchEvent(ptr('pointerup', clientY, pointerType))
    flushSync()
    await settle()
}

// The client y whose segment-local y is `local`.
const at = (local: number): number => segmentTop + local

beforeEach(() => {
    setupRig()
    ReloadGUIPointer.set(0)
    segmentTop = 100
    windowFrames = []
    rafFrames = new Map()
    nextFrame = 1
    document.body.style.overflowY = 'auto'
    const rectOf = (element: Element): { top: number; height: number } => {
        if (element === document.body) return { top: 0, height: 600 }
        if (element.getAttribute('data-part') === 'studio-regex-list') return { top: segmentTop, height: 0 }
        return { top: 0, height: ROW }
    }
    setWindowGeometryForTests({
        rectOf,
        viewport: () => 600,
        scrollBy: () => {},
        schedule: (callback) => {
            windowFrames.push(callback)
            return () => { windowFrames = windowFrames.filter((frame) => frame !== callback) }
        },
    })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const { top, height } = rectOf(this)
        return { top, bottom: top + height, left: 0, right: 280, width: 280, height, x: 0, y: top, toJSON: () => ({}) }
    })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { rafFrames.set(nextFrame, callback); return nextFrame++ })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafFrames.delete(id) })
})

afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.style.overflowY = ''
    setWindowGeometryForTests(undefined)
    await teardownRig()
})

describe('T1, T2, T9: a drop onto a row that is not mounted', () => {
    test.each(['mouse', 'touch'])('%s: row 0 lands at 200 of 300 as one undoable step, with focus and an announcement', async (pointerType) => {
        await mountList(rowsOf(300))
        expect(handle(0)).not.toBeNull()
        down(handle(0), at(20), pointerType)
        // The segment scrolls under a pointer whose window has not caught up: the target row is not mounted.
        segmentTop = 300 - 8830
        move(300, pointerType)
        expect(mountedRow(200)).toBeNull()
        expect(dropLine()).not.toBeNull()
        await up(300, pointerType)
        expect(live()[200].comment).toBe('r0')
        expect(live()[0].comment).toBe('r1')
        expect(done()).toBe(1)
        expect(announce()).toBe(language.studioRegexMoved(201, 300))
        expect(focusedPart()).toBe('studio-regex-row-menu')
        expect(document.activeElement?.closest('[data-window-key]')?.getAttribute('data-window-key')).toBe('200')
        expect(dropLine()).toBeNull()
        expect(service.undo(A)).toEqual({ ok: true })
        expect(names().slice(0, 3)).toEqual(['r0', 'r1', 'r2'])
        expect(live()[200].comment).toBe('r200')
    })

    test('a drop across twins only changes nothing and announces nothing', async () => {
        await mountList([addShape('a'), addShape('a'), addShape('b')])
        down(handle(0), at(20))
        move(at(80))
        await up(at(80))
        expect(names()).toEqual(['a', 'a', 'b'])
        expect(done()).toBe(0)
        expect(announce()).toBe('')
    })
})

describe('T3: the drop line', () => {
    test('shows at the boundary the row will take during the drag and is gone after the release', async () => {
        await mountList(rowsOf(10))
        down(handle(0), at(20))
        move(at(162))
        expect(dropLine()?.style.top).toBe(`${3 * ROW + ROW - 1}px`)
        await up(at(162))
        expect(dropLine()).toBeNull()
        expect(live()[3].comment).toBe('r0')
    })
})

describe('T4: autoscroll frames', () => {
    test('a frame re-resolves against the moved segment, and the release commits that drop without another move', async () => {
        await mountList(rowsOf(300))
        down(handle(0), at(20))
        move(590)
        expect(dropLine()?.style.top).toBe(`${10 * ROW + ROW - 1}px`)
        segmentTop = -900
        pump()
        expect(dropLine()?.style.top).toBe(`${33 * ROW + ROW - 1}px`)
        await up(590)
        expect(live()[33].comment).toBe('r0')
        expect(done()).toBe(1)
    })
})

describe('T5: the pointer is clamped to the scroller', () => {
    test('a release above the scroller lands at the first visible row', async () => {
        await mountList(rowsOf(300))
        down(handle(0), at(20))
        segmentTop = -4000
        move(-50)
        await up(-50)
        expect(live()[90].comment).toBe('r0')
    })
})

describe('T-recycle: the dragged row leaves the window', () => {
    test('the drag survives the row unmounting and the source is the one taken at the start', async () => {
        await mountList(rowsOf(300))
        down(handle(0), at(20))
        segmentTop = -4000
        document.body.dispatchEvent(new Event('scroll'))
        pump(2)
        await settle()
        expect(mountedRow(0)).toBeNull()
        move(210)
        await up(210)
        expect(live()[95].comment).toBe('r0')
        expect(done()).toBe(1)
    })
})

describe('T-gap: a row gap', () => {
    test('the drop and the line are computed with the segment gap', async () => {
        const real = window.getComputedStyle.bind(window)
        vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudo?: string | null) => {
            if (element.getAttribute('data-part') === 'studio-regex-list') return { rowGap: '8px', overflowY: '' } as unknown as CSSStyleDeclaration
            return real(element, pseudo)
        })
        await mountList(rowsOf(10))
        down(handle(0), at(20))
        move(at(229))
        // Slots are 52 px: the line sits below row 3 (offset 156, height 52) less half the gap.
        expect(dropLine()?.style.top).toBe(`${156 + 52 - 4 - 1}px`)
        await up(at(229))
        expect(live()[3].comment).toBe('r0')
    })
})

describe('T6: cancel and Escape write nothing', () => {
    test('pointercancel ends the drag without a step', async () => {
        await mountList(rowsOf(10))
        down(handle(0), at(20))
        move(at(162))
        document.body.dispatchEvent(ptr('pointercancel', at(162)))
        flushSync()
        expect(dropLine()).toBeNull()
        await up(at(162))
        expect(names().slice(0, 3)).toEqual(['r0', 'r1', 'r2'])
        expect(done()).toBe(0)
    })

    test('Escape ends the drag, writes nothing and reaches no listener beyond the window', async () => {
        await mountList(rowsOf(10))
        const seen = vi.fn()
        document.addEventListener('keydown', seen)
        try {
            down(handle(0), at(20))
            move(at(162))
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
            flushSync()
            expect(seen).not.toHaveBeenCalled()
            expect(dropLine()).toBeNull()
            await up(at(162))
            expect(done()).toBe(0)
            expect(names().slice(0, 3)).toEqual(['r0', 'r1', 'r2'])
        } finally {
            document.removeEventListener('keydown', seen)
        }
    })
})

describe('T7, T7b: a change to the list during the drag ends it silently', () => {
    test('a row inserted by an outside write removes the line and the release writes nothing', async () => {
        await mountList([addShape('a'), addShape('b'), addShape('c'), addShape('d')])
        down(handle(0), at(20))
        move(at(118))
        expect(dropLine()).not.toBeNull()
        live().splice(0, 0, addShape('x'))
        flushSync()
        expect(dropLine()).toBeNull()
        move(at(118))
        await up(at(118))
        expect(done()).toBe(0)
        expect(names()).toEqual(['x', 'a', 'b', 'c', 'd'])
    })

    test('T7b: an in-place edit of another row removes the line and the release writes nothing', async () => {
        await mountList([addShape('a'), addShape('b'), addShape('c'), addShape('d')])
        down(handle(0), at(20))
        move(at(118))
        expect(dropLine()).not.toBeNull()
        live()[2].comment = 'z'
        flushSync()
        expect(dropLine()).toBeNull()
        await up(at(118))
        expect(done()).toBe(0)
        expect(names()).toEqual(['a', 'b', 'z', 'd'])
    })
})

describe('T8: a tap on the handle', () => {
    test('writes nothing, shows no refusal and moves no focus', async () => {
        await mountList(rowsOf(5))
        const before = document.activeElement
        down(handle(0), at(20))
        await up(at(20))
        expect(done()).toBe(0)
        expect(part('studio-regex-list-refusal')).toBeNull()
        expect(document.activeElement).toBe(before)
        expect(announce()).toBe('')
    })
})

describe('T10: handles by row class', () => {
    test('an inert row has none, an unreadable object has one and moves', async () => {
        await mountList([{ comment: 'x', in: 123, out: '', type: 'editinput' }, null, addShape('ok')])
        expect(parts('studio-regex-drag-handle')).toHaveLength(2)
        expect(handle(0)).not.toBeNull()
        expect(handle(1)).toBeNull()
        expect(handle(2)).not.toBeNull()
        down(handle(0), at(20))
        move(at(130))
        await up(at(130))
        expect(live()[2].comment).toBe('x')
        expect(live()[0]).toBeNull()
        expect(done()).toBe(1)
    })
})

describe('T11: a drag while a row menu is open', () => {
    test('closes the menu and the drop lands as one step', async () => {
        await mountList(rowsOf(6))
        await click(parts('studio-regex-row-menu')[1])
        expect(part('studio-regex-menu')).not.toBeNull()
        down(handle(3), at(3 * ROW + 20))
        await settle()
        expect(part('studio-regex-menu')).toBeNull()
        move(at(5))
        await up(at(5))
        expect(live()[0].comment).toBe('r3')
        expect(done()).toBe(1)
    })
})

describe('T13: the handle is not a control', () => {
    test('every handle is out of the tab order, hidden from the accessibility tree and unnamed', async () => {
        await mountList(rowsOf(5))
        const handles = parts('studio-regex-drag-handle')
        expect(handles).toHaveLength(5)
        for (const button of handles) {
            expect(button.tabIndex).toBe(-1)
            expect(button.getAttribute('aria-hidden')).toBe('true')
            expect(button.hasAttribute('aria-label')).toBe(false)
        }
        const root = part('studio-regex-list-root')
        if (root === null) throw new Error('no list root')
        const found = controls(root)
        for (const button of handles) expect(found).not.toContain(button)
    })
})

describe('D1: pointer capture in jsdom', () => {
    test('diagnostic: setPointerCapture is absent, so the session takes its catch path', async () => {
        await mountList(rowsOf(3))
        expect(typeof document.body.setPointerCapture).not.toBe('function')
        down(handle(0), at(20))
        await up(at(20))
        expect(done()).toBe(0)
    })
})
