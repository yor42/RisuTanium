import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../drive/restoreInProgress'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../storage/pageStorageMode'

const requestSaveNow = vi.hoisted(() => vi.fn())

vi.mock(import('../../../globalApi.svelte'), () => ({ requestSaveNow }) as unknown as typeof import('../../../globalApi.svelte'))
vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1) } as unknown as typeof import('../../../stores.svelte')
})

import { DBState } from '../../../stores.svelte'
import { TOOL_LOOP_MAX_ROUNDS } from '../../request/toolLoop'
import { readToolRounds, setToolRounds, TOOL_ROUNDS_DEFAULT, TOOL_ROUNDS_MAX, TOOL_ROUNDS_MIN } from '../toolRounds'

// S-T1 and S-T2: the reader never writes and never throws; the one setter stores a whole number inside the range and
// refuses everything else, a restore and a read-only page without touching what is stored.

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

describe('readToolRounds', () => {
    test('the range is 4..250 and the default is the shared 25', () => {
        expect([TOOL_ROUNDS_MIN, TOOL_ROUNDS_MAX, TOOL_ROUNDS_DEFAULT]).toEqual([4, 250, TOOL_LOOP_MAX_ROUNDS])
        expect(TOOL_LOOP_MAX_ROUNDS).toBe(25)
    })

    test('absent, missing db and null db read as 25', () => {
        expect(readToolRounds({})).toBe(25)
        expect(readToolRounds(undefined)).toBe(25)
        expect(readToolRounds(null)).toBe(25)
    })

    test.each([[4, 4], [25, 25], [40, 40], [250, 250]])('%d is kept', (stored, effective) => {
        expect(readToolRounds({ utilityToolRounds: stored })).toBe(effective)
    })

    test.each([[0, 4], [2, 4], [3, 4], [-5, 4], [251, 250], [99999, 250], [1e20, 250], [-1e20, 4], [40.5, 40], [4.9, 4]])('%d reads as %d', (stored, effective) => {
        expect(readToolRounds({ utilityToolRounds: stored })).toBe(effective)
    })

    test.each([['"40"', '40'], ['a string', 'x'], ['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['null', null], ['true', true], ['an object', {}], ['an array', [40]]])('%s reads as 25', (_label, stored) => {
        expect(readToolRounds({ utilityToolRounds: stored })).toBe(25)
    })

    test('a read never writes: the stored value and the db object are unchanged, and no save is requested', () => {
        for (const stored of [400, 0, '40', 40.5, null]) {
            installDb({ utilityToolRounds: stored })
            const before = JSON.stringify(DBState.db)

            readToolRounds(DBState.db)

            expect(JSON.stringify(DBState.db)).toBe(before)
            expect(fields().utilityToolRounds).toBe(stored)
        }
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('setToolRounds', () => {
    test.each([4, 40, 250])('%d is stored and a save is requested', (value) => {
        expect(setToolRounds(value)).toEqual({ ok: true })
        expect(fields().utilityToolRounds).toBe(value)
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test.each([3, 2, 0, -1, 251, 40.5, NaN, Infinity])('%d is refused as out of range and a stored 400 is untouched', (value) => {
        installDb({ utilityToolRounds: 400 })

        expect(setToolRounds(value)).toEqual({ ok: false, reason: 'out-of-range' })

        expect(fields().utilityToolRounds).toBe(400)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('it refuses while a restore runs', () => {
        installDb({ utilityToolRounds: 400 })
        beginRestoreRun()

        expect(setToolRounds(40)).toEqual({ ok: false, reason: 'restoring' })

        expect(fields().utilityToolRounds).toBe(400)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('it refuses on a read-only page', () => {
        installDb({ utilityToolRounds: 400 })
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })

        expect(setToolRounds(40)).toEqual({ ok: false, reason: 'read-only' })

        expect(fields().utilityToolRounds).toBe(400)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a value the setter stored is what the reader returns', () => {
        setToolRounds(40)

        expect(readToolRounds(DBState.db)).toBe(40)
    })
})
