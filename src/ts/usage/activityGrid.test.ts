import { describe, expect, test } from 'vitest'
import { ACTIVITY_MAX_WEEKS, buildActivityGrid, cellSizeFor, levelsByRank, weeksThatFit } from './activityGrid'

/** A statics object holding `tokens` input tokens under the chat purpose on each given day. */
function staticsWith(days: Record<string, number>): Record<string, number> {
    const statics: Record<string, number> = {}
    for (const [day, tokens] of Object.entries(days)) {
        statics[`u2|${day}|chat|i`] = tokens
    }
    return statics
}

// Wednesday 2026-06-10.
const NOW = new Date(2026, 5, 10, 15, 30)

describe('levelsByRank', () => {
    test('a single active day is the strongest level and zero tokens get none', () => {
        expect(levelsByRank([0, 500]).get(500)).toBe(4)
        expect(levelsByRank([0]).size).toBe(0)
    })

    test('one outlier day does not flatten the other days to the faintest level', () => {
        const levels = levelsByRank([10, 20, 30, 40, 50, 60, 70, 10_000_000])
        expect(levels.get(10)).toBe(1)
        expect(levels.get(30)).toBe(2)
        expect(levels.get(50)).toBe(3)
        expect(levels.get(10_000_000)).toBe(4)
    })

    test('equal totals share one level', () => {
        const levels = levelsByRank([5, 5, 5, 5, 100])
        expect(levels.get(5)).toBe(levels.get(5))
        expect(levels.size).toBe(2)
    })
})

describe('buildActivityGrid', () => {
    test('the last column ends at today with the later weekdays empty, and starts on a Sunday', () => {
        const grid = buildActivityGrid({}, NOW, 4)
        expect(grid.weeks).toHaveLength(4)
        expect(grid.to).toBe('2026-06-10')
        expect(grid.from).toBe('2026-05-17')
        const last = grid.weeks[3]
        expect(last.map((cell) => cell?.day ?? null)).toEqual(['2026-06-07', '2026-06-08', '2026-06-09', '2026-06-10', null, null, null])
        expect(grid.weeks[0][0]?.day).toBe('2026-05-17')
    })

    test('days with tokens carry their total and a level; days without are level 0', () => {
        const grid = buildActivityGrid(staticsWith({ '2026-06-09': 100, '2026-06-10': 900 }), NOW, 2)
        const flat = grid.weeks.flat().filter((cell) => cell !== null)
        expect(flat.find((cell) => cell.day === '2026-06-09')).toMatchObject({ tokens: 100, level: 2 })
        expect(flat.find((cell) => cell.day === '2026-06-10')).toMatchObject({ tokens: 900, level: 4 })
        expect(flat.find((cell) => cell.day === '2026-06-08')).toMatchObject({ tokens: 0, level: 0 })
        expect(grid.totalTokens).toBe(1000)
        expect(grid.activeDays).toBe(2)
        expect(grid.busiest).toEqual({ day: '2026-06-10', tokens: 900 })
    })

    test('days outside the window and the undated overflow are not counted', () => {
        const statics = { ...staticsWith({ '2026-06-10': 10, '2025-01-01': 999 }), 'u2|ovf|chat|i': 5000, 'u1|2026-06|m|chat|i': 7 }
        const grid = buildActivityGrid(statics, NOW, 3)
        expect(grid.totalTokens).toBe(10)
    })

    test('an empty or non-object statics gives an all-zero grid with no busiest day', () => {
        for (const statics of [{}, undefined, null, 'x']) {
            const grid = buildActivityGrid(statics, NOW, 3)
            expect(grid.totalTokens).toBe(0)
            expect(grid.busiest).toBeNull()
            expect(grid.weeks.flat().filter((cell) => cell !== null).every((cell) => cell.level === 0)).toBe(true)
        }
    })

    test('the column count is clamped to 1..53', () => {
        expect(buildActivityGrid({}, NOW, 0).weeks).toHaveLength(1)
        expect(buildActivityGrid({}, NOW, 500).weeks).toHaveLength(ACTIVITY_MAX_WEEKS)
    })

    test('month labels sit on the column holding the 1st, and a first-column label that would collide is dropped', () => {
        const grid = buildActivityGrid({}, NOW, 12)
        const labelled = grid.monthStarts.map((month, column) => [column, month]).filter(([, month]) => month !== null)
        expect(labelled.map(([, month]) => month)).toEqual([4, 5, 6])
        expect(grid.monthStarts[0]).toBeNull()
    })

    test('a day change across a daylight-saving shift still yields seven distinct days per column', () => {
        const grid = buildActivityGrid({}, new Date(2026, 2, 30, 12), 4)
        const days = grid.weeks.flat().filter((cell) => cell !== null).map((cell) => cell.day)
        expect(new Set(days).size).toBe(days.length)
    })
})

describe('weeksThatFit', () => {
    test('fits whole columns of cell plus gap after the last gap, within 1..53', () => {
        expect(weeksThatFit(300, 11, 3)).toBe(21)
        expect(weeksThatFit(5, 11, 3)).toBe(1)
        expect(weeksThatFit(5000, 11, 3)).toBe(ACTIVITY_MAX_WEEKS)
        expect(weeksThatFit(0, 11, 3)).toBe(ACTIVITY_MAX_WEEKS)
    })
})

describe('cellSizeFor', () => {
    test('keeps the base size until a year of weeks fits, then grows to span the width, up to the ceiling', () => {
        expect(cellSizeFor(739, 11, 3, 22)).toBe(11)
        expect(cellSizeFor(500, 11, 3, 22)).toBe(11)
        expect(cellSizeFor(1000, 11, 3, 22)).toBe(15)
        expect(cellSizeFor(1400, 11, 3, 22)).toBe(22)
        expect(cellSizeFor(5000, 11, 3, 22)).toBe(22)
    })

    test('an unmeasured width keeps the base size', () => {
        expect(cellSizeFor(0, 11, 3, 22)).toBe(11)
        expect(cellSizeFor(Number.NaN, 11, 3, 22)).toBe(11)
    })

    test('the grown grid never exceeds the width', () => {
        for (let width = 740; width < 1500; width += 37) {
            const cell = cellSizeFor(width, 11, 3, 22)
            expect(ACTIVITY_MAX_WEEKS * (cell + 3) - 3).toBeLessThanOrEqual(width)
        }
    })
})
