// @vitest-environment jsdom
// The visit's first-change flag of the active preset: when a visit has changed, who may take the one point, and when a
// failed claim may free the flag again. Over the real reactive database object and the real watcher.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// The factory loads the store helper itself: the glob below pulls the module under test in ahead of this file's own imports.
vi.mock(import('../../stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import { presetFromWorkingSettings, type Database, type WorkingPresetSource } from '../database.svelte'
import { setLocked } from '../presetLocks'
import {
    noteActiveSlotOverwrite,
    rebaselineActivePreset,
    releaseVisitFirstChange,
    resetPresetSlotSyncForTests,
    syncActivePresetSlot,
    slotRefused,
    takeVisitFirstChange,
    visitHasChange,
    watchActivePreset,
} from '../presetSlotSync.svelte'

// The handler setter is reached through a glob so this file's imports stay as before; it is absent until the hand-out exists.
type WriteHandler = (id: string, firstChange: Plain | null) => void
const syncModules = import.meta.glob<{ setActiveSlotWriteHandler?: (fn: WriteHandler | null) => void }>('../presetSlotSync.svelte.ts', { eager: true })
function installHandler(fn: WriteHandler | null): void {
    Object.values(syncModules).forEach((mod) => mod.setActiveSlotWriteHandler?.(fn))
}

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource

function workingOf(): Plain {
    return {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 }, presetRegex: [],
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1,
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
    }
}

function makeDb(): Plain {
    const working = workingOf()
    const first = { ...presetFromWorkingSettings(asWorking(working), 'A', ''), id: 'id-a' }
    const second = { ...presetFromWorkingSettings(asWorking(working), 'B', ''), id: 'id-b', mainPrompt: 'second' }
    return { ...working, botPresets: [first, second], botPresetsId: 0 }
}

let stopWatcher: (() => void) | null = null

function start(db: Plain = makeDb()): void {
    stopWatcher?.()
    resetPresetSlotSyncForTests()
    DBState.db = asDb(db)
    stopWatcher = $effect.root(() => { watchActivePreset() })
    flushSync()
}

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]

function pass(): void {
    syncActivePresetSlot()
    flushSync()
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    stopWatcher?.()
    stopWatcher = null
    resetPresetSlotSyncForTests()
    vi.restoreAllMocks()
})

describe('visitHasChange and takeVisitFirstChange', () => {
    test('an unchanged visit has nothing to take; an edit makes one copy of the visit-start slot, once', () => {
        start()
        expect(visitHasChange('id-a')).toBe(false)
        expect(takeVisitFirstChange('id-a')).toBeNull()
        db().mainPrompt = 'edited'
        expect(visitHasChange('id-a')).toBe(true)
        const taken = takeVisitFirstChange('id-a')
        expect(taken?.copy.mainPrompt).toBe('m0')
        expect(taken?.copy.id).toBe('id-a')
        // The copy is detached from the slot.
        slotOf(0).mainPrompt = 'later'
        expect(taken?.copy.mainPrompt).toBe('m0')
        expect(takeVisitFirstChange('id-a')).toBeNull()
    })

    test('a preset that is not the active one has no visit', () => {
        start()
        db().mainPrompt = 'edited'
        expect(visitHasChange('id-b')).toBe(false)
        expect(takeVisitFirstChange('id-b')).toBeNull()
        expect(takeVisitFirstChange('')).toBeNull()
    })

    test('R11e a change only in a locked group is not a change', () => {
        start()
        setLocked(db() as never, 'sampling', true)
        flushSync()
        db().temperature = 5
        expect(visitHasChange('id-a')).toBe(false)
        expect(takeVisitFirstChange('id-a')).toBeNull()
        db().mainPrompt = 'edited'
        expect(visitHasChange('id-a')).toBe(true)
    })

    test('R11e a field refused now is skipped; a field refused in the base counts once it reads again', () => {
        const seed = makeDb()
        seed.jailbreak = 1n
        start(seed)
        // Refused in the baseline and still refused now: not a change.
        expect(visitHasChange('id-a')).toBe(false)
        // Readable now, refused in the baseline: a change, as the pass counts it.
        db().jailbreak = 'readable'
        expect(visitHasChange('id-a')).toBe(true)
        db().jailbreak = 2n
        expect(visitHasChange('id-a')).toBe(false)
    })

    test('a writing pass takes the flag and hands the pre-write slot to the handler, once per visit', () => {
        const calls: [string, Plain | null][] = []
        start()
        installHandler((id, firstChange) => { calls.push([id, firstChange]) })
        db().mainPrompt = 'edited'
        pass()
        expect(slotOf(0).mainPrompt).toBe('edited')
        expect(visitHasChange('id-a')).toBe(true)
        expect(takeVisitFirstChange('id-a')).toBeNull()
        expect(calls).toHaveLength(1)
        expect(calls[0][0]).toBe('id-a')
        expect(calls[0][1]?.mainPrompt).toBe('m0')
        db().mainPrompt = 'edited again'
        pass()
        expect(calls.map((call) => call[1]?.mainPrompt)).toEqual(['m0', undefined])
    })

    test('R12e-s3 a throwing handler leaves the slot written and the slot sync unrefused', () => {
        start()
        installHandler(() => { throw new Error('handler') })
        db().mainPrompt = 'edited'
        expect(syncActivePresetSlot()).toBe(true)
        flushSync()
        expect(slotOf(0).mainPrompt).toBe('edited')
        expect(slotRefused('id-a')).toBe(false)
        expect(syncActivePresetSlot()).toBe(false)
    })

    test('the copy of an unreadable slot throws no error and leaves the flag free', () => {
        start()
        db().mainPrompt = 'edited'
        slotOf(0).openAIKey = 1n
        expect(takeVisitFirstChange('id-a')).toBeNull()
        delete slotOf(0).openAIKey
        expect(takeVisitFirstChange('id-a')).not.toBeNull()
    })
})

describe('releaseVisitFirstChange', () => {
    function takeAfterEdit(): NonNullable<ReturnType<typeof takeVisitFirstChange>> {
        db().mainPrompt = `edited ${Math.random()}`
        const taken = takeVisitFirstChange('id-a')
        if (taken === null) {
            throw new Error('the visit had no change to take')
        }
        return taken
    }

    test('R8t a release of an untouched claim frees the flag', () => {
        start()
        const taken = takeAfterEdit()
        releaseVisitFirstChange(taken.token)
        expect(takeVisitFirstChange('id-a')).not.toBeNull()
    })

    test('R8t a release after a pass wrote keeps the flag', () => {
        start()
        const taken = takeAfterEdit()
        pass()
        releaseVisitFirstChange(taken.token)
        expect(takeVisitFirstChange('id-a')).toBeNull()
    })

    test('R8t a release after a re-baseline is a no-op and frees nothing of the new visit', () => {
        start()
        const old = takeAfterEdit()
        rebaselineActivePreset()
        expect(visitHasChange('id-a')).toBe(false)
        const fresh = takeAfterEdit()
        releaseVisitFirstChange(old.token)
        expect(takeVisitFirstChange('id-a')).toBeNull()
        releaseVisitFirstChange(fresh.token)
        expect(takeVisitFirstChange('id-a')).not.toBeNull()
    })

    test('R8t a release after an overwrite of the active slot keeps the flag (E2)', () => {
        start()
        const taken = takeAfterEdit()
        noteActiveSlotOverwrite('id-a')
        releaseVisitFirstChange(taken.token)
        expect(takeVisitFirstChange('id-a')).toBeNull()
    })

    test('RE1-E1 an overwrite note with no claim held does not block the release of a later claim', () => {
        start()
        noteActiveSlotOverwrite('id-a')
        const taken = takeAfterEdit()
        releaseVisitFirstChange(taken.token)
        expect(takeVisitFirstChange('id-a')).not.toBeNull()
    })

    test('an overwrite note for another preset changes nothing', () => {
        start()
        const taken = takeAfterEdit()
        noteActiveSlotOverwrite('id-b')
        releaseVisitFirstChange(taken.token)
        expect(takeVisitFirstChange('id-a')).not.toBeNull()
    })
})

describe('rebaselineActivePreset', () => {
    test('R8c the working values become the new baseline: the next pass writes nothing', () => {
        start()
        db().mainPrompt = 'restored'
        slotOf(0).mainPrompt = 'restored'
        rebaselineActivePreset()
        const before = JSON.stringify(slotOf(0))
        expect(syncActivePresetSlot()).toBe(false)
        expect(JSON.stringify(slotOf(0))).toBe(before)
        expect(visitHasChange('id-a')).toBe(false)
    })
})
