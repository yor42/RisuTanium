import { describe, expect, test } from 'vitest'
import { switcherEntries } from './homeSwitcher'
import {
    activationOf,
    clampCentre,
    createPillGesture,
    dragStarted,
    nearestIndex,
    nextFocusIndex,
    parseCssPx,
    parseCssTime,
} from './homeSwitcherPill'

describe('nearestIndex', () => {
    const centres = [60, 170, 280]

    test('picks the nearest centre and clamps outside the range', () => {
        expect(nearestIndex(100, centres)).toBe(0)
        expect(nearestIndex(120, centres)).toBe(1)
        expect(nearestIndex(400, centres)).toBe(2)
        expect(nearestIndex(-50, centres)).toBe(0)
    })

    test('a tie goes to the lower index', () => {
        expect(nearestIndex(115, centres)).toBe(0)
        expect(nearestIndex(225, centres)).toBe(1)
    })

    test('empty centres give -1', () => {
        expect(nearestIndex(10, [])).toBe(-1)
    })

    test('unequal-width centres', () => {
        const wide = [50, 150, 320]
        expect(nearestIndex(100, wide)).toBe(0)
        expect(nearestIndex(101, wide)).toBe(1)
        expect(nearestIndex(236, wide)).toBe(2)
        expect(nearestIndex(235, wide)).toBe(1)
    })
})

describe('clampCentre', () => {
    test('limits to the first and last centre', () => {
        const centres = [60, 170, 280]
        expect(clampCentre(10, centres)).toBe(60)
        expect(clampCentre(100, centres)).toBe(100)
        expect(clampCentre(999, centres)).toBe(280)
        expect(clampCentre(7, [])).toBe(7)
    })
})

describe('dragStarted', () => {
    test('needs strictly more than the slop, and horizontal dominance', () => {
        expect(dragStarted(10, 0, 10)).toBe(false)
        expect(dragStarted(-10, 0, 10)).toBe(false)
        expect(dragStarted(11, 0, 10)).toBe(true)
        expect(dragStarted(-11, 2, 10)).toBe(true)
        expect(dragStarted(12, 30, 10)).toBe(false)
        expect(dragStarted(12, 12, 10)).toBe(false)
    })
})

describe('nextFocusIndex', () => {
    test('arrows wrap, Home and End jump', () => {
        expect(nextFocusIndex(3, 0, 'ArrowLeft')).toBe(2)
        expect(nextFocusIndex(3, 2, 'ArrowRight')).toBe(0)
        expect(nextFocusIndex(3, 1, 'ArrowRight')).toBe(2)
        expect(nextFocusIndex(3, 1, 'ArrowLeft')).toBe(0)
        expect(nextFocusIndex(3, 2, 'Home')).toBe(0)
        expect(nextFocusIndex(3, 0, 'End')).toBe(2)
    })

    test('two entries wrap between each other', () => {
        expect(nextFocusIndex(2, 0, 'ArrowLeft')).toBe(1)
        expect(nextFocusIndex(2, 1, 'ArrowRight')).toBe(0)
    })

    test('any other key keeps the index', () => {
        expect(nextFocusIndex(3, 1, 'Enter')).toBe(1)
        expect(nextFocusIndex(3, 1, 'ArrowUp')).toBe(1)
    })
})

describe('parseCssTime and parseCssPx', () => {
    test('times in ms and s, trimmed', () => {
        expect(parseCssTime('400ms', 1)).toBe(400)
        expect(parseCssTime('0.4s', 1)).toBe(400)
        expect(parseCssTime(' 400ms ', 1)).toBe(400)
    })

    test('invalid or empty times use the fallback', () => {
        expect(parseCssTime('', 7)).toBe(7)
        expect(parseCssTime('x', 7)).toBe(7)
        expect(parseCssTime('400', 7)).toBe(7)
    })

    test('pixels', () => {
        expect(parseCssPx('10px', 1)).toBe(10)
        expect(parseCssPx(' 2.5px ', 1)).toBe(2.5)
        expect(parseCssPx('', 3)).toBe(3)
        expect(parseCssPx('x', 3)).toBe(3)
        expect(parseCssPx('10', 3)).toBe(3)
    })
})

describe('createPillGesture', () => {
    test('accepts touch only', () => {
        const gesture = createPillGesture({ slop: 10 })
        expect(gesture.down(1, 'mouse', 0, 0)).toBe(false)
        expect(gesture.down(1, 'pen', 0, 0)).toBe(false)
        expect(gesture.active).toBe(false)
        expect(gesture.down(1, 'touch', 0, 0)).toBe(true)
        expect(gesture.active).toBe(true)
    })

    test('a second pointer is ignored while a session is active', () => {
        const gesture = createPillGesture({ slop: 10 })
        expect(gesture.down(1, 'touch', 0, 0)).toBe(true)
        expect(gesture.down(2, 'touch', 50, 0)).toBe(false)
        expect(gesture.move(2, 90, 0)).toBeNull()
        expect(gesture.up(2, 90)).toBeNull()
        expect(gesture.active).toBe(true)
    })

    test('a tap ends without a drag start', () => {
        const gesture = createPillGesture({ slop: 10 })
        gesture.down(1, 'touch', 20, 20)
        expect(gesture.move(1, 30, 20)).toBeNull()
        expect(gesture.up(1, 30)).toEqual({ kind: 'tap', x: 30 })
        expect(gesture.active).toBe(false)
    })

    test('a drag starts once, then continues, and ends as a release', () => {
        const gesture = createPillGesture({ slop: 10 })
        gesture.down(1, 'touch', 20, 20)
        expect(gesture.move(1, 31, 20)).toBe('dragStart')
        expect(gesture.move(1, 40, 20)).toBe('drag')
        expect(gesture.move(1, 22, 20)).toBe('drag')
        expect(gesture.up(1, 22)).toEqual({ kind: 'release', x: 22 })
        expect(gesture.active).toBe(false)
    })

    test('vertical-dominant movement does not start a drag', () => {
        const gesture = createPillGesture({ slop: 10 })
        gesture.down(1, 'touch', 0, 0)
        expect(gesture.move(1, 15, 40)).toBeNull()
    })

    test('cancel resets; a mismatched id keeps the session', () => {
        const gesture = createPillGesture({ slop: 10 })
        gesture.down(1, 'touch', 0, 0)
        gesture.cancel(2)
        expect(gesture.active).toBe(true)
        gesture.cancel(1)
        expect(gesture.active).toBe(false)
        gesture.down(3, 'touch', 0, 0)
        gesture.cancel()
        expect(gesture.active).toBe(false)
    })

    test('up without a down is null', () => {
        const gesture = createPillGesture({ slop: 10 })
        expect(gesture.up(1, 5)).toBeNull()
        expect(gesture.move(1, 5, 5)).toBeNull()
    })

    test('a stale down replaces the old session with a fresh one', () => {
        const gesture = createPillGesture({ slop: 10 })
        gesture.down(1, 'touch', 0, 0)
        gesture.move(1, 30, 0)
        expect(gesture.down(2, 'touch', 100, 0)).toBe(false)
        expect(gesture.down(2, 'touch', 100, 0, true)).toBe(true)
        expect(gesture.move(1, 200, 0)).toBeNull()
        expect(gesture.move(2, 105, 0)).toBeNull()
        expect(gesture.up(2, 105)).toEqual({ kind: 'tap', x: 105 })
    })

    test('a stale down with no session just starts one; a non-touch stale down is refused', () => {
        const gesture = createPillGesture({ slop: 10 })
        expect(gesture.down(1, 'mouse', 0, 0, true)).toBe(false)
        expect(gesture.down(1, 'touch', 0, 0, true)).toBe(true)
        expect(gesture.down(2, 'mouse', 0, 0, true)).toBe(false)
        expect(gesture.active).toBe(true)
    })
})

describe('activationOf', () => {
    const state = { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false } as const
    const entries = switcherEntries({ visibleModes: [...state.visibleModes], hideUnusedModes: state.hideUnusedModes }, ['rp'], ['hybrid', 'utility'])
    const held = switcherEntries({ visibleModes: [...state.visibleModes], hideUnusedModes: state.hideUnusedModes })

    test('the current entry does nothing', () => {
        expect(activationOf(entries[0])).toBe('none')
        expect(activationOf(held[0])).toBe('none')
    })

    test('a navigable entry opens', () => {
        expect(activationOf(entries[1])).toBe('open')
        expect(activationOf(entries[2])).toBe('open')
    })

    test('a held entry gives the held response', () => {
        expect(activationOf(held[1])).toBe('held')
        expect(activationOf(held[2])).toBe('held')
    })

    test('a built, non-current, non-navigable entry switches', () => {
        expect(activationOf({ mode: 'hybrid', held: false, current: false })).toBe('switch')
    })

    test('entries from a built list: the non-current built one switches, the current one does nothing', () => {
        const built = switcherEntries({ visibleModes: [...state.visibleModes], hideUnusedModes: state.hideUnusedModes }, ['rp', 'hybrid'])
        expect(built.map(activationOf)).toEqual(['none', 'switch', 'held'])
        const hybridCurrent = switcherEntries({ visibleModes: [...state.visibleModes], hideUnusedModes: state.hideUnusedModes }, ['rp', 'hybrid'], [], 'hybrid')
        expect(hybridCurrent.map(activationOf)).toEqual(['switch', 'none', 'held'])
    })
})
