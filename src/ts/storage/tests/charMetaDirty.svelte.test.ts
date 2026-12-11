/**
 * `risutaniumCharMeta` lives in the config root, so a write marks the page dirty only through the generic top-level change
 * effect of `registerDbChangeEffects` (the "6a" loop over the keys of `DBState.db`), and only when the writer edits the
 * reactive value, never a snapshot copy. Two rows: the field created on a profile that lacks it (N2a) and an edit inside an
 * existing readable value (N2b).
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import type { toSaveType } from '../risuSave'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'
import { appendLog, readCharMeta, setMemo } from '../../characterMeta'
import { logChange, logChanges } from '../../characterMetaLog'

// The stand-in of `stores.svelte.ts` the change effects read: a reactive state without the write hook.
vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('../../stores.svelte')
})

import { DBState } from '../../stores.svelte'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(meta?: unknown): Database {
    const db = { botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [{ chaId: 'A' }], theme: '' } as unknown as Record<string, unknown>
    if (meta !== undefined) {
        db.risutaniumCharMeta = meta
    }
    return db as unknown as Database
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

function startEffects(db: Database): ReturnType<typeof vi.fn> {
    DBState.db = db
    const markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker: makeTracker(), markChanged })
    })
    flushSync()
    markChanged.mockClear()
    return markChanged
}

describe('char meta writes mark the page dirty', () => {
    test('N2a: setMemo on a profile whose field is absent creates the field and marks a top-level change', () => {
        const markChanged = startEffects(profile())

        expect(setMemo(DBState.db, 'A', 'note')).toBe('written')
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
        expect(readCharMeta(DBState.db.risutaniumCharMeta).kind).toBe('readable')
    })

    test('N2b: setMemo and appendLog inside an existing readable value mark a top-level change each', () => {
        const markChanged = startEffects(profile({ v: 1, entries: [{ chaId: 'A', memo: 'old' }] }))

        expect(setMemo(DBState.db, 'A', 'new')).toBe('written')
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
        markChanged.mockClear()

        expect(appendLog(DBState.db, 'A', 'new', undefined, 9)).toBe('written')
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
    })

    test('T3-N17: logChange and logChanges write through the reactive database and each mark a top-level change', () => {
        const markChanged = startEffects(profile({ v: 1, entries: [{ chaId: 'A', memo: 'old' }] }))

        logChange('A', 'avatar')
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
        markChanged.mockClear()

        logChanges(['A'], 'trash')
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
        expect((DBState.db as unknown as { risutaniumCharMeta: { entries: { log: unknown[][] }[] } }).risutaniumCharMeta.entries[0].log.map((row) => row[1])).toEqual(['avatar', 'trash'])
    })

    test('T3-N17: logChange creating the field on a profile that lacks it marks a top-level change', () => {
        const markChanged = startEffects(profile())

        logChange('A', 'new')
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
        expect(readCharMeta(DBState.db.risutaniumCharMeta).kind).toBe('readable')
    })

    test('a write into a $state.snapshot copy does not mark (the premise the writers rely on)', () => {
        const markChanged = startEffects(profile({ v: 1, entries: [{ chaId: 'A', memo: 'old' }] }))

        const copy = $state.snapshot(DBState.db)
        expect(setMemo(copy, 'A', 'new')).toBe('written')
        flushSync()

        expect(markChanged).not.toHaveBeenCalled()
    })
})
