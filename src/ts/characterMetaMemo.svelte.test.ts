/**
 * U-13 (F2): the memo's leave flush writes into the reactive `DBState.db`, and the config unit is already marked when the
 * save is requested. The real `registerDbChangeEffects` (its generic top-level change loop) and the real controller and
 * leave-flush registry run; a memo typed with no blur is committed by `flushPageBeforeLeaving`.
 * (N) = fails when the controller drops its `flushSync` settle or writes into a copy of the database.
 *
 * MOCKED: `stores.svelte` (a reactive state without the write hook), `globalApi.svelte` (the save request is a spy that
 * records what had been marked when it ran), `alert`, and the draft flush. Nothing is saved.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from './storage/database.svelte'
import type { toSaveType } from './storage/risuSave'

const { saveRequests } = vi.hoisted(() => ({ saveRequests: [] as { marked: boolean }[] }))
const state = vi.hoisted(() => ({ markChanged: null as null | { mock: { calls: unknown[][] } } }))

vi.mock('./globalApi.svelte', () => ({
    requestSaveNow: vi.fn(() => {
        saveRequests.push({ marked: (state.markChanged?.mock.calls ?? []).some((call) => call[0] === true) })
    }),
    hasUnsavedSaveMarks: vi.fn(() => false),
    requestNetSweep: vi.fn(),
}))
vi.mock('./alert', () => ({ alertNormal: vi.fn(), alertError: vi.fn() }))
vi.mock('./draftContentOrphanGate', () => ({ flushPersistedDrafts: vi.fn(() => false) }))
vi.mock(import('./stores.svelte'), () => {
    const reactive = $state({ db: {} as unknown as Database })
    return {
        DBState: reactive,
        selectedCharID: writable(-1),
    } as unknown as typeof import('./stores.svelte')
})

import { DBState } from './stores.svelte'
import { registerDbChangeEffects } from './storage/dbChangeEffects.svelte'
import { readCharMeta } from './characterMeta'
import { createMemoController } from './characterMetaMemo'
import { flushPageBeforeLeaving } from './process/saveOnHide'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(): Database {
    return { botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [{ chaId: 'A' }], theme: '' } as unknown as Database
}

let cleanups: (() => void)[] = []

afterEach(() => {
    for (const cleanup of cleanups.splice(0)) {
        cleanup()
    }
    saveRequests.length = 0
    state.markChanged = null
})

function startEffects(): ReturnType<typeof vi.fn> {
    DBState.db = profile()
    const markChanged = vi.fn()
    state.markChanged = markChanged
    const stop = $effect.root(() => {
        registerDbChangeEffects({ tracker: makeTracker(), markChanged })
    })
    cleanups.push(stop)
    flushSync()
    markChanged.mockClear()
    return markChanged
}

describe('memo leave flush marks the config unit before it requests the save', () => {
    test('(N) U-13 a memo typed with no blur is in DBState.db and marked when the save is requested', () => {
        const markChanged = startEffects()
        const controller = createMemoController({ chaId: 'A' })
        cleanups.push(() => controller.dispose())
        controller.edit('typed, then Home')

        flushPageBeforeLeaving()

        const read = readCharMeta(DBState.db.risutaniumCharMeta)
        expect(read.kind).toBe('readable')
        expect(read.kind === 'readable' ? read.value.entries[0].memo : undefined).toBe('typed, then Home')
        expect(markChanged).toHaveBeenCalledWith(true)
        expect(saveRequests).toEqual([{ marked: true }])
    })

    test('(G) a commit without the leave flush marks through the ordinary effect once the effects run, and requests no save', () => {
        const markChanged = startEffects()
        const controller = createMemoController({ chaId: 'A' })
        cleanups.push(() => controller.dispose())
        controller.edit('blurred')
        controller.blur()
        flushSync()
        expect(markChanged).toHaveBeenCalledWith(true)
        expect(saveRequests).toEqual([])
    })
})
