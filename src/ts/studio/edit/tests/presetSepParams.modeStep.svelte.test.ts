// @vitest-environment jsdom
// The Studio mode step (`modeStepBuild`) run through the real history service, the real preset adapter and a real `$state`
// database, with the real `setTaskMode` as the oracle: the stored flag and container equal what the oracle leaves on a plain copy
// of the same record (S-m2); the copy source follows the preset (active copies the working values, inactive the slot's with
// `setPreset`'s fallbacks), a non-empty block is kept, `same` never copies and an active step never writes a slot (S-m3); undo and
// redo restore the stored shapes exactly (S-m4); a click on the shown mode records nothing (Q7, S-m16 logic).
// Mutants each test kills: M-s7 (pair after omits the flag), M-s8 (copy source fixed), M-s9 (copy into a non-empty block), M-s18
// (active step writes the slot), M-s31 (pair op before the copies), M-s32 (the shown-mode rule removed), M-s33 (neither-key
// reading), an invented mode computation instead of `setTaskMode`.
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
import { BLOCK_PARAMETERS, setTaskMode, type MainValueFields, type TaskKey, type TaskMode, type TaskModeRecord } from 'src/ts/storage/taskParameterModes'
import { PRESET_SEP_MODES_PATH } from 'src/ts/studio/edit/presetFields'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { modeStepBuild, sepValuePath } from 'src/ts/studio/edit/presetSepParams'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import type { OwnerKey } from 'src/ts/studio/history/ownerPhase'

const PAIR = PRESET_SEP_MODES_PATH

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })
const containerOf = (record: Record<string, unknown>): Record<string, unknown> => record.seperateParameters as Record<string, unknown>

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    seed()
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

// A reactive record keeps the position of a key that was deleted and written again, so an arrangement that removes a key
// replaces the record with a plain copy instead.
function arrangeSlot(index: number, arrange: (record: Record<string, unknown>) => void): void {
    const copy = JSON.parse(plain(slotBag(index))) as Record<string, unknown>
    arrange(copy)
    DBState.db.botPresets[index] = copy as unknown as (typeof DBState.db.botPresets)[number]
}

function step(index: number, task: TaskKey, mode: TaskMode) {
    return service.sessionEdit(keys[index], modeStepBuild(task, mode))
}

function oracleOf(record: Record<string, unknown>, task: TaskKey, mode: TaskMode, source: 'slot' | 'working'): TaskModeRecord & MainValueFields {
    const oracle: TaskModeRecord & MainValueFields = JSON.parse(plain(record))
    setTaskMode(oracle, task, mode, { copyIntoEmpty: source })
    return oracle
}

const WORKING_KEYS = ['seperateParameters', 'seperateParametersEnabled', 'temperature', 'top_k', 'repetition_penalty', 'min_p', 'top_a', 'top_p', 'frequencyPenalty', 'PresensePenalty', 'reasoningEffort', 'thinkingTokens', 'verbosity']

function workingRecord(): Record<string, unknown> {
    const record: Record<string, unknown> = {}
    for (const name of WORKING_KEYS) {
        if (Object.hasOwn(dbBag(), name) && dbBag()[name] !== undefined) {
            record[name] = JSON.parse(plain(dbBag()[name]))
        }
    }
    return record
}

interface ModeCase {
    name: string
    arrange: (record: Record<string, unknown>) => void
    task: TaskKey
    mode: TaskMode
    // Whether the step copies the main values into the task's empty block.
    copies: boolean
    // What the stored record looks like after an undo, as a change of the record before the step (a container that was absent
    // or null stays as the five-object seed, an absent block stays an empty object).
    undone?: (record: Record<string, unknown>) => void
}

const ALL_SAME = { memory: 'same', emotion: 'same', translate: 'same', otherAx: 'same' }
const seedBack = (record: Record<string, unknown>): void => {
    record.seperateParameters = FIVE()
}

const CASES: ModeCase[] = [
    { name: 'an absent taskModes with the flag off', arrange: () => {}, task: 'memory', mode: 'own', copies: true },
    {
        name: 'an absent taskModes with the flag on (every task reads own)',
        arrange: (record) => { record.seperateParametersEnabled = true },
        task: 'memory', mode: 'same', copies: false,
    },
    {
        name: 'a mix of modes',
        arrange: (record) => { containerOf(record).taskModes = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }; record.seperateParametersEnabled = true },
        task: 'translate', mode: 'own', copies: true,
    },
    {
        name: 'an unreadable member',
        arrange: (record) => { containerOf(record).taskModes = { ...ALL_SAME, memory: 'bogus' } },
        task: 'memory', mode: 'own', copies: true,
    },
    {
        name: 'an extra-key taskModes',
        arrange: (record) => { containerOf(record).taskModes = { ...ALL_SAME, extra: 1 } },
        task: 'memory', mode: 'own', copies: true,
    },
    {
        name: 'a string-array taskModes',
        arrange: (record) => { containerOf(record).taskModes = ['own', 'same'] },
        task: 'memory', mode: 'own', copies: true,
    },
    {
        name: 'a flag that disagrees with the members (stored own, flag off)',
        arrange: (record) => { containerOf(record).taskModes = { ...ALL_SAME, memory: 'own' } },
        task: 'memory', mode: 'own', copies: true,
    },
    {
        name: 'a flag key that is absent',
        arrange: (record) => { delete record.seperateParametersEnabled },
        task: 'memory', mode: 'own', copies: true,
    },
    {
        name: 'a flag that is null',
        arrange: (record) => { record.seperateParametersEnabled = null },
        task: 'memory', mode: 'own', copies: true,
    },
    {
        name: 'an absent container',
        arrange: (record) => { delete record.seperateParameters },
        task: 'memory', mode: 'own', copies: true, undone: seedBack,
    },
    {
        name: 'a null container',
        arrange: (record) => { record.seperateParameters = null },
        task: 'memory', mode: 'own', copies: true, undone: seedBack,
    },
    {
        name: 'a container without the task\'s block key',
        arrange: (record) => { delete containerOf(record).memory },
        task: 'memory', mode: 'own', copies: true,
        undone: (record) => { containerOf(record).memory = {} },
    },
    {
        name: 'neither key, container absent',
        arrange: (record) => { delete record.seperateParameters; delete record.seperateParametersEnabled },
        task: 'memory', mode: 'own', copies: true, undone: seedBack,
    },
]

const CASE_ROWS: [string, ModeCase][] = CASES.map((entry) => [entry.name, entry])

describe('S-m2: the step equals setTaskMode on a copy of the record', () => {
    test.each(CASE_ROWS)('%s', (_name, entry) => {
        arrangeSlot(1, entry.arrange)
        const oracle = oracleOf(JSON.parse(plain(slotBag(1))), entry.task, entry.mode, 'slot')
        expect(step(1, entry.task, entry.mode)).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1).seperateParameters))).toEqual(oracle.seperateParameters)
        expect(slotBag(1).seperateParametersEnabled).toBe(oracle.seperateParametersEnabled)
        // One step, labelled with the pair path, whose ops are the copied keys in BLOCK_PARAMETERS order and the pair last (M-s31).
        const done = service.view(keys[1]).done
        expect(done).toHaveLength(1)
        expect(done[0].label).toEqual({ kind: 'field', field: PAIR })
        const paths = done[0].ops.map((op) => (op.op === 'set' ? op.path : op.op))
        const block = (oracle.seperateParameters as unknown as Record<string, Record<string, unknown>>)[entry.task]
        const copied = entry.copies ? BLOCK_PARAMETERS.filter((key) => Object.hasOwn(block, key)).map((key) => sepValuePath(entry.task, key)) : []
        expect(paths).toEqual([...copied, PAIR])
        // The pair op holds both members as setTaskMode wrote them.
        const pair = done[0].ops[done[0].ops.length - 1]
        expect(pair.op === 'set' ? pair.after : null).toEqual({
            had: 'foreign',
            value: { taskModes: (oracle.seperateParameters as unknown as Record<string, unknown>).taskModes, flag: oracle.seperateParametersEnabled },
        })
    })

    test('the same step on the active preset leaves the working settings equal to the oracle', () => {
        const oracle = oracleOf(workingRecord(), 'emotion', 'own', 'working')
        expect(step(0, 'emotion', 'own')).toEqual({ ok: true })
        expect(JSON.parse(plain(dbBag().seperateParameters))).toEqual(oracle.seperateParameters)
        expect(dbBag().seperateParametersEnabled).toBe(oracle.seperateParametersEnabled)
    })

    test('a gone preset is refused and writes nothing', () => {
        const stored = plain(DBState.db)
        expect(service.sessionEdit(presetOwnerKey('no-such-id'), modeStepBuild('memory', 'own')).ok).toBe(false)
        expect(plain(DBState.db)).toBe(stored)
    })
})

describe('S-m3: where the copy comes from and what it never overwrites', () => {
    test('the active preset copies the working values and writes only the working settings (M-s8, M-s18)', () => {
        dbBag().temperature = 5
        dbBag().frequencyPenalty = 0.3
        dbBag().PresensePenalty = 0.4
        dbBag().reasoningEffort = 2
        const slotsBefore = plain(DBState.db.botPresets)
        expect(step(0, 'memory', 'own')).toEqual({ ok: true })
        const block = (dbBag().seperateParameters as Record<string, Record<string, unknown>>).memory
        expect(block).toEqual({ temperature: 5, frequency_penalty: 0.3, presence_penalty: 0.4, reasoning_effort: 2, thinking_tokens: null })
        // A value the working settings do not hold stays absent (no slot fallback for the active preset).
        expect(Object.hasOwn(block, 'top_p')).toBe(false)
        expect(Object.hasOwn(block, 'verbosity')).toBe(false)
        expect(plain(DBState.db.botPresets)).toBe(slotsBefore)
    })

    test('an inactive preset copies its slot with setPreset\'s fallbacks and writes only its slot (M-s8, M-s18)', () => {
        dbBag().temperature = 5
        const stored = JSON.parse(plain(slotBag(1))) as Record<string, unknown>
        const workingBefore = plain(workingRecord())
        const otherSlots = plain([slotBag(0), slotBag(2)])
        expect(step(1, 'memory', 'own')).toEqual({ ok: true })
        const block = (slotBag(1).seperateParameters as Record<string, Record<string, unknown>>).memory
        // The slot's own temperature, not the working 5; top_p, reasoning and verbosity from the constant fallbacks.
        expect(block.temperature).toBe(stored.temperature)
        expect(block.temperature).not.toBe(5)
        expect(block.top_p).toBe(1)
        expect(block.reasoning_effort).toBe(0)
        expect(block.verbosity).toBe(1)
        // A budget of null is copied as null (the op holds it as a foreign null).
        expect(block.thinking_tokens).toBeNull()
        const op = service.view(keys[1]).done[0].ops.find((each) => each.op === 'set' && each.path === sepValuePath('memory', 'thinking_tokens'))
        expect(op?.op === 'set' ? op.after : null).toEqual({ had: 'foreign', value: null })
        expect(plain(workingRecord())).toBe(workingBefore)
        expect(plain([slotBag(0), slotBag(2)])).toBe(otherSlots)
    })

    test('a non-empty block is kept as it is: the step holds the pair op only (M-s9)', () => {
        containerOf(slotBag(1)).memory = { temperature: 3 }
        expect(step(1, 'memory', 'own')).toEqual({ ok: true })
        expect((slotBag(1).seperateParameters as Record<string, unknown>).memory).toEqual({ temperature: 3 })
        expect(service.view(keys[1]).done[0].ops.map((op) => (op.op === 'set' ? op.path : op.op))).toEqual([PAIR])
    })

    test('same never copies and leaves the copied block in place; undo of the own step and a later same keep the copies', () => {
        expect(step(1, 'memory', 'own')).toEqual({ ok: true })
        const copied = plain((slotBag(1).seperateParameters as Record<string, unknown>).memory)
        expect(step(1, 'memory', 'same')).toEqual({ ok: true })
        expect(plain((slotBag(1).seperateParameters as Record<string, unknown>).memory)).toBe(copied)
        const done = service.view(keys[1]).done
        expect(done[1].ops.map((op) => (op.op === 'set' ? op.path : op.op))).toEqual([PAIR])
        expect(slotBag(1).seperateParametersEnabled).toBe(false)
    })
})

describe('S-m4: undo and redo restore exactly', () => {
    test.each(CASE_ROWS)('%s', (_name, entry) => {
        arrangeSlot(1, entry.arrange)
        const expected = JSON.parse(plain(slotBag(1))) as Record<string, unknown>
        entry.undone?.(expected)
        const beforeText = plain(slotBag(1))
        expect(step(1, entry.task, entry.mode)).toEqual({ ok: true })
        const afterText = plain(slotBag(1))
        expect(service.undo(keys[1])).toEqual({ ok: true })
        if (entry.undone === undefined) {
            // Every stored key comes back byte for byte under JSON.stringify.
            expect(plain(slotBag(1))).toBe(beforeText)
        } else {
            expect(JSON.parse(plain(slotBag(1)))).toEqual(expected)
        }
        expect(service.redo(keys[1])).toEqual({ ok: true })
        expect(JSON.parse(plain(slotBag(1)))).toEqual(JSON.parse(afterText))
    })

    test('undo of the active preset\'s step restores the working settings', () => {
        const stored = plain(dbBag().seperateParameters)
        expect(step(0, 'memory', 'own')).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(plain(dbBag().seperateParameters)).toBe(stored)
        expect(dbBag().seperateParametersEnabled).toBe(false)
    })
})

describe('Q7 and S-m16 logic: a click on the shown mode writes and records nothing (M-s32)', () => {
    test('the shown mode is the effective one: an own task with an empty block and an unnormalised taskModes is left alone', () => {
        // The flag is on and taskModes is absent, so every task reads own; the helper would copy into the empty block.
        slotBag(1).seperateParametersEnabled = true
        const stored = plain(DBState.db)
        expect(step(1, 'memory', 'own')).toEqual({ ok: true, unchanged: true })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(0)
    })

    test('a same task clicked on same writes nothing either', () => {
        const stored = plain(DBState.db)
        expect(step(1, 'translate', 'same')).toEqual({ ok: true, unchanged: true })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(0)
    })
})
