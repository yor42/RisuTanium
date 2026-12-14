/**
 * An apply of a preset and a preset write mark the page dirty through the generic top-level loop over the keys of
 * `DBState.db` (`registerDbChangeEffects`), and only when the writer edits the reactive value, never a snapshot copy.
 * Labels: feature (the writers are new); the snapshot leg states the premise the writers rely on.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { applyModulePreset, savePreset } from '../modulePresets'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(): Database {
    return {
        botPresetsId: 0, botPresets: [], modules: [{ id: 'a' }, { id: 'b' }], loadouts: [], plugins: [], pluginCustomStorage: {},
        characters: [], theme: '', enabledModules: ['a'],
    } as unknown as Database
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

function startEffects(db: Database): { markChanged: ReturnType<typeof vi.fn> } {
    DBState.db = db
    const markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker: makeTracker(), markChanged })
    })
    flushSync()
    markChanged.mockClear()
    return { markChanged }
}

describe('module presets mark the page dirty', () => {
    test('the first preset write on a profile that lacks the field marks a top-level change', () => {
        const { markChanged } = startEffects(profile())

        expect(savePreset(DBState.db, 'Lean', false)).toBe('written')
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
    })

    test('an apply marks a top-level change through the reactive host', () => {
        const { markChanged } = startEffects(profile())
        savePreset(DBState.db, 'Lean', false)
        DBState.db.enabledModules = ['a', 'b']
        flushSync()
        markChanged.mockClear()

        expect(applyModulePreset(DBState.db, 'Lean').kind).toBe('applied')
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
        expect(DBState.db.enabledModules).toEqual(['a'])
    })

    test('a set-equal apply marks nothing', () => {
        const { markChanged } = startEffects(profile())
        savePreset(DBState.db, 'Lean', false)
        flushSync()
        markChanged.mockClear()

        expect(applyModulePreset(DBState.db, 'Lean')).toEqual({ kind: 'unchanged', missing: 0 })
        flushSync()

        expect(markChanged).not.toHaveBeenCalled()
    })

    test('a write into a $state.snapshot copy does not mark (the premise the writers rely on)', () => {
        const { markChanged } = startEffects(profile())

        const copy = $state.snapshot(DBState.db)
        expect(savePreset(copy, 'Lean', false)).toBe('written')
        flushSync()

        expect(markChanged).not.toHaveBeenCalled()
    })
})
