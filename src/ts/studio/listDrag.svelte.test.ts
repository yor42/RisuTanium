// @vitest-environment jsdom
/**
 * `createListDrag`: the Studio list drag over `startDragSession`.
 *
 * Invariants:
 * - `start` refuses without a side effect (no preventDefault, no session) for a non-primary pointer, a mouse button
 *   other than 0, a live drag or no scroller.
 * - Only the pointer release commits, once, with the last resolved drop; `active` is already cleared when `commit` runs.
 *   Cancel and `abort()` never commit.
 * - An unchanged drop keeps the identity of `active`.
 * - Escape during a drag is not seen by a document listener; before and after the drag it is.
 *
 * MOCKED: the animation frame queue (run by hand) and the scroller's capture methods. The DOM is jsdom's.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createListDrag } from './listDrag.svelte'

interface Source { id: string }
interface Drop { at: number }

let scroller: HTMLDivElement
let frames: Map<number, FrameRequestCallback>
let nextFrame: number
const commits: { source: Source; drop: Drop; activeAtCall: unknown }[] = []

function pointer(type: string, init: { clientY?: number; isPrimary?: boolean; button?: number; pointerType?: string } = {}): PointerEvent {
    return new PointerEvent(type, {
        pointerId: 1,
        isPrimary: init.isPrimary ?? true,
        button: init.button ?? 0,
        pointerType: init.pointerType ?? 'mouse',
        clientY: init.clientY ?? 0,
        bubbles: true,
        cancelable: true,
    })
}

function make(scrollerOf: () => HTMLElement | null = () => scroller) {
    const resolve = vi.fn((clientY: number): Drop | null => ({ at: Math.floor(clientY / 10) }))
    const drag = createListDrag<Source, Drop>({
        scroller: scrollerOf,
        resolveDrop: resolve,
        sameDrop: (a, b) => a === b || (a !== null && b !== null && a.at === b.at),
        commit: (source, drop) => { commits.push({ source, drop, activeAtCall: drag.active }) },
    })
    return { drag, resolve }
}

beforeEach(() => {
    scroller = document.createElement('div')
    document.body.append(scroller)
    scroller.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 280, width: 280, height: 600, x: 0, y: 0, toJSON: () => ({}) })
    scroller.setPointerCapture = () => {}
    scroller.releasePointerCapture = () => {}
    scroller.hasPointerCapture = () => false
    frames = new Map()
    nextFrame = 1
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(nextFrame, callback); return nextFrame++ })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
    commits.length = 0
})

afterEach(() => {
    scroller.remove()
    vi.unstubAllGlobals()
})

function runFrames(): void {
    const queued = [...frames.values()]
    frames.clear()
    for (const callback of queued) callback(0)
}

describe('C1: start refusals', () => {
    test.each([
        ['a non-primary pointer', () => pointer('pointerdown', { isPrimary: false })],
        ['mouse button 2', () => pointer('pointerdown', { button: 2 })],
    ])('%s is refused with no preventDefault and no session', (_name, build) => {
        const { drag, resolve } = make()
        const event = build()
        expect(drag.start(event, { id: 'a' })).toBe(false)
        expect(event.defaultPrevented).toBe(false)
        expect(drag.active).toBeNull()
        expect(resolve).not.toHaveBeenCalled()
        scroller.dispatchEvent(pointer('pointerup'))
        expect(commits).toEqual([])
    })

    test('a null scroller is refused', () => {
        const { drag } = make(() => null)
        const event = pointer('pointerdown')
        expect(drag.start(event, { id: 'a' })).toBe(false)
        expect(event.defaultPrevented).toBe(false)
        expect(drag.active).toBeNull()
    })

    test('a second start while a drag is live is refused and leaves the first intact', () => {
        const { drag } = make()
        expect(drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })).toBe(true)
        const second = pointer('pointerdown', { clientY: 90 })
        expect(drag.start(second, { id: 'b' })).toBe(false)
        expect(second.defaultPrevented).toBe(false)
        expect(drag.active?.source).toEqual({ id: 'a' })
    })

    test('an accepted start prevents the default and shows the resolved drop', () => {
        const { drag } = make()
        const event = pointer('pointerdown', { clientY: 30 })
        expect(drag.start(event, { id: 'a' })).toBe(true)
        expect(event.defaultPrevented).toBe(true)
        expect(drag.active).toEqual({ source: { id: 'a' }, drop: { at: 3 } })
    })
})

describe('C2: ending', () => {
    test('pointerup commits the last drop once; the same drop keeps the identity of active', () => {
        const { drag } = make()
        drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
        scroller.dispatchEvent(pointer('pointermove', { clientY: 52 }))
        const shown = drag.active
        scroller.dispatchEvent(pointer('pointermove', { clientY: 55 }))
        expect(drag.active).toBe(shown)
        scroller.dispatchEvent(pointer('pointerup', { clientY: 55 }))
        scroller.dispatchEvent(pointer('pointerup', { clientY: 55 }))
        expect(commits.map((entry) => [entry.source, entry.drop])).toEqual([[{ id: 'a' }, { at: 5 }]])
        expect(drag.active).toBeNull()
    })

    test('C2+: active is already cleared when commit runs', () => {
        const { drag } = make()
        drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
        scroller.dispatchEvent(pointer('pointerup'))
        expect(commits).toHaveLength(1)
        expect(commits[0].activeAtCall).toBeNull()
    })

    test('pointercancel and abort() never commit', () => {
        const { drag } = make()
        drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
        scroller.dispatchEvent(pointer('pointercancel'))
        expect(drag.active).toBeNull()
        drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
        drag.abort()
        drag.abort()
        scroller.dispatchEvent(pointer('pointerup'))
        expect(drag.active).toBeNull()
        expect(commits).toEqual([])
    })

    test('a release over no drop commits nothing', () => {
        const resolve = vi.fn((): Drop | null => null)
        const drag = createListDrag<Source, Drop>({
            scroller: () => scroller,
            resolveDrop: resolve,
            sameDrop: (a, b) => a === b,
            commit: (source, drop) => { commits.push({ source, drop, activeAtCall: null }) },
        })
        drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
        scroller.dispatchEvent(pointer('pointerup'))
        expect(commits).toEqual([])
    })
})

describe('autoscroll frames', () => {
    test('C5: a frame re-resolves, and a release with no further move commits the frame-resolved drop', () => {
        let shift = 0
        const drag = createListDrag<Source, Drop>({
            scroller: () => scroller,
            resolveDrop: (clientY) => ({ at: Math.floor((clientY + shift) / 10) }),
            sameDrop: (a, b) => a === b || (a !== null && b !== null && a.at === b.at),
            commit: (source, drop) => { commits.push({ source, drop, activeAtCall: null }) },
        })
        drag.start(pointer('pointerdown', { clientY: 590 }), { id: 'a' })
        scroller.dispatchEvent(pointer('pointermove', { clientY: 590 }))
        expect(drag.active?.drop).toEqual({ at: 59 })
        shift = 100
        runFrames()
        expect(drag.active?.drop).toEqual({ at: 69 })
        scroller.dispatchEvent(pointer('pointerup', { clientY: 590 }))
        expect(commits.map((entry) => entry.drop)).toEqual([{ at: 69 }])
    })
})

describe('C3: Escape', () => {
    const escape = (): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })

    test('a document listener does not see Escape during the drag, and the drag aborts', () => {
        const seen = vi.fn()
        document.addEventListener('keydown', seen)
        try {
            const { drag } = make()
            drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
            document.body.dispatchEvent(escape())
            expect(seen).not.toHaveBeenCalled()
            expect(drag.active).toBeNull()
            expect(commits).toEqual([])
        } finally {
            document.removeEventListener('keydown', seen)
        }
    })

    test('C3+: after abort() and after a commit a document listener receives Escape', () => {
        const seen = vi.fn()
        document.addEventListener('keydown', seen)
        try {
            const { drag } = make()
            drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
            drag.abort()
            document.body.dispatchEvent(escape())
            expect(seen).toHaveBeenCalledTimes(1)
            drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
            scroller.dispatchEvent(pointer('pointerup'))
            document.body.dispatchEvent(escape())
            expect(seen).toHaveBeenCalledTimes(2)
        } finally {
            document.removeEventListener('keydown', seen)
        }
    })

    test('other keys reach a document listener during the drag', () => {
        const seen = vi.fn()
        document.addEventListener('keydown', seen)
        try {
            const { drag } = make()
            drag.start(pointer('pointerdown', { clientY: 30 }), { id: 'a' })
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
            expect(seen).toHaveBeenCalledTimes(1)
            drag.abort()
        } finally {
            document.removeEventListener('keydown', seen)
        }
    })
})
