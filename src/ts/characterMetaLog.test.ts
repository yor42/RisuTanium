// @vitest-environment node
/**
 * `logRows` (src/ts/characterMetaLog.ts): the display order and tolerance of the change-log view. Pure over an entry; the
 * stores and the boot window the module imports for its writers are replaced so the module loads in a plain node run.
 */
import { describe, test, expect, vi } from 'vitest'

vi.mock('./stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('./bootWindow', () => ({ markBootWrite: vi.fn() }))

import { logRows } from './characterMetaLog'
import type { CharMetaEntry } from './characterMeta'

const entry = (log: unknown[]): CharMetaEntry => ({ chaId: 'a', log } as unknown as CharMetaEntry)

describe('logRows', () => {
    test('T3-V1: newest first, ties later-appended first', () => {
        const rows = logRows(entry([[10, 'import'], [30, 'trash'], [20, 'avatar'], [30, 'restore'], [10, 'new']]))

        expect(rows.map((row) => [row.time, row.kind])).toEqual([[30, 'restore'], [30, 'trash'], [20, 'avatar'], [10, 'new'], [10, 'import']])
    })

    test('T3-V1: an unknown kind shows as other, a count is kept, and every known kind keeps its name', () => {
        const rows = logRows(entry([[1, 'import'], [2, 'new'], [3, 'dup'], [4, 'update'], [5, 'avatar'], [6, 'trash'], [7, 'restore'], [8, 'chat', 4], [9, 'future']]))

        expect(rows.map((row) => row.kind)).toEqual(['other', 'other', 'restore', 'trash', 'avatar', 'update', 'dup', 'new', 'import'])
        expect(rows[1]).toEqual({ time: 8, kind: 'other', count: 4 })
        expect(Object.hasOwn(rows[0], 'count')).toBe(false)
    })

    test('T3-V1: malformed rows are skipped and an absent or empty log gives no rows', () => {
        const rows = logRows(entry([[1, 'new'], 'x', [2], [2, 5], [NaN, 'new'], [3, 'new', 'n'], [4, 'new', 1, 2], null, [5, 'trash']]))

        expect(rows.map((row) => [row.time, row.kind])).toEqual([[5, 'trash'], [1, 'new']])
        expect(logRows(undefined)).toEqual([])
        expect(logRows({ chaId: 'a' })).toEqual([])
        expect(logRows(entry([]))).toEqual([])
    })
})
