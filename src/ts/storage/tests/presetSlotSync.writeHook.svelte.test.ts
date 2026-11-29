// @vitest-environment jsdom
// The slot sync of the active preset (#150) writes into botPresets[i] from inside the save pass. With the production
// write hook on the real DBState, each of those sets would report `top:botPresets` and arm the debounce before the pass's
// own snapshot, so one edit made two passes. The sync's own writes run inside withQuietPresetSlotWrite, which drops only
// the botPresets owner mark; every other owner and every other writer still marks.
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('../../parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('../../parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

import { DBState } from '../../stores.svelte'
import { presetFromWorkingSettings, type Database, type WorkingPresetSource } from '../database.svelte'
import { installCharacterSaveMarks, markDbWrite, resetCharacterSaveMarksForTest } from '../characterSaveMarks'
import type { SaveMarkKind } from '../characterSaveMarks'
import { installDbWriteHook, uninstallDbWriteHook, withQuietPresetSlotWrite } from '../dbWriteHook'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../presetSlotSync.svelte'
import type { toSaveType } from '../risuSave'

type Plain = Record<string, unknown>

const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource

function workingOf(): Plain {
    return {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 }, presetRegex: [],
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1,
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
        modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [],
    }
}

function makeDb(): Plain {
    const working = workingOf()
    const first = { ...presetFromWorkingSettings(asWorking(working), 'A', ''), id: 'id-a' }
    const second = { ...presetFromWorkingSettings(asWorking(working), 'B', ''), id: 'id-b', mainPrompt: 'second' }
    return { ...working, botPresets: [first, second], botPresetsId: 0 }
}

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]

let stopWatch: (() => void) | null = null

afterEach(() => {
    stopWatch?.()
    stopWatch = null
    uninstallDbWriteHook()
    resetCharacterSaveMarksForTest()
    resetPresetSlotSyncForTests()
})

interface Page {
    tracker: toSaveType
    /** The kind of every `schedule` the hook's marks made since the last `settle`. */
    scheduled: Array<SaveMarkKind | undefined>
    /** Forgets what the setup and the edit so far marked. */
    settle(): void
}

/** The real DBState with the real write hook and the real `markDbWrite` sink; the slot sync is baselined on the first preset. */
function start(): Page {
    resetPresetSlotSyncForTests()
    resetCharacterSaveMarksForTest()
    const tracker: toSaveType = {
        character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
    }
    const scheduled: Array<SaveMarkKind | undefined> = []
    installDbWriteHook(DBState, { sink: markDbWrite, onError: (error) => { throw error }, selectedChaId: () => undefined })
    DBState.db = makeDb() as unknown as Database
    installCharacterSaveMarks({ tracker, schedule: (kind) => { scheduled.push(kind) } })
    stopWatch = $effect.root(() => { watchActivePreset() })
    flushSync()
    const page: Page = {
        tracker,
        scheduled,
        settle() {
            scheduled.length = 0
            tracker.botPreset = false
        },
    }
    page.settle()
    return page
}

describe('the write hook and the slot sync', () => {
    test('W1 reproducer: the sync\'s own slot write schedules nothing and sets no preset flag', () => {
        const page = start()
        db().temperature = 80
        flushSync()
        expect(page.scheduled.length).toBeGreaterThan(0)
        page.settle()
        syncActivePresetSlot()
        console.log(`W1: slot temperature=${String(slotOf(0).temperature)} schedules=${page.scheduled.length} botPreset=${String(page.tracker.botPreset)}`)
        expect(slotOf(0).temperature).toBe(80)
        expect(page.scheduled).toEqual([])
        expect(page.tracker.botPreset).toBe(false)
    })

    test('W2 guard: a slot mutation outside the sync schedules and sets the preset flag (passes before and after a fix)', () => {
        const page = start()
        slotOf(1).name = 'renamed'
        expect(page.scheduled.length).toBeGreaterThan(0)
        expect(page.tracker.botPreset).toBe(true)
    })

    test('W3 guard: inside the quiet scope only botPresets owner marks are dropped', () => {
        const page = start()
        withQuietPresetSlotWrite(() => {
            slotOf(1).name = 'quiet'
        })
        expect(page.scheduled).toEqual([])
        expect(page.tracker.botPreset).toBe(false)
        withQuietPresetSlotWrite(() => {
            (db().ooba as Plain).a = 2
        })
        expect(page.scheduled.length).toBeGreaterThan(0)
        page.settle()
        withQuietPresetSlotWrite(() => {
            db().botPresetsId = 1
        })
        expect(page.scheduled.length).toBeGreaterThan(0)
        expect(page.tracker.botPreset).toBe(true)
    })

    test('W4 guard: the quiet scope ends after a throw, so the next slot write marks', () => {
        const page = start()
        expect(() => withQuietPresetSlotWrite(() => { throw new Error('boom') })).toThrow('boom')
        slotOf(1).name = 'after'
        expect(page.scheduled.length).toBeGreaterThan(0)
        expect(page.tracker.botPreset).toBe(true)
    })
})
