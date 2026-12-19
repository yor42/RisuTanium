/**
 * T-3a: the two profile-wide writers `setRecallCount` and `changeLegacyChoice`, row by row in the order of their tables.
 * Containers are raw-seeded the way a later build leaves them. The mutants M31 (an unreadable count overwritten), M32 (an inert
 * container written), M33 (the range accepts 0 or 33), M34 (`null` leaves the key), M35 (a fresh container drops unknown keys),
 * M36 (an absent answer written), M37 (an unreadable answer overwritten), M38 (a cap checked on the answer), M39 (the answer's
 * unknown keys dropped), M60 (`null` checked before the unreadable row), the F5 mutant (the effective value read instead of the
 * stored member) and the growth mutants turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { MAX_CONTAINER_BYTES, containerBytes } from '../memoryModel'
import { changeLegacyChoice, setRecallCount } from '../memoryStore'

function seed(container: unknown): void {
    DBState.db.utilityMemory = container as never
}

function stored(): unknown {
    return DBState.db.utilityMemory
}

function snapshot(): string {
    return JSON.stringify(DBState.db.utilityMemory)
}

/** A readable v1 container padded with an unknown top-level string key `pad` so its canonical size is exactly `bytes`. */
function paddedTo(bytes: number, extra: Record<string, unknown>): Record<string, unknown> {
    const base: Record<string, unknown> = { v: 1, pad: '', ...extra }
    base.pad = 'x'.repeat(bytes - containerBytes(base))
    expect(containerBytes(base)).toBe(bytes)
    return base
}

beforeEach(() => {
    DBState.db = {} as unknown as Database
})
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('setRecallCount', () => {
    test('an inert container is refused and left untouched, null included', () => {
        for (const inert of [{ v: 2, recallCount: 5 }, 'text', [1], { v: 1, notes: 'x' }]) {
            seed(inert)
            const before = snapshot()
            expect(setRecallCount(8)).toEqual({ ok: false, reason: 'container' })
            expect(setRecallCount(null)).toEqual({ ok: false, reason: 'container' })
            expect(snapshot()).toBe(before)
        }
    })

    test('a stored value that is not an integer in 1..32 is refused unreadable and kept, for a number and for null', () => {
        for (const bad of [40, 0, 33, 2.5, 'many', null, true, { n: 1 }]) {
            seed({ v: 1, recallCount: bad, keep: 1 })
            const before = snapshot()
            expect(setRecallCount(8)).toEqual({ ok: false, reason: 'unreadable' })
            expect(setRecallCount(null)).toEqual({ ok: false, reason: 'unreadable' })
            expect(setRecallCount(40)).toEqual({ ok: false, reason: 'unreadable' })
            expect(snapshot()).toBe(before)
        }
    })

    test('a stored 40 with null keeps the key (the unreadable row comes before the null rows)', () => {
        seed({ v: 1, recallCount: 40 })
        expect(setRecallCount(null)).toEqual({ ok: false, reason: 'unreadable' })
        expect((stored() as { recallCount: number }).recallCount).toBe(40)
    })

    test('a stored null or "many" is not the default 8: setting 8 is refused, not treated as equal', () => {
        for (const bad of [null, 'many']) {
            seed({ v: 1, recallCount: bad })
            expect(setRecallCount(8)).toEqual({ ok: false, reason: 'unreadable' })
            expect((stored() as { recallCount: unknown }).recallCount).toBe(bad)
        }
    })

    test('a non-null value outside 1..32 or not an integer is refused with limit and changes nothing', () => {
        seed({ v: 1, recallCount: 20 })
        const before = snapshot()
        for (const bad of [0, 33, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(setRecallCount(bad)).toEqual({ ok: false, reason: 'limit' })
        }
        expect(snapshot()).toBe(before)
        seed(undefined)
        expect(setRecallCount(0)).toEqual({ ok: false, reason: 'limit' })
        expect(stored()).toBeUndefined()
    })

    test('the bounds 1 and 32 are accepted', () => {
        expect(setRecallCount(1)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, recallCount: 1 })
        expect(setRecallCount(32)).toEqual({ ok: true })
        expect((stored() as { recallCount: number }).recallCount).toBe(32)
    })

    test('an equal value assigns nothing: the container reference stays', () => {
        const container = { v: 1, recallCount: 20 }
        seed(container)
        expect(setRecallCount(20)).toEqual({ ok: true })
        expect(stored()).toBe(container)
    })

    test('8 over an absent key adds the key (equal compares the stored member, not the effective value)', () => {
        seed({ v: 1, other: 1 })
        expect(setRecallCount(8)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, other: 1, recallCount: 8 })
    })

    test('null over a present readable key deletes it and keeps every other key', () => {
        seed({ v: 1, recallCount: 12, notes: [{ v: 9 }], future: { a: 1 } })
        expect(setRecallCount(null)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, notes: [{ v: 9 }], future: { a: 1 } })
        expect('recallCount' in (stored() as object)).toBe(false)
    })

    test('null over an absent container or an absent key assigns nothing', () => {
        seed(undefined)
        expect(setRecallCount(null)).toEqual({ ok: true })
        expect(stored()).toBeUndefined()
        const container = { v: 1, notes: [] }
        seed(container)
        expect(setRecallCount(null)).toEqual({ ok: true })
        expect(stored()).toBe(container)
    })

    test('a number over an absent container creates v1 with the value', () => {
        expect(setRecallCount(16)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, recallCount: 16 })
    })

    test('unknown keys and unreadable entries survive a write byte for byte (copy-on-write)', () => {
        const junk = { v: 2, id: 'future' }
        const container = { v: 1, notes: [junk, 'text'], suppressed: [{ v: 9 }], legacyChats: { v: 2, choice: 'include' }, future: { a: [1] } }
        seed(container)
        expect(setRecallCount(5)).toEqual({ ok: true })
        const after = stored() as Record<string, unknown>
        expect(after).not.toBe(container)
        expect(after).toEqual({ ...container, recallCount: 5 })
        expect(after.notes).toBe(container.notes)
    })

    test('adding the key past the byte cap is refused with limit and changes nothing', () => {
        seed(paddedTo(MAX_CONTAINER_BYTES - 5, {}))
        const before = snapshot()
        expect(setRecallCount(16)).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
    })

    test('adding the key so the container lands at exactly the byte cap is accepted', () => {
        const added = containerBytes({ v: 1, pad: '', recallCount: 16 }) - containerBytes({ v: 1, pad: '' })
        seed(paddedTo(MAX_CONTAINER_BYTES - added, {}))
        expect(setRecallCount(16)).toEqual({ ok: true })
        expect(containerBytes(stored() as Record<string, unknown>)).toBe(MAX_CONTAINER_BYTES)
        seed(paddedTo(MAX_CONTAINER_BYTES - added + 1, {}))
        expect(setRecallCount(16)).toEqual({ ok: false, reason: 'limit' })
    })

    test('a replacement that gains a digit at the cap is refused; one that does not grow is written', () => {
        // 9 -> 10 adds one byte; the container sits exactly at the cap.
        seed(paddedTo(MAX_CONTAINER_BYTES, { recallCount: 9 }))
        const before = snapshot()
        expect(setRecallCount(10)).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
        expect(setRecallCount(8)).toEqual({ ok: true })
        expect((stored() as { recallCount: number }).recallCount).toBe(8)
        // 10 -> 11 keeps the width, so a container at the cap still takes it.
        seed(paddedTo(MAX_CONTAINER_BYTES, { recallCount: 10 }))
        expect(setRecallCount(11)).toEqual({ ok: true })
    })

    test('a container already over the cap can still delete the key and set a same-width value', () => {
        seed(paddedTo(MAX_CONTAINER_BYTES + 100, { recallCount: 10 }))
        expect(setRecallCount(11)).toEqual({ ok: true })
        expect(setRecallCount(null)).toEqual({ ok: true })
        expect('recallCount' in (stored() as object)).toBe(false)
    })
})

describe('changeLegacyChoice', () => {
    test('an inert container is refused and left untouched', () => {
        seed({ v: 2, legacyChats: { v: 1, choice: 'include', at: 1 } })
        const before = snapshot()
        expect(changeLegacyChoice('exclude')).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
    })

    test('an unreadable answer is refused and kept', () => {
        for (const bad of [{ v: 2, choice: 'include' }, { v: 1, choice: 'maybe' }, 'include', null]) {
            seed({ v: 1, legacyChats: bad })
            const before = snapshot()
            expect(changeLegacyChoice('exclude')).toEqual({ ok: false, reason: 'unreadable' })
            expect(snapshot()).toBe(before)
        }
    })

    test('an absent container or answer is refused absent: only the first enable stores the first answer', () => {
        expect(changeLegacyChoice('include')).toEqual({ ok: false, reason: 'absent' })
        expect(stored()).toBeUndefined()
        seed({ v: 1, notes: [] })
        const before = snapshot()
        expect(changeLegacyChoice('include')).toEqual({ ok: false, reason: 'absent' })
        expect(snapshot()).toBe(before)
    })

    test('the same answer assigns nothing', () => {
        const container = { v: 1, legacyChats: { v: 1, choice: 'include', at: 5 } }
        seed(container)
        expect(changeLegacyChoice('include', 99)).toEqual({ ok: true })
        expect(stored()).toBe(container)
    })

    test('a different answer replaces the record, stamps `at` and keeps the unknown keys of the record and the container', () => {
        seed({ v: 1, notes: [{ v: 9 }], future: 1, legacyChats: { v: 1, choice: 'include', at: 5, extra: { k: 1 } } })
        expect(changeLegacyChoice('exclude', 77)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, notes: [{ v: 9 }], future: 1, legacyChats: { v: 1, choice: 'exclude', at: 77, extra: { k: 1 } } })
        expect(changeLegacyChoice('include', 88)).toEqual({ ok: true })
        expect((stored() as { legacyChats: unknown }).legacyChats).toEqual({ v: 1, choice: 'include', at: 88, extra: { k: 1 } })
    })

    test('withdrawing consent is never refused for a cap, even when the container is over it', () => {
        seed(paddedTo(MAX_CONTAINER_BYTES + 50, { legacyChats: { v: 1, choice: 'include', at: 1 } }))
        expect(changeLegacyChoice('exclude', 12345678901234)).toEqual({ ok: true })
        expect((stored() as { legacyChats: { choice: string } }).legacyChats.choice).toBe('exclude')
    })
})
