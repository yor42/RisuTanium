// @vitest-environment jsdom
// A Studio mode step marks the save through the real change effects (S-m11). The step writes up to three kinds of stored key:
// the `taskModes` key and the flag (the pair), and the copied value keys of a task's empty block. On the active preset all of them
// sit in top-level `db.seperateParameters` / `db.seperateParametersEnabled`, which the existing generic loop already watches (the
// active arm is a compatibility guard). On an inactive preset they sit nested in `botPresets[i]`, so each kind must dirty the preset
// block on its own (the slot arm is new behaviour; stage c's nested-container pattern). Real `$state` root, the real history
// service, the real adapter and the real `registerDbChangeEffects` inside `$effect.root`.
// Mutants each test kills: the adapter's pair write omits the flag (the flag-only arms), omits the `taskModes` key (the key-only
// arms), or the copy ops are not written (the copy arms).
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest'
import { writable } from 'svelte/store'
import type { toSaveType } from 'src/ts/storage/risuSave'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getSaveMarkCount: () => h.marks,
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))

import { DBState } from 'src/ts/stores.svelte'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'
import type { TaskKey, TaskMode } from 'src/ts/storage/taskParameterModes'
import { presetOwnerKey } from '../presetTarget'
import { modeStepBuild } from '../presetSepParams'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import type { OwnerKey } from 'src/ts/studio/history/ownerPhase'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const containerOf = (record: Record<string, unknown>): Record<string, unknown> => record.seperateParameters as Record<string, unknown>
const OWN_MEMORY = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

let ids: string[]
let keys: OwnerKey[]
let service: OwnerHistoryService
let tracker: toSaveType
let markChanged: Mock<(markDirty: boolean) => void>
let cleanup: (() => void) | undefined

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
    Object.assign(dbBag(), { modules: [], loadouts: [], plugins: [], pluginCustomStorage: {} })
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    DBState.db.botPresets[1] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, 'P1', ''), id: ids[1] }
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
    tracker = makeTracker()
    markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker, markChanged })
    })
    flushSync()
    settle()
})

afterEach(() => {
    cleanup?.()
    cleanup = undefined
    resetStudioScreenForTests()
})

// The baseline the next write is judged against: the effects have seen the arranged state and nothing is dirty.
function settle(): void {
    flushSync()
    tracker.botPreset = false
    markChanged.mockClear()
}

function arrange(record: Record<string, unknown>, shape: { modes?: Record<string, string>; flag: boolean; memory?: Record<string, unknown> }): void {
    if (shape.modes !== undefined) {
        containerOf(record).taskModes = shape.modes
    }
    if (shape.memory !== undefined) {
        containerOf(record).memory = shape.memory
    }
    record.seperateParametersEnabled = shape.flag
    settle()
}

function modeStep(index: number, task: TaskKey, mode: TaskMode) {
    const result = service.sessionEdit(keys[index], modeStepBuild(task, mode))
    flushSync()
    return result
}

describe('S-m11 the active preset (compatibility guard: top-level keys, the existing generic loop)', () => {
    test('the taskModes key alone (flag unchanged) marks a save and leaves the preset block clean', () => {
        arrange(dbBag(), { flag: true, memory: { temperature: 3 } })
        expect(modeStep(0, 'emotion', 'same')).toEqual({ ok: true })
        expect(containerOf(dbBag()).taskModes).toBeDefined()
        expect(dbBag().seperateParametersEnabled).toBe(true)
        expect(markChanged).toHaveBeenCalled()
        expect(tracker.botPreset).toBe(false)
    })

    test('the flag (taskModes rewritten equal, no copies) marks a save', () => {
        arrange(dbBag(), { modes: OWN_MEMORY, flag: false, memory: { temperature: 3 } })
        expect(modeStep(0, 'memory', 'own')).toEqual({ ok: true })
        expect(dbBag().seperateParametersEnabled).toBe(true)
        expect(markChanged).toHaveBeenCalled()
        expect(tracker.botPreset).toBe(false)
    })

    test('the copied keys of an empty block mark a save', () => {
        arrange(dbBag(), { flag: false })
        expect(modeStep(0, 'memory', 'own')).toEqual({ ok: true })
        expect(Object.keys(containerOf(dbBag()).memory as Record<string, unknown>).length).toBeGreaterThan(0)
        expect(markChanged).toHaveBeenCalled()
        expect(tracker.botPreset).toBe(false)
    })
})

describe('S-m11 an inactive preset (new behaviour: keys nested in botPresets, stage c pattern)', () => {
    test('the taskModes key alone (flag unchanged) sets the preset flag', () => {
        arrange(slotBag(1), { flag: true, memory: { temperature: 3 } })
        expect(modeStep(1, 'emotion', 'same')).toEqual({ ok: true })
        expect(containerOf(slotBag(1)).taskModes).toBeDefined()
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
        expect(tracker.botPreset).toBe(true)
    })

    test('the flag (taskModes rewritten equal, no copies) sets the preset flag', () => {
        arrange(slotBag(1), { modes: OWN_MEMORY, flag: false, memory: { temperature: 3 } })
        expect(modeStep(1, 'memory', 'own')).toEqual({ ok: true })
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
        expect(tracker.botPreset).toBe(true)
    })

    test('the copied keys of an empty block set the preset flag', () => {
        arrange(slotBag(1), { flag: false })
        expect(modeStep(1, 'memory', 'own')).toEqual({ ok: true })
        expect(Object.keys(containerOf(slotBag(1)).memory as Record<string, unknown>).length).toBeGreaterThan(0)
        expect(tracker.botPreset).toBe(true)
    })

    test('the undo of a step on a slot sets the preset flag again', () => {
        arrange(slotBag(1), { flag: false })
        expect(modeStep(1, 'memory', 'own')).toEqual({ ok: true })
        settle()
        expect(service.undo(keys[1])).toEqual({ ok: true })
        flushSync()
        expect(Object.keys(containerOf(slotBag(1)).memory as Record<string, unknown>)).toEqual([])
        expect(tracker.botPreset).toBe(true)
    })

    test('a step on the slot never touches the working database keys', () => {
        arrange(slotBag(1), { flag: false })
        expect(modeStep(1, 'memory', 'own')).toEqual({ ok: true })
        expect(containerOf(dbBag()).taskModes).toBeUndefined()
        expect(containerOf(dbBag()).memory).toEqual({})
        expect(dbBag().seperateParametersEnabled).toBe(false)
    })
})
