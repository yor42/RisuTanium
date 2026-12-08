import { describe, expect, test } from 'vitest'
import { orderAfterDrop, remapHeights } from './rowReorder'

describe('orderAfterDrop', () => {
    test('a row dropped after a mounted row lands right after it, past unmounted rows', () => {
        // rows 40..44 mounted of 100; row 40 dragged to the end of the mounted run
        expect(orderAfterDrop(100, 40, [null, 41, 42, 43, 44, 40, null])?.slice(38, 46)).toEqual([38, 39, 41, 42, 43, 44, 40, 45])
    })

    test('a row dropped at the top of the mounted run lands before the first mounted row', () => {
        expect(orderAfterDrop(100, 44, [null, 44, 40, 41, 42, 43, null])?.slice(38, 46)).toEqual([38, 39, 44, 40, 41, 42, 43, 45])
    })

    test('a plain list (no spacers) reorders as the DOM reads', () => {
        expect(orderAfterDrop(4, 0, [1, 2, 0, 3])).toEqual([1, 2, 0, 3])
    })

    test('a drop the DOM does not describe is refused', () => {
        expect(orderAfterDrop(4, 9, [0, 1, 2, 3])).toBeNull()
        expect(orderAfterDrop(4, 1, [null, 1, null])).toBeNull()
    })

    test('the result is a permutation', () => {
        const order = orderAfterDrop(100, 41, [null, 40, 42, 41, 43, null])!
        expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 100 }, (_, i) => i))
    })
})

// Specification of a new helper, not a regression reproducer: it does not exist before the fix.
describe('remapHeights', () => {
    const item = (name: string) => ({ name })
    const entries = (heights: Map<string, number>) => Array.from(heights.entries()).sort((a, b) => Number(a[0]) - Number(b[0]))

    test('a permutation carries every stored height with its entry', () => {
        const [a, b, c, d] = [item('a'), item('b'), item('c'), item('d')]
        const heights = new Map([['0', 10], ['1', 20], ['2', 30], ['3', 40]])
        remapHeights(heights, [a, b, c, d], [c, a, d, b])
        expect(entries(heights)).toEqual([['0', 30], ['1', 10], ['2', 40], ['3', 20]])
    })

    test('a moved entry that is a copy keeps its height through the origin alias', () => {
        const [a, b, c] = [item('a'), item('b'), item('c')]
        const copy = { ...a }
        const heights = new Map([['0', 10], ['1', 20], ['2', 30]])
        remapHeights(heights, [a, b, c], [b, c, copy], (entry) => (entry === copy ? a : entry))
        expect(entries(heights)).toEqual([['0', 20], ['1', 30], ['2', 10]])
    })

    test('an entry with no stored height gets none, and an entry left out of the new order takes its height with it', () => {
        const [a, b, c] = [item('a'), item('b'), item('c')]
        const heights = new Map([['0', 10], ['2', 30]])
        remapHeights(heights, [a, b, c], [b, c, a])
        expect(entries(heights)).toEqual([['1', 30], ['2', 10]])
        remapHeights(heights, [b, c, a], [c, a])
        expect(entries(heights)).toEqual([['0', 30], ['1', 10]])
    })

    test('the identity order changes nothing and the map object is kept', () => {
        const [a, b] = [item('a'), item('b')]
        const heights = new Map([['0', 10], ['1', 20]])
        const same = heights
        remapHeights(heights, [a, b], [a, b])
        expect(heights).toBe(same)
        expect(entries(heights)).toEqual([['0', 10], ['1', 20]])
    })

    test('a folder regroup that pulls a later child up shifts the heights of the rows it passes', () => {
        const [folder, child1, x, y, child2] = [item('F'), item('c1'), item('x'), item('y'), item('c2')]
        const heights = new Map([['0', 40], ['1', 41], ['2', 300], ['3', 43], ['4', 44]])
        remapHeights(heights, [folder, child1, x, y, child2], [folder, child1, child2, x, y])
        expect(entries(heights)).toEqual([['0', 40], ['1', 41], ['2', 44], ['3', 300], ['4', 43]])
    })

    test('keys never outgrow the new order', () => {
        const rows = Array.from({ length: 50 }, (_, i) => item(String(i)))
        const heights = new Map(rows.map((_, i) => [String(i), 40 + i] as [string, number]))
        remapHeights(heights, rows, rows.slice(10))
        expect(heights.size).toBe(40)
        expect(Math.max(...Array.from(heights.keys(), Number))).toBe(39)
        expect(heights.get('0')).toBe(50)
    })
})

describe('remapHeights without the origin alias', () => {
    test('a copy is not found and its height is dropped, which is why the caller passes the alias', () => {
        const a = { name: 'a' }
        const copy = { ...a }
        const heights = new Map([['0', 10]])
        remapHeights(heights, [a], [copy])
        expect(heights.size).toBe(0)
    })
})
