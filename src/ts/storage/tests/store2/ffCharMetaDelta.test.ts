// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { JsonObject, JsonValue } from 'src/ts/storage/blockFrame'
import { charMetaChoices, classifyCharMeta, type CharMetaDecision, type CharMetaSlots } from 'src/ts/storage/store2/fastForward/delta'

/** The meta field's classifier over plain values: pure, with every input deep-frozen so a write to one throws. */

function frozen<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
        Object.values(value).forEach(frozen)
        Object.freeze(value)
    }
    return value
}

const v1 = (...entries: JsonObject[]): JsonObject => ({ v: 1, entries })

function slots(mine: string[], theirs: string[], result: string[] = [...new Set([...mine, ...theirs])]): CharMetaSlots {
    return { mine: new Set(mine), theirs: new Set(theirs), result: new Set(result) }
}

const BOTH = slots(['a', 'b', 'c'], ['a', 'b', 'c'])

function classify(base: JsonValue | undefined, mine: JsonValue | undefined, theirs: JsonValue | undefined, set: CharMetaSlots = BOTH): CharMetaDecision {
    return classifyCharMeta(frozen(structuredClone(base)), frozen(structuredClone(mine)), frozen(structuredClone(theirs)), {
        mine: frozen(new Set(set.mine)), theirs: frozen(new Set(set.theirs)), result: frozen(new Set(set.result)),
    })
}

function taken(decision: CharMetaDecision): JsonValue | undefined {
    if (decision.kind !== 'take') {
        throw new Error(`Not a take: ${decision.kind}`)
    }
    return decision.value
}

function conflicting(decision: CharMetaDecision) {
    if (decision.kind !== 'conflict') {
        throw new Error(`Not a conflict: ${decision.kind}`)
    }
    return decision
}

const rows = (value: JsonValue | undefined): JsonValue => (value as JsonObject & { entries: JsonObject[] }).entries[0].log as JsonValue

describe('classifyCharMeta', () => {
    test('N10 the log is the union of both sides, deduplicated, ordered by time, capped to the newest 20 after the union', () => {
        const base = v1({ chaId: 'a', log: [[1, 'x']] })
        const mine = v1({ chaId: 'a', log: [[1, 'x'], [5, 'm']] })
        const theirs = v1({ chaId: 'a', log: [[1, 'x'], [3, 't'], [5, 'm']] })
        expect(rows(taken(classify(base, mine, theirs)))).toEqual([[1, 'x'], [3, 't'], [5, 'm']])

        const mineMany = v1({ chaId: 'a', log: Array.from({ length: 15 }, (_, i) => [i, 'm']) })
        const theirsMany = v1({ chaId: 'a', log: Array.from({ length: 15 }, (_, i) => [100 + i, 't']) })
        const merged = rows(taken(classify(v1({ chaId: 'a', log: [[0, 'm']] }), mineMany, theirsMany))) as number[][]
        expect(merged).toHaveLength(20)
        expect(merged.map(row => row[0])).toEqual([...Array.from({ length: 5 }, (_, i) => i + 10), ...Array.from({ length: 15 }, (_, i) => 100 + i)])
    })

    test('N11 a side this build cannot read decides the whole value with no merge', () => {
        const unreadable = { v: 99, entries: [{ chaId: 'a', thumb: 'assets/x.png' }] }
        const base = v1({ chaId: 'a', memo: 'm0' })
        expect(taken(classify(base, base, unreadable))).toEqual(unreadable)
        expect(classify(base, unreadable, base)).toEqual({ kind: 'keep' })
        const both = conflicting(classify(base, v1({ chaId: 'a', memo: 'm1' }), unreadable))
        expect(both.preferMine).toEqual(v1({ chaId: 'a', memo: 'm1' }))
        expect(both.preferTheirs).toEqual(unreadable)
    })

    test('N12 an unknown import source is carried, a removal beats an unchanged entry, a removal against a change conflicts', () => {
        const base = { v: 1, entries: [{ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b0' }], imports: { other: { z: 1 } } }
        const mine = { v: 1, entries: [{ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b0' }], imports: { other: { z: 1 }, cmv5: { done: 7 } } }
        const theirs = { v: 1, entries: [{ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b0' }], imports: { other: { z: 2 }, assetGod: { dismissed: 9 } } }
        expect(taken(classify(base, mine, theirs))).toEqual({
            v: 1, entries: base.entries, imports: { other: { z: 2 }, assetGod: { dismissed: 9 }, cmv5: { done: 7 } },
        })
        // Both slots are held on both sides, so an entry dropped on one side is a deletion of that entry.
        const droppedBy = (entries: JsonObject[]) => ({ v: 1, entries })
        expect(taken(classify(base, base, droppedBy([{ chaId: 'a', memo: 'a0' }])))).toEqual(droppedBy([{ chaId: 'a', memo: 'a0' }]))
        const clash = conflicting(classify(base, droppedBy([{ chaId: 'a', memo: 'a0' }]), droppedBy([{ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b1' }])))
        expect(clash.preferMine).toEqual(droppedBy([{ chaId: 'a', memo: 'a0' }]))
        expect(clash.preferTheirs).toEqual(droppedBy([{ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b1' }]))
        // Two different values of one unknown source conflict as a whole; known marker keys merge per key.
        const sources = conflicting(classify(
            { v: 1, entries: [], imports: { other: { z: 1 }, cmv5: { done: 1 } } },
            { v: 1, entries: [], imports: { other: { z: 2 }, cmv5: { done: 1, dismissed: 3 } } },
            { v: 1, entries: [], imports: { other: { z: 3 }, cmv5: { done: 5 } } },
        ))
        expect(sources.preferMine).toEqual({ v: 1, entries: [], imports: { other: { z: 2 }, cmv5: { done: 5, dismissed: 3 } } })
        expect(sources.preferTheirs).toEqual({ v: 1, entries: [], imports: { other: { z: 3 }, cmv5: { done: 5, dismissed: 3 } } })
    })

    test('G2-1 an entry absent on a side that holds the slot reads as all fields absent: a different-field change on the other side is no conflict', () => {
        const base = v1({ chaId: 'a', memo: 'm0' })
        const cleared = v1()
        const withThumb = v1({ chaId: 'a', memo: 'm0', thumb: 'assets/t.png' })
        const withLog = v1({ chaId: 'a', memo: 'm0', log: [[5, 'update']] })
        // (a) theirs set a thumbnail while mine cleared the memo and lost the entry.
        expect(taken(classify(base, cleared, withThumb))).toEqual(v1({ chaId: 'a', thumb: 'assets/t.png' }))
        // (b) theirs appended a log row.
        expect(taken(classify(base, cleared, withLog))).toEqual(v1({ chaId: 'a', log: [[5, 'update']] }))
        // (c) the mirror of (a).
        expect(taken(classify(base, withThumb, cleared))).toEqual(v1({ chaId: 'a', thumb: 'assets/t.png' }))
        // (d) a base thumbnail on an absent side reads as absent, not as base's.
        const thumbBase = v1({ chaId: 'a', thumb: 'assets/x.png' })
        expect(taken(classify(thumbBase, cleared, v1({ chaId: 'a', thumb: 'assets/x.png', log: [[5, 'update']] })))).toEqual(v1({ chaId: 'a', log: [[5, 'update']] }))
        // The same field changed on both sides stays a conflict.
        conflicting(classify(base, cleared, v1({ chaId: 'a', memo: 'm1' })))
    })
    test('N25 frozen inputs give the same result twice, with nothing thrown and nothing written to an input', () => {
        const base = v1({ chaId: 'a', memo: 'a0', log: [[1, 'x']] }, { chaId: 'b' })
        const mine = v1({ chaId: 'a', memo: 'a1', log: [[1, 'x'], [4, 'y']] }, { chaId: 'b' })
        const theirs = v1({ chaId: 'a', memo: 'a2' }, { chaId: 'b', memo: 'b1' })
        const first = classify(base, mine, theirs)
        const second = classify(base, mine, theirs)
        expect(first).toEqual(second)
        expect(first.kind).toBe('conflict')
        const fine = classify(base, mine, v1({ chaId: 'a', memo: 'a0', log: [[1, 'x']] }, { chaId: 'b', memo: 'b1' }))
        expect(fine.kind).toBe('take')
    })

    describe('N26 membership rules and the unreadable side', () => {
        const base = v1({ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b0' })

        test('a side without the slot reads as base, so a removal there is not a change', () => {
            const mineLacksB = slots(['a'], ['a', 'b'], ['a'])
            // Mine holds no slot for b, so its dropped entry reads as base's; theirs edited b; the result lacks b.
            const decision = classify(base, v1({ chaId: 'a', memo: 'a0' }), v1({ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b1' }), mineLacksB)
            expect(decision).toEqual({ kind: 'keep' })
        })

        test('a side without the slot reads as base on the theirs side too', () => {
            const theirsLacksB = slots(['a', 'b'], ['a'], ['a', 'b'])
            const decision = classify(base, v1({ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b1' }), v1({ chaId: 'a', memo: 'a0' }), theirsLacksB)
            expect(decision).toEqual({ kind: 'keep' })
        })

        test('the result filter drops entries no result slot carries, once, even when theirs equals base', () => {
            const orphaned = v1({ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b0' })
            const decision = classify(orphaned, orphaned, orphaned, slots(['a', 'b'], ['a', 'b'], ['a']))
            expect(taken(decision)).toEqual(v1({ chaId: 'a', memo: 'a0' }))
        })

        test('a conflicting entry is detected before the filter and a conflict value keeps its own entries', () => {
            const mine = v1({ chaId: 'a', memo: 'a1' }, { chaId: 'b', memo: 'b0' })
            const theirs = v1({ chaId: 'a', memo: 'a2' }, { chaId: 'b', memo: 'b0' })
            // The result drops b, yet a conflicts, so the decision is a conflict whose values keep a and not b.
            const decision = conflicting(classify(base, mine, theirs, slots(['a', 'b'], ['a', 'b'], ['a'])))
            expect(decision.preferMine).toEqual(v1({ chaId: 'a', memo: 'a1' }))
            expect(decision.preferTheirs).toEqual(v1({ chaId: 'a', memo: 'a2' }))
            expect(decision.unreadable).toBe('none')
        })

        test('a conflict is decided before the filter: an entry in conflict stays one even when the result carries no slot for it', () => {
            const mine = v1({ chaId: 'a', memo: 'a1' })
            const theirs = v1({ chaId: 'a', memo: 'a2' })
            const decision = conflicting(classify(v1({ chaId: 'a', memo: 'a0' }), mine, theirs, slots(['a'], ['a'], [])))
            expect(decision.preferMine).toEqual(v1())
            expect(decision.preferTheirs).toEqual(v1())
        })

        test('a filtered-away entry that only conflicts is not a conflict of the result', () => {
            // Both sides changed b differently, but only a is carried by the slot sets, so b is not decided at all.
            const mine = v1({ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b1' })
            const theirs = v1({ chaId: 'a', memo: 'a0' }, { chaId: 'b', memo: 'b2' })
            const only = slots(['a'], ['a'], ['a'])
            expect(taken(classify(base, mine, theirs, only))).toEqual(v1({ chaId: 'a', memo: 'a0' }))
        })

        test('the unreadable side of a whole-value conflict is named; a per-entry conflict is none', () => {
            const readable = v1({ chaId: 'a', memo: 'a1' })
            const other = v1({ chaId: 'a', memo: 'a2' })
            expect(conflicting(classify(base, readable, { v: 99 })).unreadable).toBe('theirs')
            expect(conflicting(classify(base, { v: 99 }, readable)).unreadable).toBe('mine')
            expect(conflicting(classify(base, { v: 99, a: 1 }, { v: 98 })).unreadable).toBe('both')
            expect(conflicting(classify(base, readable, other)).unreadable).toBe('none')
        })

        test('E6 an unreadable base alone decides the whole value and the tag stays none', () => {
            // The two readable values hold different entries, so a per-entry merge would take both: only the whole-value rule conflicts.
            const readableMine = v1({ chaId: 'a', memo: 'a1' })
            const readableTheirs = v1({ chaId: 'b', memo: 'b1' })
            const decision = conflicting(classify({ v: 99 }, readableMine, readableTheirs))
            expect(decision.unreadable).toBe('none')
            expect(decision.preferMine).toEqual(readableMine)
            expect(decision.preferTheirs).toEqual(readableTheirs)
            expect(charMetaChoices(decision.unreadable)).toEqual(['mine', 'theirs', 'both'])
        })

        test('charMetaChoices keeps the unreadable value: each tag offers only the answers that keep it', () => {
            expect(charMetaChoices('none')).toEqual(['mine', 'theirs', 'both'])
            expect(charMetaChoices('theirs')).toEqual(['theirs', 'both'])
            expect(charMetaChoices('mine')).toEqual(['mine', 'both'])
            expect(charMetaChoices('both')).toEqual(['both'])
        })

        test('an absent mine with an empty result keeps, so no field is created', () => {
            expect(classify(undefined, undefined, undefined)).toEqual({ kind: 'keep' })
            expect(classify(v1({ chaId: 'a', memo: 'a0' }), undefined, v1({ chaId: 'a', memo: 'a0' }), slots([], [], []))).toEqual({ kind: 'keep' })
        })
    })
})


describe('the pluginManager import source (the plugin-manager display-name import)', () => {
    const meta = (marker: JsonObject): JsonObject => ({ v: 1, entries: [], imports: { pluginManager: marker } })

    test('T13 reproducer (delta): a known source merges per key, so a done on one side and a dismissed on the other both stay (M16)', () => {
        const decision = classify(meta({}), meta({ done: 1 }), meta({ dismissed: 2 }))
        expect(taken(decision)).toEqual(meta({ done: 1, dismissed: 2 }))
    })

    test('T13 guard: an unknown source still resolves as one value, so the same shape under another name conflicts', () => {
        const other = (marker: JsonObject): JsonObject => ({ v: 1, entries: [], imports: { someFutureSource: marker } })
        conflicting(classify(other({}), other({ done: 1 }), other({ dismissed: 2 })))
    })
})
