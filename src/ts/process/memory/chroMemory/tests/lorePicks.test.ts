import { describe, expect, test } from 'vitest'
import { clampLorePicks, LORE_PICKS_DEFAULT, LORE_PICKS_RANGE, lorePicksOf } from '../lorePicks'
import { LORE_MAX_PICKS } from '../loreRecall'

describe('T4 the Lore Plus pick cap (new-behaviour guard; the module is new, so there is no pre-fix base)', () => {
    test('the default is three, the range is 1 to 8, and the recall constant follows the default', () => {
        expect(LORE_PICKS_DEFAULT).toBe(3)
        expect(LORE_PICKS_RANGE).toEqual({ min: 1, max: 8 })
        expect(LORE_MAX_PICKS).toBe(3)
    })

    test('an owner with no usable cap reads the default', () => {
        for (const owner of [undefined, null, {}, { loreMaxPicks: undefined }, { loreMaxPicks: null }, { loreMaxPicks: Number.NaN }, { loreMaxPicks: Number.POSITIVE_INFINITY }, { loreMaxPicks: '4' }, { loreMaxPicks: true }, { loreMaxPicks: [5] }]) {
            expect(lorePicksOf(owner as { loreMaxPicks?: unknown } | null | undefined), JSON.stringify(owner)).toBe(3)
        }
    })

    test('a stored number is rounded and clamped into the range on every read', () => {
        expect(lorePicksOf({ loreMaxPicks: 1 })).toBe(1)
        expect(lorePicksOf({ loreMaxPicks: 8 })).toBe(8)
        expect(lorePicksOf({ loreMaxPicks: 5 })).toBe(5)
        expect(lorePicksOf({ loreMaxPicks: 0 })).toBe(1)
        expect(lorePicksOf({ loreMaxPicks: -7 })).toBe(1)
        expect(lorePicksOf({ loreMaxPicks: 99 })).toBe(8)
        expect(lorePicksOf({ loreMaxPicks: 2.6 })).toBe(3)
        expect(lorePicksOf({ loreMaxPicks: 2.4 })).toBe(2)
    })

    test('clampLorePicks answers null for a non-number, so a cleared field is distinguishable from a clamped one', () => {
        expect(clampLorePicks(null)).toBeNull()
        expect(clampLorePicks(undefined)).toBeNull()
        expect(clampLorePicks('4')).toBeNull()
        expect(clampLorePicks(Number.NaN)).toBeNull()
        expect(clampLorePicks(0)).toBe(1)
        expect(clampLorePicks(99)).toBe(8)
    })
})
