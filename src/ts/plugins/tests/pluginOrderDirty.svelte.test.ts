/**
 * A plugin reorder marks the plugins block dirty through the `db.plugins` effect of `registerDbChangeEffects`, and a display
 * name write marks the page dirty through the generic top-level loop over the keys of `DBState.db`. Both only when the writer
 * edits the reactive value, never a snapshot copy. Labels: guard (the tracker leg of the reorder passes before the change,
 * because any assignment of the list marks it) plus feature (the alias leg and the snapshot premise).
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { RisuPlugin } from 'src/ts/plugins/plugins.svelte'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'

// The stand-in of `stores.svelte.ts` the change effects read: a reactive state without the write hook.
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { movePlugin } from '../pluginOrder'
import { setPluginAlias } from '../pluginMeta'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function entry(name: string): RisuPlugin {
    return { name, script: '', version: '3.0', arguments: {}, realArg: {}, customLink: [], argMeta: {}, enabled: true }
}

function profile(): Database {
    return { botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [entry('a'), entry('b')], pluginCustomStorage: {}, characters: [], theme: '' } as unknown as Database
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

function startEffects(db: Database): { tracker: toSaveType, markChanged: ReturnType<typeof vi.fn> } {
    DBState.db = db
    const markChanged = vi.fn()
    const tracker = makeTracker()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker, markChanged })
    })
    flushSync()
    markChanged.mockClear()
    tracker.plugins = false
    return { tracker, markChanged }
}

describe('plugin reorder and display names mark the page dirty', () => {
    test('M7c: a reorder sets the plugins flag of the tracker', () => {
        const { tracker } = startEffects(profile())

        expect(movePlugin(DBState.db.plugins[0], 1)).toBe('moved')
        flushSync()

        expect(tracker.plugins).toBe(true)
        expect(DBState.db.plugins.map((plugin) => plugin.name)).toEqual(['b', 'a'])
    })

    test('M5: the first display name on a profile that lacks the field marks a top-level change', () => {
        const { markChanged } = startEffects(profile())

        expect(setPluginAlias(DBState.db, 'a', 'Alpha')).toBe('written')
        flushSync()

        expect(markChanged).toHaveBeenCalledWith(true)
        expect(DBState.db.risutaniumPluginMeta).toEqual({ v: 1, aliases: [{ name: 'a', alias: 'Alpha' }] })
    })

    test('M5: a later edit and a clear each mark a top-level change', () => {
        const { markChanged } = startEffects(profile())
        setPluginAlias(DBState.db, 'a', 'Alpha')
        flushSync()
        markChanged.mockClear()

        expect(setPluginAlias(DBState.db, 'a', 'Alpha 2')).toBe('written')
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
        markChanged.mockClear()

        expect(setPluginAlias(DBState.db, 'a', '')).toBe('written')
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
    })

    test('a write into a $state.snapshot copy does not mark (the premise the writers rely on)', () => {
        const { markChanged, tracker } = startEffects(profile())

        const copy = $state.snapshot(DBState.db)
        expect(setPluginAlias(copy, 'a', 'Alpha')).toBe('written')
        flushSync()

        expect(markChanged).not.toHaveBeenCalled()
        expect(tracker.plugins).toBe(false)
    })
})
