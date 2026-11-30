// @vitest-environment jsdom
// The mode step against the real preset switch and the real `separateParameters` lock (S-g logic, S-m9): with the lock on an
// inactive step lands in the slot only and a switch to that preset keeps the working container and flag, while an active step
// changes the working settings and `savedPresetFor` keeps the slot's own pair; without the lock the pair travels with the preset
// and an undo after the switch applies to the working settings; with the lock on that undo is refused. Real `changeToPreset`,
// `savedPresetFor` and `setTaskMode` over a real `$state` database.
// Mutants each test kills: M-s18 (an active step writes the slot), M-s30 / M-s21 interplay through the pair read of the
// working settings after a switch, a mode step that splits the flag from the container.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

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
import { changeToPreset, presetFromWorkingSettings, savedPresetFor, type Database } from 'src/ts/storage/database.svelte'
import { PRESET_SEP_MODES_PATH } from 'src/ts/studio/edit/presetFields'
import { presetOwnerKey, readPresetField } from 'src/ts/studio/edit/presetTarget'
import { modeStepBuild } from 'src/ts/studio/edit/presetSepParams'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import type { OwnerKey } from 'src/ts/studio/history/ownerPhase'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const OWN_MEMORY = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

function lock(): void {
    dbBag().disableSeperateParameterChangeOnPresetChange = true
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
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
})

afterEach(() => {
    resetStudioScreenForTests()
})

describe('S-g: the lock keeps the working pair and the slot\'s own pair apart', () => {
    test('an inactive step lands in the slot; a switch to that preset keeps the working container and flag while locked', () => {
        lock()
        expect(service.sessionEdit(keys[1], modeStepBuild('memory', 'own'))).toEqual({ ok: true })
        const working = plain({ container: dbBag().seperateParameters, flag: dbBag().seperateParametersEnabled })
        expect((slotBag(1).seperateParameters as Record<string, unknown>).taskModes).toEqual(OWN_MEMORY)
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
        changeToPreset(1)
        // The switch neither took the slot's flag nor its container, so the pair was never split.
        expect(plain({ container: dbBag().seperateParameters, flag: dbBag().seperateParametersEnabled })).toBe(working)
        expect((slotBag(1).seperateParameters as Record<string, unknown>).taskModes).toEqual(OWN_MEMORY)
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
    })

    test('an active step changes the working settings and savedPresetFor keeps the slot\'s own pair while locked (M-s18)', () => {
        lock()
        expect(service.sessionEdit(keys[0], modeStepBuild('memory', 'own'))).toEqual({ ok: true })
        expect((dbBag().seperateParameters as Record<string, unknown>).taskModes).toEqual(OWN_MEMORY)
        expect(dbBag().seperateParametersEnabled).toBe(true)
        // The step wrote the working settings only.
        expect(Object.hasOwn(slotBag(0), 'seperateParameters')).toBe(false)
        expect(Object.hasOwn(slotBag(0), 'seperateParametersEnabled')).toBe(false)
        const saved = savedPresetFor(DBState.db, DBState.db.botPresets[0]) as unknown as Record<string, unknown>
        expect(Object.hasOwn(saved, 'seperateParameters')).toBe(false)
        expect(Object.hasOwn(saved, 'seperateParametersEnabled')).toBe(false)
    })

    test('without the lock the saved preset carries the working pair, and the pair travels with a switch', () => {
        expect(service.sessionEdit(keys[1], modeStepBuild('memory', 'own'))).toEqual({ ok: true })
        expect(service.sessionEdit(keys[0], modeStepBuild('emotion', 'own'))).toEqual({ ok: true })
        const saved = savedPresetFor(DBState.db, DBState.db.botPresets[0]) as unknown as Record<string, unknown>
        expect((saved.seperateParameters as Record<string, unknown>).taskModes).toEqual({ memory: 'same', emotion: 'own', translate: 'same', otherAx: 'same' })
        expect(saved.seperateParametersEnabled).toBe(true)
        changeToPreset(1)
        expect((dbBag().seperateParameters as Record<string, unknown>).taskModes).toEqual(OWN_MEMORY)
        expect(dbBag().seperateParametersEnabled).toBe(true)
    })
})

describe('S-m9: an undo after the switch resolves the preset at that moment', () => {
    test('unlocked: the step made on the inactive slot is undone against the working settings; a slot without a flag leaves no flag key and reads false', () => {
        delete slotBag(1).seperateParametersEnabled
        expect(service.sessionEdit(keys[1], modeStepBuild('memory', 'own'))).toEqual({ ok: true })
        changeToPreset(1)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        const container = dbBag().seperateParameters as Record<string, unknown>
        expect(Object.hasOwn(container, 'taskModes')).toBe(false)
        expect(container.memory).toEqual({})
        expect(Object.hasOwn(dbBag(), 'seperateParametersEnabled')).toBe(false)
        expect(Boolean(dbBag().seperateParametersEnabled)).toBe(false)
        expect(readPresetField(ids[1], PRESET_SEP_MODES_PATH)).toEqual({ had: 'foreign', value: {} })
    })

    test('locked: the switch keeps the working container, so the undo is refused precondition and nothing is written', () => {
        lock()
        // The working container is neither the slot's state before the step nor after it.
        ;(dbBag().seperateParameters as Record<string, unknown>).taskModes = { memory: 'same', emotion: 'same', translate: 'same', otherAx: 'same' }
        expect(service.sessionEdit(keys[1], modeStepBuild('memory', 'own'))).toEqual({ ok: true })
        changeToPreset(1)
        const stored = plain(DBState.db)
        expect(service.undo(keys[1])).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(1)
    })

    test('locked, working settings equal to the step\'s state before it: the undo has nothing to do and writes nothing', () => {
        lock()
        expect(service.sessionEdit(keys[1], modeStepBuild('memory', 'own'))).toEqual({ ok: true })
        changeToPreset(1)
        const stored = plain(DBState.db)
        expect(service.undo(keys[1])).toEqual({ ok: true, already: 'undo' })
        expect(plain(DBState.db)).toBe(stored)
    })
})
