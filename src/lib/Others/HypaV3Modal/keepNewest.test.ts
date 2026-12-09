import { describe, test, expect } from 'vitest'
import type { SerializableSummary } from 'src/ts/process/memory/hypav3'
import { applyKeepNewest, parseKeepCount, planKeepNewest, undoKeepNewest } from './keepNewest'

function list(stars: number[], total: number): SerializableSummary[] {
    return Array.from({ length: total }, (_, i) => ({ text: `s${i}`, chatMemos: [], isImportant: stars.includes(i) }))
}

describe('keepNewest', () => {
    test('T7b-N1: keeps the newest N and every starred older one, in stored order', () => {
        const summaries = list([1, 4], 8)
        const plan = planKeepNewest(summaries, 3)
        expect(plan.keep.map((s) => s.text)).toEqual(['s1', 's4', 's5', 's6', 's7'])
        expect(plan.removedCount).toBe(3)
        expect(plan.starredOutsideNewest).toBe(2)
    })

    test('T7b-N1b: N at or above the length removes nothing and apply returns no record', () => {
        const holder = { summaries: list([], 3) }
        const plan = planKeepNewest(holder.summaries, 5)
        expect(plan.removedCount).toBe(0)
        expect(applyKeepNewest(holder, plan)).toBeNull()
        expect(holder.summaries).toHaveLength(3)
    })

    test('T7b-N2: Undo restores the removed summaries at their old positions', () => {
        const holder = { summaries: list([0], 6) }
        const original = [...holder.summaries]
        const record = applyKeepNewest(holder, planKeepNewest(holder.summaries, 2))!
        expect(holder.summaries.map((s) => s.text)).toEqual(['s0', 's4', 's5'])
        expect(undoKeepNewest(record, holder)).toBe(true)
        expect(holder.summaries).toEqual(original)
        expect(holder.summaries.every((s, i) => s === original[i])).toBe(true)
    })

    test('T7b-N3: Undo refuses after a later add, delete, reorder or replaced data', () => {
        const make = () => {
            const holder = { summaries: list([], 6) }
            return { holder, record: applyKeepNewest(holder, planKeepNewest(holder.summaries, 2))! }
        }
        let c = make()
        c.holder.summaries = [...c.holder.summaries, { text: 'new', chatMemos: [], isImportant: false }]
        expect(undoKeepNewest(c.record, c.holder)).toBe(false)
        c = make()
        c.holder.summaries = c.holder.summaries.slice(1)
        expect(undoKeepNewest(c.record, c.holder)).toBe(false)
        c = make()
        c.holder.summaries = [...c.holder.summaries].reverse()
        expect(undoKeepNewest(c.record, c.holder)).toBe(false)
        c = make()
        expect(undoKeepNewest(c.record, { summaries: [...c.holder.summaries] })).toBe(false)
        expect(undoKeepNewest(c.record, null)).toBe(false)
        expect(c.holder.summaries).toHaveLength(2)
    })

    test('T7b-G1: guard: the count must be a whole number of at least 1', () => {
        expect(parseKeepCount(' 5 ')).toBe(5)
        for (const bad of ['', '0', '-1', '1.5', 'abc', '1e3', '9999999999']) expect(parseKeepCount(bad)).toBeNull()
    })
})
