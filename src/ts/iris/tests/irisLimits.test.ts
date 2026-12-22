// @vitest-environment node
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../storage/database.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../drive/restoreInProgress'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../storage/pageStorageMode'

const requestSaveNow = vi.hoisted(() => vi.fn())

vi.mock(import('../../globalApi.svelte'), () => ({ requestSaveNow }) as unknown as typeof import('../../globalApi.svelte'))
vi.mock(import('../../stores.svelte'), () => {
    const state = { db: {} as unknown as Database }
    return { DBState: state, selectedCharID: writable(-1) } as unknown as typeof import('../../stores.svelte')
})

import { DBState } from '../../stores.svelte'
import { TOOL_LOOP_MAX_ROUNDS } from '../../process/request/toolLoop'
import {
    IRIS_CARD_LIMIT_DEFAULT,
    IRIS_CARD_LIMIT_MAX,
    IRIS_CARD_LIMIT_MIN,
    IRIS_PENDING_LIMIT_DEFAULT,
    IRIS_PENDING_LIMIT_MAX,
    IRIS_PENDING_LIMIT_MIN,
    IRIS_TOOL_ROUNDS_DEFAULT,
    IRIS_TOOL_ROUNDS_MAX,
    IRIS_TOOL_ROUNDS_MIN,
    irisHigherLimitsOn,
    readIrisCardLimit,
    readIrisPendingCreateLimit,
    readIrisPendingDeleteLimit,
    readIrisToolRounds,
} from '../irisLimits'
import { setIrisCardLimit, setIrisPendingCreateLimit, setIrisPendingDeleteLimit, setIrisToolRounds } from '../irisLimitsSet'

// The readers never write and never throw and reach above the defaults only with the switch exactly true; the two setters
// store a whole number inside the range and refuse everything else without touching what is stored.

type Slot = Record<string, unknown>
const fields = (): Slot => DBState.db as unknown as Slot

function installDb(extra: Slot = {}): void {
    DBState.db = { formatversion: 5, characters: [], ...extra } as unknown as Database
}

beforeEach(() => {
    requestSaveNow.mockReset()
    resetRestoreInProgressForTests()
    resetPageStorageModeForTests()
    installDb()
})

afterEach(() => {
    resetRestoreInProgressForTests()
    resetPageStorageModeForTests()
})

describe('the constants', () => {
    test('rounds are 4..250 with the shared 25, cards are 1..10 with 3', () => {
        expect([IRIS_TOOL_ROUNDS_MIN, IRIS_TOOL_ROUNDS_MAX, IRIS_TOOL_ROUNDS_DEFAULT]).toEqual([4, 250, TOOL_LOOP_MAX_ROUNDS])
        expect(TOOL_LOOP_MAX_ROUNDS).toBe(25)
        expect([IRIS_CARD_LIMIT_MIN, IRIS_CARD_LIMIT_MAX, IRIS_CARD_LIMIT_DEFAULT]).toEqual([1, 10, 3])
    })
})

describe('irisHigherLimitsOn', () => {
    test('only the boolean true is on', () => {
        expect(irisHigherLimitsOn({ irisHigherLimits: true })).toBe(true)
        for (const value of [false, 'true', 1, null, undefined, {}, [true]]) {
            expect(irisHigherLimitsOn({ irisHigherLimits: value }), String(value)).toBe(false)
        }
        expect(irisHigherLimitsOn({})).toBe(false)
        expect(irisHigherLimitsOn(undefined)).toBe(false)
        expect(irisHigherLimitsOn(null)).toBe(false)
    })
})

describe('readIrisToolRounds', () => {
    test('absent, missing db and null db read as 25', () => {
        expect(readIrisToolRounds({})).toBe(25)
        expect(readIrisToolRounds(undefined)).toBe(25)
        expect(readIrisToolRounds(null)).toBe(25)
    })

    test.each([[4, 4], [10, 10], [25, 25], [40, 40], [100, 100], [250, 250]])('with the switch on %d is kept as %d', (stored, effective) => {
        expect(readIrisToolRounds({ irisToolRounds: stored, irisHigherLimits: true })).toBe(effective)
    })

    test.each([[0, 4], [2, 4], [3, 4], [-5, 4], [251, 250], [400, 250], [1e20, 250], [-1e20, 4], [40.5, 40], [4.9, 4]])('with the switch on %d reads as %d', (stored, effective) => {
        expect(readIrisToolRounds({ irisToolRounds: stored, irisHigherLimits: true })).toBe(effective)
    })

    test.each([[4, 4], [10, 10], [25, 25], [40, 25], [100, 25], [400, 25], [2, 4], [40.5, 25], [25.9, 25]])('with the switch off %d reads as %d', (stored, effective) => {
        expect(readIrisToolRounds({ irisToolRounds: stored })).toBe(effective)
        expect(readIrisToolRounds({ irisToolRounds: stored, irisHigherLimits: false })).toBe(effective)
    })

    test.each([['"true"', 'true'], ['1', 1], ['null', null], ['an object', {}], ['an array', [true]]])('a switch of %s counts as off', (_label, toggle) => {
        expect(readIrisToolRounds({ irisToolRounds: 100, irisHigherLimits: toggle })).toBe(25)
        expect(readIrisCardLimit({ irisCardLimit: 7, irisHigherLimits: toggle })).toBe(3)
    })

    test.each([['"40"', '40'], ['a string', 'x'], ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['null', null], ['true', true], ['an object', {}], ['an array', [40]]])('a stored %s reads as 25', (_label, stored) => {
        expect(readIrisToolRounds({ irisToolRounds: stored, irisHigherLimits: true })).toBe(25)
        expect(readIrisToolRounds({ irisToolRounds: stored })).toBe(25)
    })

    test('a read never writes: a frozen db, the stored values and the save request are unchanged', () => {
        for (const stored of [400, 0, '40', 40.5, null]) {
            const frozen = Object.freeze({ irisToolRounds: stored, irisCardLimit: stored, irisHigherLimits: false })
            expect(() => readIrisToolRounds(frozen)).not.toThrow()
            expect(() => readIrisCardLimit(frozen)).not.toThrow()
            expect(frozen.irisToolRounds).toBe(stored)

            installDb({ irisToolRounds: stored, irisCardLimit: stored, irisHigherLimits: 'x' })
            const before = JSON.stringify(DBState.db)
            readIrisToolRounds(DBState.db)
            readIrisCardLimit(DBState.db)
            expect(JSON.stringify(DBState.db)).toBe(before)
        }
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('readIrisCardLimit', () => {
    test('absent, missing db and null db read as 3', () => {
        expect(readIrisCardLimit({})).toBe(3)
        expect(readIrisCardLimit(undefined)).toBe(3)
        expect(readIrisCardLimit(null)).toBe(3)
    })

    test.each([[1, 1], [3, 3], [5, 5], [10, 10], [0, 1], [-4, 1], [11, 10], [400, 10], [5.9, 5]])('with the switch on %d reads as %d', (stored, effective) => {
        expect(readIrisCardLimit({ irisCardLimit: stored, irisHigherLimits: true })).toBe(effective)
    })

    test.each([[1, 1], [2, 2], [3, 3], [4, 3], [5, 3], [10, 3], [400, 3], [0, 1], [3.9, 3]])('with the switch off %d reads as %d', (stored, effective) => {
        expect(readIrisCardLimit({ irisCardLimit: stored })).toBe(effective)
    })

    test.each([['a string', '5'], ['NaN', NaN], ['Infinity', Infinity], ['null', null], ['true', true], ['an object', {}]])('a stored %s reads as 3', (_label, stored) => {
        expect(readIrisCardLimit({ irisCardLimit: stored, irisHigherLimits: true })).toBe(3)
    })
})

describe('setIrisToolRounds', () => {
    test.each([4, 25])('%d is stored with the switch off and a save is requested', (value) => {
        expect(setIrisToolRounds(value)).toEqual({ ok: true })
        expect(fields().irisToolRounds).toBe(value)
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test('26 is refused with the switch off as needing the switch, and nothing is stored', () => {
        expect(setIrisToolRounds(26)).toEqual({ ok: false, reason: 'needs-opt-in' })
        expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'needs-opt-in' })
        expect(setIrisToolRounds(250)).toEqual({ ok: false, reason: 'needs-opt-in' })
        expect(Object.hasOwn(fields(), 'irisToolRounds')).toBe(false)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a switch that is not the boolean true does not allow 40', () => {
        for (const toggle of ['true', 1, null, {}]) {
            installDb({ irisHigherLimits: toggle })
            expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'needs-opt-in' })
        }
    })

    test.each([4, 25, 26, 40, 250])('%d is stored with the switch on', (value) => {
        installDb({ irisHigherLimits: true })
        expect(setIrisToolRounds(value)).toEqual({ ok: true })
        expect(fields().irisToolRounds).toBe(value)
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test.each([3, 2, 0, -1, 251, 40.5, NaN, Infinity])('%d is refused as out of range, with the switch on or off, and a stored 100 is untouched', (value) => {
        for (const higher of [true, false]) {
            installDb({ irisToolRounds: 100, irisHigherLimits: higher })
            expect(setIrisToolRounds(value)).toEqual({ ok: false, reason: 'out-of-range' })
            expect(fields().irisToolRounds).toBe(100)
        }
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('it refuses while a restore runs', () => {
        installDb({ irisToolRounds: 100, irisHigherLimits: true })
        beginRestoreRun()

        expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'restoring' })

        expect(fields().irisToolRounds).toBe(100)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('it refuses on a read-only page', () => {
        installDb({ irisToolRounds: 100, irisHigherLimits: true })
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })

        expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'read-only' })

        expect(fields().irisToolRounds).toBe(100)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('the refusal order is range, then the switch, then restore, then read-only', () => {
        beginRestoreRun()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })

        expect(setIrisToolRounds(251)).toEqual({ ok: false, reason: 'out-of-range' })
        expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'needs-opt-in' })
        installDb({ irisHigherLimits: true })
        expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'restoring' })
        resetRestoreInProgressForTests()
        expect(setIrisToolRounds(40)).toEqual({ ok: false, reason: 'read-only' })
    })

    test('a value the setter stored is what the reader returns', () => {
        installDb({ irisHigherLimits: true })
        setIrisToolRounds(40)

        expect(readIrisToolRounds(DBState.db)).toBe(40)
    })
})

describe('setIrisCardLimit', () => {
    test.each([1, 3])('%d is stored with the switch off and a save is requested', (value) => {
        expect(setIrisCardLimit(value)).toEqual({ ok: true })
        expect(fields().irisCardLimit).toBe(value)
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test.each([4, 5, 10])('%d is refused with the switch off as needing the switch', (value) => {
        expect(setIrisCardLimit(value)).toEqual({ ok: false, reason: 'needs-opt-in' })
        expect(Object.hasOwn(fields(), 'irisCardLimit')).toBe(false)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test.each([1, 3, 4, 10])('%d is stored with the switch on', (value) => {
        installDb({ irisHigherLimits: true })
        expect(setIrisCardLimit(value)).toEqual({ ok: true })
        expect(fields().irisCardLimit).toBe(value)
    })

    test.each([0, -1, 11, 2.5, NaN, Infinity])('%d is refused as out of range and a stored 7 is untouched', (value) => {
        installDb({ irisCardLimit: 7, irisHigherLimits: true })
        expect(setIrisCardLimit(value)).toEqual({ ok: false, reason: 'out-of-range' })
        expect(fields().irisCardLimit).toBe(7)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('it refuses while a restore runs and on a read-only page', () => {
        installDb({ irisCardLimit: 7, irisHigherLimits: true })
        beginRestoreRun()
        expect(setIrisCardLimit(5)).toEqual({ ok: false, reason: 'restoring' })
        resetRestoreInProgressForTests()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        expect(setIrisCardLimit(5)).toEqual({ ok: false, reason: 'read-only' })
        expect(fields().irisCardLimit).toBe(7)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('E5-T6 the pending delete and create limits', () => {
    test('the constants are 1..10 with 1', () => {
        expect([IRIS_PENDING_LIMIT_MIN, IRIS_PENDING_LIMIT_MAX, IRIS_PENDING_LIMIT_DEFAULT]).toEqual([1, 10, 1])
    })

    test('a stored 5 reads 1 with the toggle off and 5 with it on; 11 clamps to 10; junk and absent read 1; nothing is written', () => {
        installDb({ irisPendingDeleteLimit: 5, irisPendingCreateLimit: 5 })
        expect(readIrisPendingDeleteLimit(DBState.db)).toBe(1)
        expect(readIrisPendingCreateLimit(DBState.db)).toBe(1)
        installDb({ irisPendingDeleteLimit: 5, irisPendingCreateLimit: 5, irisHigherLimits: true })
        expect(readIrisPendingDeleteLimit(DBState.db)).toBe(5)
        expect(readIrisPendingCreateLimit(DBState.db)).toBe(5)
        installDb({ irisPendingDeleteLimit: 11, irisPendingCreateLimit: 0, irisHigherLimits: true })
        expect(readIrisPendingDeleteLimit(DBState.db)).toBe(10)
        expect(readIrisPendingCreateLimit(DBState.db)).toBe(1)
        installDb({ irisPendingDeleteLimit: 'x', irisHigherLimits: true })
        expect(readIrisPendingDeleteLimit(DBState.db)).toBe(1)
        expect(readIrisPendingCreateLimit(DBState.db)).toBe(1)
        expect(fields().irisPendingDeleteLimit).toBe('x')
    })

    test('turning the toggle off clamps the read and keeps the stored number', () => {
        installDb({ irisPendingDeleteLimit: 7, irisHigherLimits: true })
        expect(readIrisPendingDeleteLimit(DBState.db)).toBe(7)
        fields().irisHigherLimits = false
        expect(readIrisPendingDeleteLimit(DBState.db)).toBe(1)
        expect(fields().irisPendingDeleteLimit).toBe(7)
    })

    test('the setters refuse 11 and 0, and 2 without the toggle; with it they store and request a save', () => {
        for (const [set, key] of [[setIrisPendingDeleteLimit, 'irisPendingDeleteLimit'], [setIrisPendingCreateLimit, 'irisPendingCreateLimit']] as const) {
            installDb()
            expect(set(11)).toEqual({ ok: false, reason: 'out-of-range' })
            expect(set(0)).toEqual({ ok: false, reason: 'out-of-range' })
            expect(set(2)).toEqual({ ok: false, reason: 'needs-opt-in' })
            expect(fields()[key]).toBeUndefined()
            requestSaveNow.mockReset()
            installDb({ irisHigherLimits: true })
            expect(set(2)).toEqual({ ok: true })
            expect(fields()[key]).toBe(2)
            expect(requestSaveNow).toHaveBeenCalledTimes(1)
        }
    })
})