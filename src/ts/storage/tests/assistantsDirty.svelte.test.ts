/**
 * T10: every write of the assistant writers marks the page dirty through the generic top-level change effect of
 * `registerDbChangeEffects`, under the async scheduler the build runs with. The writers here are the real ones
 * (`assistantStore.ts`) over a `$state` stand-in of `DBState` that has no write hook, so a mutation the generic effect misses
 * would be seen. Guard: it passes with or without any assistant code, because the generic effect snapshots every top-level
 * key; it pins the premise that no partition narrows the dependency.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import type { toSaveType } from '../risuSave'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('../../stores.svelte')
})

import { DBState } from '../../stores.svelte'
import { removeAssistantRecord, clearDefaultAssistant, clearSideChatAssistant, createAssistant, duplicateAssistant, renameAssistant, setAssistantEmotionMethod, setAssistantIcon, setAssistantPreset, setAssistantStateImage, setDefaultAssistant, setSideChatAssistant } from '../../process/utility/assistants/assistantStore'

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(): Database {
    return {
        botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [], theme: '',
        taskPresets: [{ id: 'p-1', name: 'One' }, { id: 'p-2', name: 'Two' }],
    } as unknown as Database
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

function startEffects(): ReturnType<typeof vi.fn> {
    DBState.db = profile()
    const markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker: makeTracker(), markChanged })
    })
    flushSync()
    markChanged.mockClear()
    return markChanged
}

/** Runs one write and reports whether the page was marked dirty by it. */
function marks(markChanged: ReturnType<typeof vi.fn>, write: () => void): boolean {
    markChanged.mockClear()
    write()
    flushSync()
    return markChanged.mock.calls.some((call) => call[0] === true)
}

describe('T10: the assistant writers mark the page dirty', () => {
    test('create on a profile that lacks the key, then every edit, the default and the removal', () => {
        const markChanged = startEffects()
        let id = ''

        expect(marks(markChanged, () => { id = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id })).toBe(true)
        expect(marks(markChanged, () => { renameAssistant(id, 'B') })).toBe(true)
        expect(marks(markChanged, () => { setAssistantPreset(id, 'p-2') })).toBe(true)
        expect(marks(markChanged, () => { duplicateAssistant(id) })).toBe(true)
        expect(marks(markChanged, () => { setDefaultAssistant(id) })).toBe(true)
        expect(marks(markChanged, () => { clearDefaultAssistant() })).toBe(true)
        expect(marks(markChanged, () => { setDefaultAssistant(id) })).toBe(true)
        expect(marks(markChanged, () => { removeAssistantRecord(id) })).toBe(true)
        expect(DBState.db.utilityAssistants).toHaveLength(1)
        expect(Object.hasOwn(DBState.db, 'defaultUtilityAssistantId')).toBe(false)
    })

    test('T7 (#2385): choosing, changing and turning off the emotion method mark the page dirty (guard: the generic effect covers root keys)', () => {
        const markChanged = startEffects()
        const id = (createAssistant({ presetId: 'p-1' }) as { id: string }).id

        expect(marks(markChanged, () => { setAssistantEmotionMethod(id, 'model') })).toBe(true)
        expect(marks(markChanged, () => { setAssistantEmotionMethod(id, 'device') })).toBe(true)
        expect(marks(markChanged, () => { setAssistantEmotionMethod(id, 'off') })).toBe(true)
    })

    test('T18: setting and clearing an icon and a state image mark the page dirty', () => {
        const markChanged = startEffects()
        const id = (createAssistant({ presetId: 'p-1' }) as { id: string }).id
        const key = `assets/${'c'.repeat(64)}.png`

        expect(marks(markChanged, () => { setAssistantIcon(id, key) })).toBe(true)
        expect(marks(markChanged, () => { setAssistantStateImage(id, 'idle', key) })).toBe(true)
        expect(marks(markChanged, () => { setAssistantStateImage(id, 'idle', null) })).toBe(true)
        expect(marks(markChanged, () => { setAssistantIcon(id, null) })).toBe(true)
    })

    test('E2b-T31: setting and clearing the side-chat assistant key mark the page dirty (guard: the generic effect covers root keys)', () => {
        const markChanged = startEffects()
        const id = (createAssistant({ presetId: 'p-1' }) as { id: string }).id

        expect(marks(markChanged, () => { setSideChatAssistant(id) })).toBe(true)
        expect(marks(markChanged, () => { clearSideChatAssistant() })).toBe(true)
        expect(marks(markChanged, () => { setSideChatAssistant(id) })).toBe(true)
        expect(marks(markChanged, () => { removeAssistantRecord(id) })).toBe(true)
        expect(Object.hasOwn(DBState.db, 'sideChatAssistantId')).toBe(false)
    })

    test('T19 guard: assigning, extending and deleting the removed-import record mark the page dirty (the generic effect covers root keys; passes before and after)', () => {
        const markChanged = startEffects()

        expect(marks(markChanged, () => { DBState.db.irisHistoryImports = { current_dialogue: { at: 1 } } })).toBe(true)
        expect(marks(markChanged, () => { DBState.db.irisHistoryImports = { ...DBState.db.irisHistoryImports, 'dialogue:x': { at: 2 } } })).toBe(true)
        expect(marks(markChanged, () => { delete DBState.db.irisHistoryImports })).toBe(true)
    })

    test('deleting the default key alone marks the page dirty', () => {
        const markChanged = startEffects()
        const id = (createAssistant({ presetId: 'p-1' }) as { id: string }).id
        setDefaultAssistant(id)
        flushSync()

        expect(marks(markChanged, () => { clearDefaultAssistant() })).toBe(true)
    })
})
