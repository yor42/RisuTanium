/**
 * The per-conversation usage model and token cap (#1266 S3): the tolerant reader, the copy-on-write accumulator, the cap
 * rules (default, off, allowance, Continue, edit) and the price roll-up. Pure functions; nothing is mocked except the
 * price lookup, which each test supplies.
 */
import { describe, expect, test } from 'vitest'
import {
    addUsage, capJson, capLimit, capReached, capTokens, continueCap, DEFAULT_TOKEN_CAP, editCap, emptyUsage, hasEstimate, readCap, readUsage, usageCost, usageJson, usedTokens,
    USAGE_MODELS_MAX, type PriceOf,
} from '../conversations/conversationUsage'

const reported = (input: number, output = 0, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite })

describe('addUsage and usedTokens', () => {
    test('reported kinds and estimates land in their own columns and every kind counts toward used', () => {
        let usage = addUsage(emptyUsage(), { modelKey: 'm', reported: reported(10, 20, 30, 40), estimated: null })
        usage = addUsage(usage, { modelKey: 'm', reported: null, estimated: { input: 5, output: 6 } })

        expect(usage.byModel).toEqual([{ modelKey: 'm', i: 10, o: 20, cr: 30, cw: 40, ei: 5, eo: 6 }])
        expect(usedTokens(usage)).toBe(10 + 20 + 30 + 40 + 5 + 6)
        expect(hasEstimate(usage)).toBe(true)
        expect(hasEstimate(addUsage(emptyUsage(), { modelKey: 'm', reported: reported(1), estimated: null }))).toBe(false)
    })

    test('cache read and cache write alone count (a run that reported only cache kinds still spends)', () => {
        const usage = addUsage(emptyUsage(), { modelKey: 'm', reported: reported(0, 0, 700, 300), estimated: null })

        expect(usedTokens(usage)).toBe(1000)
    })

    test('it returns a new object and leaves its input untouched', () => {
        const before = addUsage(emptyUsage(), { modelKey: 'm', reported: reported(1), estimated: null })
        const snapshot = JSON.stringify(before)

        const after = addUsage(before, { modelKey: 'm', reported: reported(5), estimated: null })

        expect(after).not.toBe(before)
        expect(after.byModel[0]).not.toBe(before.byModel[0])
        expect(JSON.stringify(before)).toBe(snapshot)
    })

    test('a model beyond the sixteenth folds into the overflow row', () => {
        let usage = emptyUsage()
        for (let index = 0; index < USAGE_MODELS_MAX + 3; index++) {
            usage = addUsage(usage, { modelKey: `model-${index}`, reported: reported(1), estimated: null })
        }

        expect(usage.byModel).toHaveLength(USAGE_MODELS_MAX + 1)
        expect(usage.byModel.at(-1)).toMatchObject({ modelKey: '*', i: 3 })
        expect(usedTokens(usage)).toBe(USAGE_MODELS_MAX + 3)
    })
})

describe('readUsage', () => {
    test('absent or malformed reads as empty and never throws', () => {
        for (const value of [undefined, null, 5, 'x', [], {}, { byModel: 3 }, { byModel: [null, 4, 'x', { i: 1 }] }]) {
            expect(readUsage(value).byModel).toEqual([])
        }
    })

    test('a bad count reads as 0 and a negative one is clamped', () => {
        const usage = readUsage({ byModel: [{ modelKey: 'm', i: -5, o: Number.NaN, cr: 'x', cw: Infinity, ei: 3, eo: 4 }] })

        expect(usage.byModel).toEqual([{ modelKey: 'm', i: 0, o: 0, cr: 0, cw: 0, ei: 3, eo: 4 }])
    })

    test('a stored list round-trips', () => {
        const stored = addUsage(addUsage(emptyUsage(), { modelKey: 'a', reported: reported(1, 2), estimated: null }), { modelKey: 'b', reported: null, estimated: { input: 3, output: 4 } })

        expect(readUsage(JSON.parse(JSON.stringify(stored)))).toEqual(stored)
    })
})

describe('model key bound', () => {
    test('(R) addUsage and readUsage cut a 5000-character key to 256 code points', () => {
        const long = 'x'.repeat(5000)
        const added = addUsage(emptyUsage(), { modelKey: long, reported: reported(1), estimated: null })
        const read = readUsage({ byModel: [{ modelKey: long, i: 1 }] })

        expect(Array.from(added.byModel[0].modelKey)).toHaveLength(256)
        expect(Array.from(read.byModel[0].modelKey)).toHaveLength(256)
        // The cut is on code points: an astral character is never split.
        const astral = addUsage(emptyUsage(), { modelKey: '\u{1F600}'.repeat(300), reported: reported(1), estimated: null })
        expect(Array.from(astral.byModel[0].modelKey)).toHaveLength(256)
        // A second send under the same long key adds to the same row.
        expect(addUsage(added, { modelKey: long, reported: reported(2), estimated: null }).byModel).toHaveLength(1)
    })
})

describe('carry of unknown members', () => {
    test('(R) readUsage keeps unknown row and top-level members; addUsage and usageJson carry them', () => {
        const stored = { byModel: [{ modelKey: 'm', i: 10, r: 99 }], byPurpose: { x: 1 } }

        const usage = addUsage(readUsage(stored), { modelKey: 'm', reported: reported(5), estimated: null })

        expect(usageJson(usage)).toEqual({ byPurpose: { x: 1 }, byModel: [{ r: 99, modelKey: 'm', i: 15, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 }] })
        expect(usage.memoryOnly).toBeUndefined()
    })

    test('(R) a present but unreadable usage, or one holding an unreadable row, is memory only; absent is not', () => {
        expect(readUsage({ v: 2, totals: [1] }).memoryOnly).toBe(true)
        expect(readUsage('junk').memoryOnly).toBe(true)
        expect(readUsage(null).memoryOnly).toBe(true)
        expect(readUsage({ byModel: [{ modelKey: 'm', i: 1 }, 4] })).toMatchObject({ memoryOnly: true, byModel: [{ modelKey: 'm', i: 1 }] })
        expect(readUsage(undefined).memoryOnly).toBeUndefined()
        expect(addUsage(readUsage('junk'), { modelKey: 'm', reported: reported(1), estimated: null }).memoryOnly).toBe(true)
    })

    test('(R) cap writes keep unknown members; an edit to 0 drops the allowance only', () => {
        const cap = readCap({ tokens: 1000, allowance: 1200, mode: 'hard' })

        expect(capJson(continueCap(1500, cap))).toEqual({ mode: 'hard', tokens: 1000, allowance: 2500 })
        expect(capJson(editCap(1500, cap, 300)!)).toEqual({ mode: 'hard', tokens: 300, allowance: 1800 })
        expect(capJson(editCap(1500, cap, 0)!)).toEqual({ mode: 'hard', tokens: 0 })
        expect(readCap(undefined)).toEqual({})
        expect(readCap([1]).memoryOnly).toBe(true)
        expect(editCap(0, readCap('junk'), 10)!.memoryOnly).toBe(true)
    })

    test('(R) a stored member named __proto__ is kept as an own member, not lost to the prototype', () => {
        const stored = JSON.parse('{"byModel":[],"__proto__":{"a":1}}')

        const written = usageJson(addUsage(readUsage(stored), { modelKey: 'm', reported: reported(1), estimated: null }))

        expect(Object.keys(written)).toContain('__proto__')
        expect(Object.getOwnPropertyDescriptor(written, '__proto__')?.value).toEqual({ a: 1 })
        expect(Object.getPrototypeOf(written)).toBe(Object.prototype)
    })
})

describe('the cap rules', () => {
    test('absent reads as the default 500000 and 0 is off', () => {
        expect(capTokens(undefined)).toBe(DEFAULT_TOKEN_CAP)
        expect(capTokens({})).toBe(500_000)
        expect(capLimit({})).toBe(500_000)
        expect(capLimit({ tokens: 0 })).toBeNull()
        expect(capLimit({ tokens: 0, allowance: 10 })).toBeNull()
        expect(capReached(10 ** 9, { tokens: 0 })).toBe(false)
    })

    test('the limit is reached at exactly the limit, not one below', () => {
        expect(capReached(499_999, {})).toBe(false)
        expect(capReached(500_000, {})).toBe(true)
        expect(capReached(500_001, {})).toBe(true)
        expect(capReached(999, { tokens: 1000, allowance: 1200 })).toBe(false)
        expect(capReached(1200, { tokens: 1000, allowance: 1200 })).toBe(true)
    })

    test('Continue sets the allowance to the usage now plus one cap, never the old allowance plus a cap', () => {
        const first = continueCap(1_200_000, {})
        expect(first).toEqual({ allowance: 1_700_000 })
        expect(capLimit(first)).toBe(1_700_000)

        const second = continueCap(1_700_000, first)
        expect(second.allowance).toBe(2_200_000)
        // A Continue taken late does not carry the unused part of the old allowance.
        expect(continueCap(1_800_000, first).allowance).toBe(2_300_000)
        expect(continueCap(10, { tokens: 1000 })).toEqual({ tokens: 1000, allowance: 1010 })
    })

    test('an edit recomputes the allowance from the usage now; 0 removes the cap; a bad value is refused', () => {
        expect(editCap(1_200_000, { allowance: 1_700_000 }, 300_000)).toEqual({ tokens: 300_000, allowance: 1_500_000 })
        expect(editCap(1_200_000, { tokens: 1000, allowance: 5 }, 0)).toEqual({ tokens: 0 })
        for (const bad of [-1, 1.5, Number.NaN, Infinity, 2 ** 60]) {
            expect(editCap(0, {}, bad)).toBeNull()
        }
    })
})

describe('usageCost', () => {
    const catalog = (input: string, output: string): { price: { input: string, output: string }, source: 'catalog' } => ({ price: { input, output }, source: 'catalog' })
    const row = (modelKey: string, i: number, o: number) => addUsage(emptyUsage(), { modelKey, reported: reported(i, o), estimated: null }).byModel[0]
    const priceOf: PriceOf = (modelKey) => {
        if (modelKey === 'cheap') {
            return catalog('0.000001', '0.000002')
        }
        if (modelKey === 'dear') {
            return catalog('0.00001', '0.00002')
        }
        if (modelKey === 'half') {
            return { price: { input: '0.000001' }, source: 'catalog' }
        }
        return { price: undefined, source: 'none' }
    }

    test('every model priced gives priced with the exact sum', () => {
        const usage = { byModel: [row('cheap', 1000, 500), row('dear', 100, 50)] }

        // 1000*1e-6 + 500*2e-6 + 100*1e-5 + 50*2e-5 = 0.001 + 0.001 + 0.001 + 0.001
        expect(usageCost(usage, priceOf)).toEqual({ kind: 'priced', usd: '0.004' })
    })

    test('an estimate is priced as input and output', () => {
        const usage = addUsage(emptyUsage(), { modelKey: 'cheap', reported: null, estimated: { input: 1000, output: 500 } })

        expect(usageCost(usage, priceOf)).toEqual({ kind: 'priced', usd: '0.002' })
    })

    test('a priced model next to an unpriced one is at-least with the priced part', () => {
        const usage = { byModel: [row('cheap', 1000, 500), row('mystery', 99, 99)] }

        expect(usageCost(usage, priceOf)).toEqual({ kind: 'at-least', usd: '0.002' })
    })

    test('a model priced for input only is at-least, never priced', () => {
        const usage = { byModel: [row('half', 1000, 500)] }

        expect(usageCost(usage, priceOf)).toEqual({ kind: 'at-least', usd: '0.001' })
    })

    test('nothing priced is unknown, never zero, and an empty conversation is unknown too', () => {
        expect(usageCost({ byModel: [row('mystery', 100, 100)] }, priceOf)).toEqual({ kind: 'unknown' })
        expect(usageCost({ byModel: [row('mystery', 100, 100)] }, () => undefined)).toEqual({ kind: 'unknown' })
        expect(usageCost(emptyUsage(), priceOf)).toEqual({ kind: 'unknown' })
    })

    test('the overflow row is never priced, so a priced total with it is at-least', () => {
        const usage = { byModel: [row('cheap', 1000, 500), row('*', 5000, 5000)] }

        expect(usageCost(usage, () => catalog('0.000001', '0.000002'))).toEqual({ kind: 'at-least', usd: '0.002' })
    })
})
