/**
 * `dropIndexAt` and `dropLineAt`: the drop position of a row over a layout.
 *
 * Invariants:
 * - The index is the number of OTHER rows whose rendered middle lies strictly above the pointer, so it lies in `0..n-1`
 *   and never decreases as the pointer moves down.
 * - The middle of a row excludes the gap that its slot carries.
 * - The line is the boundary the moved row would take, centred in the gap; null when nothing moves.
 */
import { describe, expect, test } from 'vitest'
import { dropIndexAt, dropLineAt, rowAtY } from './layoutDrop'
import { segmentLayout } from './listWindow'

const keys = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i))

/** Rows of height 40 (middle 20, 60, 100, ...) with no gap: slots are 40 px. */
const plain = (n: number, gap = 0) => segmentLayout(keys(n), new Map(), 40, gap)

describe('dropIndexAt', () => {
    test('above the list lands first, below the list lands last', () => {
        const layout = plain(5)
        expect(dropIndexAt(layout, -100, 3, 0)).toBe(0)
        expect(dropIndexAt(layout, 10_000, 1, 0)).toBe(4)
    })

    test('at the origin the row stays, just past the next middle it moves one down', () => {
        const layout = plain(5)
        expect(dropIndexAt(layout, 100, 2, 0)).toBe(2)
        expect(dropIndexAt(layout, 140, 2, 0)).toBe(2)
        expect(dropIndexAt(layout, 141, 2, 0)).toBe(3)
        expect(dropIndexAt(layout, 60, 2, 0)).toBe(1)
        expect(dropIndexAt(layout, 59, 2, 0)).toBe(1)
        expect(dropIndexAt(layout, 20, 2, 0)).toBe(0)
    })

    test('dragging up: the row lands above every row whose middle is below the pointer', () => {
        const layout = plain(5)
        expect(dropIndexAt(layout, 61, 4, 0)).toBe(2)
        expect(dropIndexAt(layout, 60, 4, 0)).toBe(1)
    })

    test('a gap does not move the middle of a row', () => {
        const layout = plain(4, 8)
        // Row 1 occupies 48..88 with middle 68.
        expect(dropIndexAt(layout, 68, 0, 8)).toBe(0)
        expect(dropIndexAt(layout, 68.5, 0, 8)).toBe(1)
    })

    test('mixed measured and fallback heights', () => {
        const layout = segmentLayout(keys(3), new Map([['0', 100], ['2', 20]]), 40, 0)
        // Middles: 50, 120, 150.
        expect(dropIndexAt(layout, 51, 2, 0)).toBe(1)
        expect(dropIndexAt(layout, 121, 2, 0)).toBe(2)
        expect(dropIndexAt(layout, 49, 0, 0)).toBe(0)
    })

    test('the single row stays at 0', () => {
        const layout = plain(1)
        expect(dropIndexAt(layout, -5, 0, 0)).toBe(0)
        expect(dropIndexAt(layout, 500, 0, 0)).toBe(0)
    })

    test('sweep: always inside 0..n-1 and never decreasing; exactly on a middle does not count that row', () => {
        for (const n of [1, 5]) {
            for (const gap of [0, 8]) {
                const layout = segmentLayout(keys(n), new Map([['0', 70]]), 44, gap)
                for (let from = 0; from < n; from++) {
                    let previous = -1
                    for (let y = -5000; y <= 5000; y += 7) {
                        const to = dropIndexAt(layout, y, from, gap)
                        expect(to).toBeGreaterThanOrEqual(0)
                        expect(to).toBeLessThanOrEqual(n - 1)
                        expect(to).toBeGreaterThanOrEqual(previous)
                        previous = to
                    }
                }
            }
        }
        const layout = segmentLayout(keys(5), new Map([['0', 70]]), 44, 0)
        const middleOfRow1 = layout.offsets[1] + layout.heights[1] / 2
        expect(dropIndexAt(layout, middleOfRow1, 0, 0)).toBe(0)
    })
})

describe('rowAtY', () => {
    test('above the list is row 0, below the last slot is n', () => {
        const layout = plain(3)
        expect(rowAtY(layout, -50, 0)).toEqual({ index: 0, fraction: 0 })
        expect(rowAtY(layout, 120, 0).index).toBe(3)
        expect(rowAtY(layout, 5000, 0).index).toBe(3)
        expect(rowAtY(plain(0), 10, 0)).toEqual({ index: 0, fraction: 0 })
    })

    test('inside a row the fraction is the position within it, and a slot boundary belongs to the next row', () => {
        const layout = plain(4)
        expect(rowAtY(layout, 0, 0)).toEqual({ index: 0, fraction: 0 })
        expect(rowAtY(layout, 10, 0)).toEqual({ index: 0, fraction: 0.25 })
        expect(rowAtY(layout, 40, 0)).toEqual({ index: 1, fraction: 0 })
        expect(rowAtY(layout, 100, 0)).toEqual({ index: 2, fraction: 0.5 })
        expect(rowAtY(layout, 119.9, 0).index).toBe(2)
    })

    test('a gap counts as the end of the row, and the fraction is over the rendered height', () => {
        const layout = plain(3, 8)
        // Slots are 48 px: row 0 renders 0..40 and the gap is 40..48.
        expect(rowAtY(layout, 20, 8)).toEqual({ index: 0, fraction: 0.5 })
        expect(rowAtY(layout, 44, 8)).toEqual({ index: 0, fraction: 1 })
        expect(rowAtY(layout, 48, 8)).toEqual({ index: 1, fraction: 0 })
        expect(rowAtY(layout, 68, 8)).toEqual({ index: 1, fraction: 0.5 })
    })

    test('mixed measured and fallback heights', () => {
        const layout = segmentLayout(keys(3), new Map([['0', 100], ['2', 20]]), 40, 0)
        // Slots: 0..100, 100..140, 140..160.
        expect(rowAtY(layout, 99, 0).index).toBe(0)
        expect(rowAtY(layout, 100, 0).index).toBe(1)
        expect(rowAtY(layout, 150, 0)).toEqual({ index: 2, fraction: 0.5 })
        expect(rowAtY(layout, 160, 0).index).toBe(3)
    })

    test('sweep: the index never decreases and the fraction stays in 0..1', () => {
        for (const gap of [0, 8]) {
            const layout = segmentLayout(keys(5), new Map([['1', 88]]), 44, gap)
            let previous = 0
            for (let y = -100; y <= 600; y += 3) {
                const { index, fraction } = rowAtY(layout, y, gap)
                expect(index).toBeGreaterThanOrEqual(previous)
                expect(fraction).toBeGreaterThanOrEqual(0)
                expect(fraction).toBeLessThanOrEqual(1)
                previous = index
            }
        }
    })
})

describe('dropLineAt', () => {
    test('moving up the line sits above the target row, centred in the gap', () => {
        const layout = plain(5, 8)
        expect(dropLineAt(layout, 3, 1, 8)).toBe(layout.offsets[1] - 4)
    })

    test('moving down the line sits below the target row, centred in the gap', () => {
        const layout = plain(5, 8)
        expect(dropLineAt(layout, 1, 3, 8)).toBe(layout.offsets[3] + 40 + 4)
        expect(dropLineAt(layout, 1, 3, 8)).not.toBe(layout.offsets[3] - 4)
    })

    test('no move has no line', () => {
        expect(dropLineAt(plain(5), 2, 2, 0)).toBeNull()
    })

    test('the first row clamps at the top of the segment', () => {
        expect(dropLineAt(plain(5, 8), 3, 0, 8)).toBe(0)
    })

    test('a target outside the list has no line', () => {
        expect(dropLineAt(plain(3), 0, 3, 0)).toBeNull()
    })
})
