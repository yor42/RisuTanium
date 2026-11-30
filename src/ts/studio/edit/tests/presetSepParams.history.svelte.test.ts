// @vitest-environment jsdom
// The mode step in the history: undo, redo, revert and restore of a step made by `modeStepBuild` with classic's `setTaskMode` and
// `setAllTaskModes` as the outside writers, through the real service, the real model and the real preset adapter over a real
// `$state` database. A step whose pair or copied rows no longer fit is stopped whole with nothing written (S-m5, S-m5 revert
// arms, the net-nothing revert), a landed step moves whole so its next replay still sets the mode (S-m5b), a revert or restore
// step that holds other ops replays per op (S-m5d), and a restore point keeps or restores the pair as one unit (S-m6).
// Mutants each test kills: M-s10a (mode-step verdict removed), M-s10b (revert pre-decision removed), M-s22 (moved step keeps
// the applied ops only), M-s24 (a stop counted as a pair skip or nowhere), M-s27 (applied plus kept stops), M-s28 (mode step =
// any step holding the pair op), M-f4 (modeSkipped dropped on the net-nothing result), M-s31 (pair op not last).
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
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { setAllTaskModes, setTaskMode, type MainValueFields, type TaskKey, type TaskMode, type TaskModeRecord } from 'src/ts/storage/taskParameterModes'
import { PRESET_SEP_MODES_PATH } from 'src/ts/studio/edit/presetFields'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { modeStepBuild, sepValuePath } from 'src/ts/studio/edit/presetSepParams'
import { regexAdd } from 'src/ts/studio/edit/regexListOps'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock, type FakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import type { OwnerKey } from 'src/ts/studio/history/ownerPhase'

const PAIR = PRESET_SEP_MODES_PATH
const TEMPERATURE = 'presetTemperature' as const

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const containerOf = (): Record<string, unknown> => slotBag(1).seperateParameters as Record<string, unknown>
const asRecord = (): TaskModeRecord & MainValueFields => slotBag(1) as unknown as TaskModeRecord & MainValueFields

let service: OwnerHistoryService
let clock: FakeClock
let ids: string[]
let key: OwnerKey

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    key = presetOwnerKey(ids[1])
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    DBState.db.botPresets[1] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, 'P1', ''), id: ids[1] }
    clock = createFakeClock(1000)
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock,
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

const modeStep = (task: TaskKey, mode: TaskMode) => service.sessionEdit(key, modeStepBuild(task, mode))

function editTemperature(value: number) {
    const result = service.editField(key, TEMPERATURE, value, { coalesceKey: null })
    service.closeOpenStep(key)
    clock.tick(10)
    return result
}

// Classic's own writers, as outside edits.
const outsideEmotionOwn = (): void => setTaskMode(asRecord(), 'emotion', 'own')
const pathsOf = (index: number, list: 'done' | 'undone'): string[] => service.view(key)[list][index].ops.map((op) => (op.op === 'set' ? op.path : op.op))

describe('S-m5: a mode step the outside changed under is stopped whole', () => {
    test('arm A (classic setTaskMode) after a pair-only step: undo is refused precondition and writes nothing', () => {
        containerOf().memory = { temperature: 3 }
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        outsideEmotionOwn()
        const stored = plain(DBState.db)
        expect(service.undo(key)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(key).done).toHaveLength(1)
    })

    test('arm B (EasyPanel\'s setAllTaskModes) after a pair-only step: undo is refused precondition', () => {
        containerOf().memory = { temperature: 3 }
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        setAllTaskModes(asRecord(), 'own')
        const stored = plain(DBState.db)
        expect(service.undo(key)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
    })

    test('the redo arm: undo first, then the outside write, then redo is refused and writes nothing', () => {
        containerOf().memory = { temperature: 3 }
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        expect(service.undo(key)).toEqual({ ok: true })
        outsideEmotionOwn()
        const stored = plain(DBState.db)
        expect(service.redo(key)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
    })

    test('copy arm C: the outside write changes the pair, so the copies and the mode both stay (M-s10a)', () => {
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        const copied = plain(containerOf().memory)
        expect(copied).not.toBe('{}')
        outsideEmotionOwn()
        const stored = plain(DBState.db)
        expect(service.undo(key)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
        expect(plain(containerOf().memory)).toBe(copied)
    })

    test('copy arm D: a copied value edited outside stops the undo; the mode stays own and no copy is deleted (M-s10a)', () => {
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        ;(containerOf().memory as Record<string, unknown>).temperature = 9
        const stored = plain(DBState.db)
        expect(service.undo(key)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
        expect((containerOf().taskModes as Record<string, unknown>).memory).toBe('own')
    })
})

describe('S-m5 revert arms', () => {
    // An anchor step (an unrelated row edit) below the mode step, so the revert target is that step.
    function arrange(): string {
        expect(editTemperature(11)).toEqual({ ok: true })
        const anchor = service.view(key).done[0].id
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        return anchor
    }

    test('with nothing else in the range a revert across a stopped mode step refuses precondition and writes nothing', () => {
        const anchor = arrange()
        outsideEmotionOwn()
        const stored = plain(DBState.db)
        expect(service.revertTo(key, anchor)).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
    })

    test('with another Studio edit in the range that edit is reverted, the mode step is left and the result carries modeSkipped, never pairSkipped (M-s10b, M-s24)', () => {
        const anchor = arrange()
        expect(editTemperature(99)).toEqual({ ok: true })
        outsideEmotionOwn()
        const modes = plain(containerOf().taskModes)
        const copied = plain(containerOf().memory)
        const result = service.revertTo(key, anchor)
        expect(result).toMatchObject({ ok: true, modeSkipped: 1 })
        expect(result.ok && result.pairSkipped).toBeFalsy()
        expect(slotBag(1).temperature).toBe(11)
        expect(plain(containerOf().taskModes)).toBe(modes)
        expect(plain(containerOf().memory)).toBe(copied)
    })

    test('with a copied value edited outside the revert leaves the whole mode step: no copy is deleted and the mode stays own', () => {
        const anchor = arrange()
        expect(editTemperature(99)).toEqual({ ok: true })
        ;(containerOf().memory as Record<string, unknown>).temperature = 9
        const copied = plain(containerOf().memory)
        const result = service.revertTo(key, anchor)
        expect(result).toMatchObject({ ok: true, modeSkipped: 1 })
        expect(slotBag(1).temperature).toBe(11)
        expect(plain(containerOf().memory)).toBe(copied)
        expect((containerOf().taskModes as Record<string, unknown>).memory).toBe('own')
    })

    test('net nothing: the other steps cancel, so the revert adds no step, writes nothing and still carries modeSkipped (M-f4)', () => {
        const anchor = arrange()
        outsideEmotionOwn()
        expect(editTemperature(5)).toEqual({ ok: true })
        expect(editTemperature(11)).toEqual({ ok: true })
        const stored = plain(DBState.db)
        const steps = service.view(key).done.length
        expect(service.revertTo(key, anchor)).toEqual({ ok: true, unchanged: true, modeSkipped: 1 })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(key).done).toHaveLength(steps)
    })

    test('a revert that crosses an intact mode step reverts it with the rest and reports no skip', () => {
        const anchor = arrange()
        const result = service.revertTo(key, anchor)
        expect(result.ok).toBe(true)
        expect(result.ok && result.modeSkipped).toBeFalsy()
        expect(Object.hasOwn(containerOf(), 'taskModes')).toBe(false)
        expect(containerOf().memory).toEqual({})
        expect(slotBag(1).seperateParametersEnabled).toBe(false)
    })
})

describe('S-m5b: a landed mode step moves whole', () => {
    test('arm 1: copies and the pair, a classic toggle back, an undo that lands on the copies only, and a redo that sets the mode again (M-s22, M-s27)', () => {
        // The pair before the step is classic's own normalised one.
        setTaskMode(asRecord(), 'memory', 'own')
        expect(modeStep('emotion', 'own')).toEqual({ ok: true })
        const studio = plain(slotBag(1))
        const all = pathsOf(0, 'done')
        expect(all.at(-1)).toBe(PAIR)
        expect(all.length).toBeGreaterThan(1)
        // Classic toggles back: the copies stay, the pair equals the step's before.
        setTaskMode(asRecord(), 'emotion', 'same')
        // The kept pair op counts as skipped, the copies are deleted.
        expect(service.undo(key)).toEqual({ ok: true, skipped: 1 })
        expect(containerOf().emotion).toEqual({})
        // The moved step still holds every op, in step order.
        expect(pathsOf(0, 'undone')).toEqual(all)
        expect(service.redo(key)).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(studio))
        expect((containerOf().taskModes as Record<string, unknown>).emotion).toBe('own')
        expect(pathsOf(0, 'done')).toEqual(all)
        expect(service.undo(key)).toEqual({ ok: true })
        expect((containerOf().taskModes as Record<string, unknown>).emotion).toBe('same')
        expect(containerOf().emotion).toEqual({})
    })

    test('mirror arm: EasyPanel writes the same pair, the redo applies the copies and keeps the pair, and the done step holds every op', () => {
        for (const task of ['memory', 'translate', 'otherAx'] as const) {
            setTaskMode(asRecord(), task, 'own')
        }
        expect(modeStep('emotion', 'own')).toEqual({ ok: true })
        const studio = plain(slotBag(1))
        const all = pathsOf(0, 'done')
        expect(service.undo(key)).toEqual({ ok: true })
        expect(containerOf().emotion).toEqual({})
        // setAllTaskModes writes the pair the redo would write, without copying.
        setAllTaskModes(asRecord(), 'own')
        expect(service.redo(key)).toEqual({ ok: true, skipped: 1 })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(studio))
        expect(pathsOf(0, 'done')).toEqual(all)
        // The next undo sets emotion back to same and deletes the copies.
        expect(service.undo(key)).toEqual({ ok: true })
        expect((containerOf().taskModes as Record<string, unknown>).emotion).toBe('same')
        expect(containerOf().emotion).toEqual({})
    })
})

describe('S-m5d: a revert or restore step that holds other ops replays per op', () => {
    test('revert arm: a regex edit then a mode step reverted together is a step that undoes and redoes (M-s28)', () => {
        expect(editTemperature(11)).toEqual({ ok: true })
        const anchor = service.view(key).done[0].id
        expect(service.objEdit(key, regexAdd().build)).toEqual({ ok: true })
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        const landed = plain(slotBag(1))
        expect(service.revertTo(key, anchor)).toMatchObject({ ok: true })
        const reverted = plain(slotBag(1))
        expect(reverted).not.toBe(landed)
        expect(Object.hasOwn(containerOf(), 'taskModes')).toBe(false)
        // The revert step holds the regex ops, the copies and the pair; its undo lands them all, its redo again.
        const top = service.view(key).done.at(-1)
        expect(top?.label.kind).toBe('revert')
        expect(top?.ops.some((op) => op.op === 'set' && op.path === PAIR)).toBe(true)
        expect(top?.ops.some((op) => op.op !== 'set')).toBe(true)
        expect(service.undo(key)).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(landed))
        expect(service.redo(key)).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(reverted))
    })

    test('restore arm: after the restore point lands and classic changes the temperature, its undo lands the pair and the copies and skips only the temperature (M-s28)', () => {
        expect(editTemperature(50)).toEqual({ ok: true })
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        const copied = plain(containerOf().memory)
        expect(service.restore(key, new Set())).toMatchObject({ ok: true })
        expect(Object.hasOwn(containerOf(), 'taskModes')).toBe(false)
        expect(containerOf().memory).toEqual({})
        slotBag(1).temperature = 123
        expect(service.undo(key)).toMatchObject({ ok: true })
        expect((containerOf().taskModes as Record<string, unknown>).memory).toBe('own')
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
        expect(plain(containerOf().memory)).toBe(copied)
        expect(slotBag(1).temperature).toBe(123)
    })
})

describe('S-m6: a restore point treats modes and flag as one unit', () => {
    // Two mode steps, then classic sets translate own: the live pair is neither the restore point's last nor its before.
    function arrange(): void {
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        clock.tick(10)
        expect(modeStep('emotion', 'own')).toEqual({ ok: true })
        setTaskMode(asRecord(), 'translate', 'own')
    }

    test('with the pair in keep, modes and flag both stay and the copied rows are restored (an own task may come back with an empty block)', () => {
        arrange()
        const modes = plain(containerOf().taskModes)
        expect(service.restore(key, new Set([PAIR]))).toMatchObject({ ok: true })
        expect(plain(containerOf().taskModes)).toBe(modes)
        expect(slotBag(1).seperateParametersEnabled).toBe(true)
        expect(containerOf().memory).toEqual({})
        expect(containerOf().emotion).toEqual({})
    })

    test('without keep both are restored together: no taskModes and the flag as the visit began', () => {
        arrange()
        expect(service.restore(key, new Set())).toMatchObject({ ok: true })
        expect(Object.hasOwn(containerOf(), 'taskModes')).toBe(false)
        expect(slotBag(1).seperateParametersEnabled).toBe(false)
        expect(containerOf().memory).toEqual({})
        expect(containerOf().emotion).toEqual({})
    })

    test('a copied row changed outside and kept stays while the pair and the other copies are restored', () => {
        expect(modeStep('memory', 'own')).toEqual({ ok: true })
        ;(containerOf().memory as Record<string, unknown>).temperature = 9
        expect(service.restore(key, new Set([sepValuePath('memory', 'temperature')]))).toMatchObject({ ok: true })
        expect((containerOf().memory as Record<string, unknown>).temperature).toBe(9)
        expect(Object.hasOwn(containerOf(), 'taskModes')).toBe(false)
        expect(slotBag(1).seperateParametersEnabled).toBe(false)
    })
})
