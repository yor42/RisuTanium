/**
 * The writers of `src/ts/characterMetaLog.ts` (`logChange`, `logChanges`, `logOwnerAvatar`) over a real `$state` database and
 * the real T2 writer. The boot window mark is a spy; the stores are replaced by a `$state` holder of the database.
 * All rows are new-rule tests with no pre-fix base, except the G1 guard that passes after only; each is accepted by the named
 * mutant it fails.
 */
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import type { Database } from './storage/database.svelte'

const mark = vi.hoisted(() => ({ markBootWrite: vi.fn() }))

vi.mock(import('./stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('./stores.svelte')
})
vi.mock(import('./bootWindow'), () => mark as unknown as typeof import('./bootWindow'))
vi.mock(import('./alert'), () => ({ alertNormal: vi.fn(), alertError: vi.fn() }) as unknown as typeof import('./alert'))

import { DBState } from './stores.svelte'
import { alertNormal } from './alert'
import { LOG_MAX } from './characterMeta'
import { logChange, logChanges, logOwnerAvatar } from './characterMetaLog'

type Row = [number, string]
interface MetaShape { v: number, entries: { chaId: string, memo?: string, thumb?: string, log?: unknown[] }[], imports?: unknown }

function installDb(chaIds: string[], meta?: unknown): void {
    DBState.db = {
        characters: chaIds.map((chaId) => ({ chaId, name: chaId, type: 'character' })),
        ...(meta === undefined ? {} : { risutaniumCharMeta: meta }),
    } as unknown as Database
}

const meta = () => (DBState.db as unknown as { risutaniumCharMeta?: MetaShape }).risutaniumCharMeta
const rowsOf = (chaId: string): Row[] => (meta()?.entries.find((entry) => entry.chaId === chaId)?.log ?? []) as Row[]

beforeEach(() => {
    mark.markBootWrite.mockClear()
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('logChange', () => {
    test('T3-N2: 25 events on one id keep the newest 20, the oldest kept being event 6', () => {
        installDb(['a'], { v: 1, entries: [] })
        vi.useFakeTimers()
        for (let n = 1; n <= 25; n++) {
            vi.setSystemTime(n * 1000)
            logChange('a', 'avatar')
        }

        const rows = rowsOf('a')
        expect(LOG_MAX).toBe(20)
        expect(rows).toHaveLength(20)
        expect(rows[0]).toEqual([6000, 'avatar'])
        expect(rows[19]).toEqual([25000, 'avatar'])
    })

    test('T3-N3: every row written is exactly [number, kind], whatever the kind', () => {
        installDb(['a'], { v: 1, entries: [] })

        for (const kind of ['import', 'new', 'dup', 'update', 'avatar', 'trash', 'restore'] as const) {
            logChange('a', kind)
        }
        logChanges(['a'], 'trash')

        const rows = rowsOf('a')
        expect(rows.map((row) => row[1])).toEqual(['import', 'new', 'dup', 'update', 'avatar', 'trash', 'restore', 'trash'])
        for (const row of rows) {
            expect(row).toHaveLength(2)
            expect(typeof row[0]).toBe('number')
        }
        expect(Object.keys(meta()?.entries[0] ?? {}).sort()).toEqual(['chaId', 'log'])
    })

    test('T3-N14: an unreadable value is left as it is, without a notice or a throw, for logChange and logChanges', () => {
        const unreadable = { v: 99, entries: [{ chaId: 'a', memo: 'm' }], extra: true }
        installDb(['a'], structuredClone(unreadable))

        expect(() => logChange('a', 'trash')).not.toThrow()
        expect(() => logChanges(['a'], 'trash')).not.toThrow()

        expect(meta()).toEqual(unreadable)
        expect(alertNormal).not.toHaveBeenCalled()
        expect(mark.markBootWrite).not.toHaveBeenCalled()
    })

    test('T3-N14: an id with no slot writes nothing and leaves an absent value absent', () => {
        installDb(['a'])

        logChange('missing', 'trash')
        logChanges(['missing', 'other'], 'trash')

        expect(Object.hasOwn(DBState.db, 'risutaniumCharMeta')).toBe(false)
        expect(mark.markBootWrite).not.toHaveBeenCalled()
    })

    test('T3-N15: no throw when the database is missing or its character list is not an array', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        ;(DBState as unknown as { db: unknown }).db = undefined
        expect(() => logChange('a', 'new')).not.toThrow()
        expect(() => logChanges(['a'], 'new')).not.toThrow()

        DBState.db = { characters: 'nope', risutaniumCharMeta: { v: 1, entries: [] } } as unknown as Database
        expect(() => logChange('a', 'new')).not.toThrow()

        expect(error).toHaveBeenCalled()
        expect(mark.markBootWrite).not.toHaveBeenCalled()
    })

    test('T3-N16: a write, however many ids, and a skipped one never call markBootWrite (the import, duplicate and update sites mark themselves)', () => {
        installDb(['a', 'b'], { v: 1, entries: [] })

        logChanges(['a', 'b'], 'trash')
        logChange('a', 'avatar')
        expect(rowsOf('a')).toHaveLength(2)
        expect(rowsOf('b')).toHaveLength(1)

        logChange('missing', 'trash')
        logChanges([], 'trash')
        expect(mark.markBootWrite).not.toHaveBeenCalled()
    })

    test('T3-N18: memo, thumbnail, an unknown import source and an unknown-kind row stay byte-equal after an append', () => {
        const before = {
            v: 1,
            entries: [
                { chaId: 'a', memo: 'a memo', thumb: 'assets/thumb0123456789.jpg', log: [[1, 'future'], [2, 'chat', 3]] },
                { chaId: 'b', memo: 'other' },
            ],
            imports: { cmv5: { done: 5 }, someFutureSource: { anything: ['kept', 1] } },
        }
        installDb(['a', 'b'], structuredClone(before))

        logChange('a', 'update')

        const after = meta() as unknown as typeof before
        expect(after.imports).toEqual(before.imports)
        expect(after.entries[1]).toEqual(before.entries[1])
        expect(after.entries[0]).toMatchObject({ memo: 'a memo', thumb: 'assets/thumb0123456789.jpg' })
        expect(after.entries[0].log.slice(0, 2)).toEqual([[1, 'future'], [2, 'chat', 3]])
        expect(after.entries[0].log).toHaveLength(3)
    })
})

describe('logOwnerAvatar', () => {
    test('T3-N8b: a character owner gets an avatar row; chat, module, group and malformed owners get none', () => {
        installDb(['A', 'm', 'g'], { v: 1, entries: [] })

        logOwnerAvatar('character:A')
        for (const owner of ['chat:A/c1', 'module:m', 'group:A', 'group:g', '', 'character:', 'nonsense']) {
            logOwnerAvatar(owner)
        }

        expect(rowsOf('A')).toEqual([[expect.any(Number), 'avatar']])
        expect(meta()?.entries.map((entry) => entry.chaId)).toEqual(['A'])
    })
})

describe('no timers', () => {
    test('T3-G1: importing the modules and logging leave no timer behind and add no row later (guard: passes after only)', async () => {
        installDb(['a'], { v: 1, entries: [] })
        vi.useFakeTimers()
        // A fresh import under fake timers, so a timer started at module top level is counted.
        vi.resetModules()
        await import('./characterMeta')
        await import('./characterMetaLog')
        expect(vi.getTimerCount(), 'no timer starts at import').toBe(0)

        logChange('a', 'new')
        logChange('a', 'avatar')
        logChanges(['a'], 'trash')
        const rows = rowsOf('a').length

        expect(vi.getTimerCount()).toBe(0)
        vi.advanceTimersByTime(24 * 60 * 60 * 1000)
        expect(rowsOf('a')).toHaveLength(rows)
    })
})
