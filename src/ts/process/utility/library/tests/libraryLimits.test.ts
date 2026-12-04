import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
}) as unknown as typeof import('../../../../stores.svelte'))
vi.mock(import('../../../../globalApi.svelte'), () => ({
    requestSaveNow: vi.fn(),
}) as unknown as typeof import('../../../../globalApi.svelte'))

import { isLoosening, LIBRARY_LIMIT_KEYS, LIBRARY_LIMIT_RULES, readLibraryLimits, type LibraryLimitKey } from '../libraryLimits'

// T29: the limits table. The reader is pure and never rewrites what it reads.

const MIB = 1024 * 1024
const DEFAULTS = { fileBytes: MIB, entryFiles: 200, entryBytes: 5 * MIB, entries: 200, totalBytes: 25 * MIB }

describe('readLibraryLimits', () => {
    test('absent is the defaults of the table, readable', () => {
        expect(readLibraryLimits(undefined)).toEqual({ limits: DEFAULTS, limitsUnreadable: false })
        expect(readLibraryLimits({})).toEqual({ limits: DEFAULTS, limitsUnreadable: false })
    })

    test('the table holds the planned numbers', () => {
        expect(LIBRARY_LIMIT_RULES).toEqual({
            fileBytes: { default: MIB, floor: 1024, hard: 100 * MIB },
            entryFiles: { default: 200, floor: 1, hard: 10000 },
            entryBytes: { default: 5 * MIB, floor: 1024, hard: 100 * MIB },
            entries: { default: 200, floor: 1, hard: 1000 },
            totalBytes: { default: 25 * MIB, floor: 1024, hard: null },
        })
    })

    test('a positive value is used, clamped to the floor and the hard ceiling', () => {
        expect(readLibraryLimits({ fileBytes: 4 * MIB, entries: 7 }).limits).toMatchObject({ fileBytes: 4 * MIB, entries: 7 })
        expect(readLibraryLimits({ fileBytes: 1, entryFiles: 1, entryBytes: 5, entries: 1, totalBytes: 5 }).limits)
            .toMatchObject({ fileBytes: 1024, entryFiles: 1, entryBytes: 1024, entries: 1, totalBytes: 1024 })
        expect(readLibraryLimits({ fileBytes: 1000 * MIB, entryFiles: 99999, entryBytes: 1000 * MIB, entries: 99999 }).limits)
            .toMatchObject({ fileBytes: 100 * MIB, entryFiles: 10000, entryBytes: 100 * MIB, entries: 1000 })
        expect(readLibraryLimits({ totalBytes: 1000 * MIB * 1000 }).limits.totalBytes).toBe(1000 * MIB * 1000)
    })

    test('0 is off: the key reads as its hard ceiling, and no ceiling means unbounded', () => {
        expect(readLibraryLimits({ fileBytes: 0, entryFiles: 0, entryBytes: 0, entries: 0, totalBytes: 0 }).limits)
            .toEqual({ fileBytes: 100 * MIB, entryFiles: 10000, entryBytes: 100 * MIB, entries: 1000, totalBytes: Number.POSITIVE_INFINITY })
    })

    test('a negative, fractional or non-number value is the default of that key only', () => {
        for (const bad of [-1, 1.5, '4', null, true, [], {}, Number.NaN, Number.POSITIVE_INFINITY]) {
            for (const key of LIBRARY_LIMIT_KEYS) {
                const read = readLibraryLimits({ [key]: bad })
                expect(read.limitsUnreadable).toBe(false)
                expect(read.limits).toEqual(DEFAULTS)
            }
        }
        expect(readLibraryLimits({ fileBytes: -5, entries: 9 }).limits).toEqual({ ...DEFAULTS, entries: 9 })
    })

    test('a container that is not a plain object is unreadable and enforced as the defaults', () => {
        for (const bad of [null, 5, 'x', [], [1, 2], true]) {
            expect(readLibraryLimits(bad)).toEqual({ limits: DEFAULTS, limitsUnreadable: true })
        }
    })

    test('reading leaves the stored value untouched, unknown keys included', () => {
        const stored = { fileBytes: 0, entries: -3, future: { a: [1] } }
        const before = JSON.stringify(stored)
        readLibraryLimits(stored)
        expect(JSON.stringify(stored)).toBe(before)
    })
})

describe('isLoosening', () => {
    const current = readLibraryLimits(undefined).limits

    test('raised above the enforced value or set to 0 loosens; lowering and keeping do not', () => {
        expect(isLoosening(current, 'fileBytes', 2 * MIB)).toBe(true)
        expect(isLoosening(current, 'fileBytes', 0)).toBe(true)
        expect(isLoosening(current, 'totalBytes', 0)).toBe(true)
        expect(isLoosening(current, 'fileBytes', MIB)).toBe(false)
        expect(isLoosening(current, 'fileBytes', 4096)).toBe(false)
    })

    test('0 over a key whose stored value already is 0 is not a loosening', () => {
        const off = readLibraryLimits({ entries: 0 }).limits
        expect(isLoosening(off, 'entries', 0, 0)).toBe(false)
        expect(isLoosening(off, 'entries', 5, 0)).toBe(false)
    })

    test('0 always loosens when the stored value is not 0, even at the hard ceiling', () => {
        const atCeiling = readLibraryLimits({ fileBytes: 100 * MIB }).limits
        expect(isLoosening(atCeiling, 'fileBytes', 0, 100 * MIB)).toBe(true)
        expect(isLoosening(current, 'fileBytes', 0, undefined)).toBe(true)
    })

    test('every key has a rule', () => {
        for (const key of LIBRARY_LIMIT_KEYS as readonly LibraryLimitKey[]) {
            expect(isLoosening(current, key, LIBRARY_LIMIT_RULES[key].default + 1)).toBe(true)
        }
    })
})
