import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'

const requestSaveNow = vi.hoisted(() => vi.fn())

vi.mock(import('../../../../globalApi.svelte'), () => ({ requestSaveNow }) as unknown as typeof import('../../../../globalApi.svelte'))
vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1) } as unknown as typeof import('../../../../stores.svelte')
})

import { DBState } from '../../../../stores.svelte'
import { setLibraryLimit } from '../libraryLimits'

// T31 and the G7 leg: the one setter writes a NEW object on the live database, spreads the live value, and never replaces a
// container it cannot read.

type Slot = Record<string, unknown>
const fields = (): Slot => DBState.db as unknown as Slot
const snapshotOf = (value: unknown): unknown => $state.snapshot(value)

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

describe('setLibraryLimit', () => {
    test('T31: from absent it assigns a new object on DBState.db and marks the save', () => {
        expect(fields().utilityLibraryLimits).toBeUndefined()
        expect(setLibraryLimit('fileBytes', 4 * 1024 * 1024)).toEqual({ ok: true })
        expect(snapshotOf(fields().utilityLibraryLimits)).toEqual({ fileBytes: 4 * 1024 * 1024 })
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test('the live value is spread into a new object, so unknown keys and other keys survive', () => {
        installDb({ utilityLibraryLimits: { entries: 9, future: { a: [1] } } })
        const before = fields().utilityLibraryLimits
        expect(setLibraryLimit('totalBytes', 0)).toEqual({ ok: true })
        const after = fields().utilityLibraryLimits
        expect(after).not.toBe(before)
        expect(snapshotOf(after)).toEqual({ entries: 9, future: { a: [1] }, totalBytes: 0 })
    })

    test('out of range is refused and writes nothing', () => {
        for (const [key, value] of [['fileBytes', 1], ['fileBytes', 200 * 1024 * 1024], ['entries', 1001], ['entryFiles', -1], ['entries', 1.5]] as const) {
            expect(setLibraryLimit(key, value)).toEqual({ ok: false, reason: 'limit-out-of-range' })
        }
        expect(fields().utilityLibraryLimits).toBeUndefined()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('G7: a stored value that is not a plain object is never replaced', () => {
        for (const bad of [[1, 2], 'x', 5, null]) {
            installDb({ utilityLibraryLimits: bad })
            expect(setLibraryLimit('entries', 5)).toEqual({ ok: false, reason: 'limitsUnreadable' })
            expect(snapshotOf(fields().utilityLibraryLimits)).toEqual(bad)
        }
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('it refuses while a restore runs and on a read-only page', () => {
        beginRestoreRun()
        expect(setLibraryLimit('entries', 5)).toEqual({ ok: false, reason: 'restoring' })
        resetRestoreInProgressForTests()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        expect(setLibraryLimit('entries', 5)).toEqual({ ok: false, reason: 'read-only' })
        expect(fields().utilityLibraryLimits).toBeUndefined()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})
