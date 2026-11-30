// The mode step of a preset's separate parameters through the real planners (`planReplay`, `planRevert`, `applyReplayMove`) on
// real registry paths: the step's shape (`isModeStep`), the undo and redo verdict (any op neither applied nor kept stops the
// step whole, applied and kept ops may mix), the whole move (a landed step moves with every op in step order), and revert's
// pre-decision (a step that cannot be reverted whole is left whole and counted in `modeSkipped`, never in `pairSkipped`).
// Steps are the shape Studio records: the copied value rows of the task in classic row order, then the one pair op.
// Mutants each test kills: M-s10a (verdict removed), M-s10b (no pre-decision), M-s22 (moved ops are the applied ones),
// M-s24 (the stop counted in pairSkipped or in no counter), M-s27 (mixed applied and kept stops), M-s28 (shape is "holds the
// pair op").
import { describe, expect, test } from 'vitest'
import type { JsonValue } from '../../../storage/blockFrame'
import {
    applyReplayMove,
    createModelState,
    emptyRecord,
    fieldValueEquals,
    planReplay,
    planRevert,
    type FieldValue,
    type LiveReader,
    type Op,
    type OwnerRecord,
    type PlanResult,
    type SetPath,
    type Step,
    type StepPlan,
} from '../historyModel'
import { isModeStep, MODE_STEP_VALUE_PATHS } from '../modeStep'
import { characterOwnerKey } from '../ownerPhase'
import { PRESET_706F_PATHS } from './presetPaths.test-helpers'

const PAIR = 'presetSepParamsModes' as const
const COPY_TEMPERATURE = 'presetSepParamMemoryTemperature' as const
const COPY_THINKING_TOKENS = 'presetSepParamMemoryThinkingTokens' as const
const OTHER_ROW = 'presetTemperature' as const

const MODES_SAME = { memory: 'same', emotion: 'same', translate: 'same', otherAx: 'same' }
const MODES_MEMORY_OWN = { ...MODES_SAME, memory: 'own' }

const foreign = (value: JsonValue): FieldValue => ({ had: 'foreign', value })
const num = (value: number): FieldValue => ({ had: true, value })
const ABSENT: FieldValue = { had: false }
const PAIR_BEFORE = foreign({ taskModes: MODES_SAME, flag: false })
const PAIR_AFTER = foreign({ taskModes: MODES_MEMORY_OWN, flag: true })

const setOp = (path: SetPath, before: FieldValue, after: FieldValue): Op => ({ op: 'set', path, before, after })

// What Studio records for "memory set to own, copying into an empty block": the copies in classic order, then the pair.
function memoryOwnStep(id: string): Step {
    return {
        id,
        at: 1,
        label: { kind: 'field', field: PAIR },
        ops: [setOp(COPY_TEMPERATURE, ABSENT, num(50)), setOp(COPY_THINKING_TOKENS, ABSENT, foreign(null)), setOp(PAIR, PAIR_BEFORE, PAIR_AFTER)],
    }
}

// A live owner holding preset fields by path; the plan's writes are applied by `land`.
function createLive(initial: Partial<Record<SetPath, FieldValue>>) {
    const fields = new Map<SetPath, FieldValue>(Object.entries(initial) as [SetPath, FieldValue][])
    const reader: LiveReader = {
        field: (path) => fields.get(path) ?? ABSENT,
        greetings: () => null,
        fmIndex: () => null,
    }
    return {
        reader,
        read: (path: SetPath): FieldValue => fields.get(path) ?? ABSENT,
        set(path: SetPath, value: FieldValue): void {
            fields.set(path, value)
        },
        land(plan: StepPlan): void {
            for (const write of plan.writes) {
                if (write.op === 'set') {
                    if (write.value.had === false) {
                        fields.delete(write.path)
                    } else {
                        fields.set(write.path, write.value)
                    }
                }
            }
        },
    }
}

// The live state right after the step: copies present, the pair as the step left it.
const afterStep = (): Partial<Record<SetPath, FieldValue>> => ({ [COPY_TEMPERATURE]: num(50), [COPY_THINKING_TOKENS]: foreign(null), [PAIR]: PAIR_AFTER })

function recordOf(done: Step[], undone: Step[] = []): OwnerRecord {
    return { ...emptyRecord(characterOwnerKey('c1'), 0), done, undone }
}

function planOf(result: PlanResult): StepPlan {
    if (result.ok === false) {
        throw new Error(`expected a plan, got ${result.reason}`)
    }
    return result
}

describe('mode-step shape (S-m5d, M-s28)', () => {
    test('the value-row table is the 60 task rows of the registry, never the pair and never an overrides row', () => {
        const expected = PRESET_706F_PATHS.filter((path) => path !== PAIR && !path.startsWith('presetSepParamOverrides'))
        expect(expected).toHaveLength(60)
        expect([...MODE_STEP_VALUE_PATHS]).toEqual(expected)
    })

    test('copies then one pair op, or the pair op alone, is a mode step', () => {
        expect(isModeStep(memoryOwnStep('s').ops)).toBe(true)
        expect(isModeStep([setOp(PAIR, PAIR_BEFORE, PAIR_AFTER)])).toBe(true)
    })

    test('a step of any other shape is not: no pair op, two pair ops, another preset row, an overrides row, a non-set op', () => {
        const copy = setOp(COPY_TEMPERATURE, ABSENT, num(50))
        const pair = setOp(PAIR, PAIR_BEFORE, PAIR_AFTER)
        expect(isModeStep([])).toBe(false)
        expect(isModeStep([copy])).toBe(false)
        expect(isModeStep([copy, pair, pair])).toBe(false)
        expect(isModeStep([setOp(OTHER_ROW, num(1), num(2)), pair])).toBe(false)
        expect(isModeStep([setOp('presetSepParamOverridesTemperature', ABSENT, num(1)), pair])).toBe(false)
        expect(isModeStep([copy, pair, { op: 'listSet', index: 0, before: 'a', after: 'b' }])).toBe(false)
    })
})

describe('undo and redo verdict (S-m5, S-m5b, M-s10a, M-s27)', () => {
    test('a mode step lands whole when every op applies', () => {
        const live = createLive(afterStep())
        const plan = planOf(planReplay(recordOf([memoryOwnStep('m')]), 'undo', live.reader))
        expect(plan.writes.map((write) => (write.op === 'set' ? write.path : write.op)).sort()).toEqual([COPY_TEMPERATURE, COPY_THINKING_TOKENS, PAIR].sort())
        expect(plan.ops).toEqual(memoryOwnStep('m').ops)
    })

    test('arms A and B: the pair changed outside, so undo is refused and nothing is planned', () => {
        const outside = foreign({ taskModes: { ...MODES_MEMORY_OWN, emotion: 'own' }, flag: true })
        const live = createLive({ ...afterStep(), [PAIR]: outside })
        expect(planReplay(recordOf([memoryOwnStep('m')]), 'undo', live.reader)).toEqual({ ok: false, reason: 'precondition' })
    })

    test('the redo arm: the pair changed outside after an undo, so redo is refused', () => {
        const live = createLive({ [PAIR]: foreign({ taskModes: { ...MODES_SAME, emotion: 'own' }, flag: true }) })
        expect(planReplay(recordOf([], [memoryOwnStep('m')]), 'redo', live.reader)).toEqual({ ok: false, reason: 'precondition' })
    })

    test('arm D: a copied value edited outside stops the undo, and no copy is deleted and the mode stays (M-s10a)', () => {
        const live = createLive({ ...afterStep(), [COPY_TEMPERATURE]: num(77) })
        expect(planReplay(recordOf([memoryOwnStep('m')]), 'undo', live.reader)).toEqual({ ok: false, reason: 'precondition' })
    })

    test('arm C: another task changed outside after the copies, so the pair does not apply and undo is refused', () => {
        const live = createLive({ ...afterStep(), [PAIR]: foreign({ taskModes: { ...MODES_MEMORY_OWN, emotion: 'own' }, flag: true }) })
        expect(planReplay(recordOf([memoryOwnStep('m')]), 'undo', live.reader).ok).toBe(false)
        expect(live.read(COPY_TEMPERATURE)).toEqual(num(50))
    })

    test('applied and kept ops may mix: copies delete, the pair already holds the before value, and the step lands (M-s27)', () => {
        const live = createLive({ ...afterStep(), [PAIR]: PAIR_BEFORE })
        const plan = planOf(planReplay(recordOf([memoryOwnStep('m')]), 'undo', live.reader))
        expect(plan.writes.map((write) => (write.op === 'set' ? write.path : write.op))).toEqual([COPY_THINKING_TOKENS, COPY_TEMPERATURE])
        expect(plan.already).toBeUndefined()
    })

    test('the moved step holds every op in step order, kept ones included, and its redo sets the mode again (M-s22)', () => {
        const live = createLive({ ...afterStep(), [PAIR]: PAIR_BEFORE })
        const state = createModelState(recordOf([memoryOwnStep('m')]))
        const undone = planOf(planReplay(state.record, 'undo', live.reader))
        live.land(undone)
        const moved = applyReplayMove(state, 'undo', undone, 2, 'v1')
        expect(moved.record.done).toEqual([])
        expect(moved.record.undone[0].ops).toEqual(memoryOwnStep('m').ops)
        // Redo: the copies are written again and the pair is written to its after value.
        const redo = planOf(planReplay(moved.record, 'redo', live.reader))
        expect(redo.writes.map((write) => (write.op === 'set' ? write.path : write.op))).toEqual([COPY_TEMPERATURE, COPY_THINKING_TOKENS, PAIR])
        live.land(redo)
        expect(fieldValueEquals(live.read(PAIR), PAIR_AFTER)).toBe(true)
        // Redo's own move keeps every op too, so an undo of it puts the mode back.
        const back = applyReplayMove(moved, 'redo', redo, 3, 'v1')
        expect(back.record.done[0].ops).toEqual(memoryOwnStep('m').ops)
        const undoAgain = planOf(planReplay(back.record, 'undo', live.reader))
        expect(undoAgain.writes.some((write) => write.op === 'set' && write.path === PAIR && fieldValueEquals(write.value, PAIR_BEFORE))).toBe(true)
    })

    test('the mirror: a mixed redo keeps the pair, the done step holds every op, and its undo sets the mode back', () => {
        // The step was undone, then the pair was set outside to the step's after value; copies are absent.
        const live = createLive({ [PAIR]: PAIR_AFTER })
        const state = createModelState(recordOf([], [memoryOwnStep('m')]))
        const redo = planOf(planReplay(state.record, 'redo', live.reader))
        live.land(redo)
        const moved = applyReplayMove(state, 'redo', redo, 2, 'v1')
        expect(moved.record.done[0].ops).toEqual(memoryOwnStep('m').ops)
        const undo = planOf(planReplay(moved.record, 'undo', live.reader))
        expect(undo.writes.some((write) => write.op === 'set' && write.path === PAIR && fieldValueEquals(write.value, PAIR_BEFORE))).toBe(true)
    })

    test('an unrelated shape replays per op: a step holding the pair op beside another preset row lands partly (M-s28)', () => {
        const mixed: Step = {
            id: 'x',
            at: 1,
            label: { kind: 'field', field: PAIR },
            ops: [setOp(OTHER_ROW, num(1), num(2)), setOp(COPY_TEMPERATURE, ABSENT, num(50)), setOp(PAIR, PAIR_BEFORE, PAIR_AFTER)],
        }
        const live = createLive({ [OTHER_ROW]: num(2), [COPY_TEMPERATURE]: num(77), [PAIR]: PAIR_AFTER })
        const plan = planOf(planReplay(recordOf([mixed]), 'undo', live.reader))
        expect(plan.writes.map((write) => (write.op === 'set' ? write.path : write.op))).toEqual([PAIR, OTHER_ROW])
        expect(plan.skipped).toBe(1)
    })
})

describe('revert pre-decision (S-m5 revert arms, S-m5 (d), M-s10b, M-s24)', () => {
    const anchor = (): Step => ({ id: 'a0', at: 0, label: { kind: 'field', field: OTHER_ROW }, ops: [setOp(OTHER_ROW, num(1), num(2))] })
    const edit = (id: string, before: number, after: number): Step => ({ id, at: 2, label: { kind: 'field', field: OTHER_ROW }, ops: [setOp(OTHER_ROW, num(before), num(after))] })

    test('with nothing else in the range the revert is refused precondition', () => {
        const live = createLive({ ...afterStep(), [PAIR]: foreign({ taskModes: { ...MODES_MEMORY_OWN, emotion: 'own' }, flag: true }), [OTHER_ROW]: num(2) })
        expect(planRevert(recordOf([anchor(), memoryOwnStep('m')]), 'a0', live.reader)).toEqual({ ok: false, reason: 'precondition' })
    })

    test('a later edit of another row reverts, the mode step is left whole, and modeSkipped is 1, never pairSkipped (M-s24)', () => {
        const outside = foreign({ taskModes: { ...MODES_MEMORY_OWN, emotion: 'own' }, flag: true })
        const live = createLive({ ...afterStep(), [PAIR]: outside, [OTHER_ROW]: num(3) })
        const plan = planOf(planRevert(recordOf([anchor(), memoryOwnStep('m'), edit('e', 2, 3)]), 'a0', live.reader))
        expect(plan.modeSkipped).toBe(1)
        expect(plan.pairSkipped).toBeUndefined()
        expect(plan.skipped).toBe(3)
        expect(plan.writes).toEqual([{ op: 'set', path: OTHER_ROW, value: num(2) }])
    })

    test('arm D: with a copy edited outside the revert leaves the whole step: no copy deleted, the mode unchanged (M-s10b)', () => {
        const live = createLive({ ...afterStep(), [COPY_TEMPERATURE]: num(77), [OTHER_ROW]: num(3) })
        const plan = planOf(planRevert(recordOf([anchor(), memoryOwnStep('m'), edit('e', 2, 3)]), 'a0', live.reader))
        expect(plan.modeSkipped).toBe(1)
        expect(plan.writes).toEqual([{ op: 'set', path: OTHER_ROW, value: num(2) }])
    })

    test('a mode step that can be reverted whole is reverted with its other steps and counts no skip', () => {
        const live = createLive({ ...afterStep(), [OTHER_ROW]: num(3) })
        const plan = planOf(planRevert(recordOf([anchor(), memoryOwnStep('m'), edit('e', 2, 3)]), 'a0', live.reader))
        expect(plan.modeSkipped).toBeUndefined()
        expect(plan.writes.map((write) => (write.op === 'set' ? write.path : write.op)).sort()).toEqual([COPY_TEMPERATURE, COPY_THINKING_TOKENS, OTHER_ROW, PAIR].sort())
    })

    test('an op already in place does not stop the step: a pair already at its before value reverts the copies', () => {
        const live = createLive({ ...afterStep(), [PAIR]: PAIR_BEFORE })
        const plan = planOf(planRevert(recordOf([anchor(), memoryOwnStep('m')]), 'a0', live.reader))
        expect(plan.modeSkipped).toBeUndefined()
        expect(plan.writes.map((write) => (write.op === 'set' ? write.path : write.op)).sort()).toEqual([COPY_TEMPERATURE, COPY_THINKING_TOKENS])
    })

    test('a revert whose other steps cancel is net nothing and still carries modeSkipped (M-f4 model arm)', () => {
        const outside = foreign({ taskModes: { ...MODES_MEMORY_OWN, emotion: 'own' }, flag: true })
        const live = createLive({ ...afterStep(), [PAIR]: outside, [OTHER_ROW]: num(2) })
        // Two edits that undo each other: reverting both ends where it started.
        const result = planRevert(recordOf([anchor(), memoryOwnStep('m'), edit('e1', 2, 5), edit('e2', 5, 2)]), 'a0', live.reader)
        expect(result).toEqual({ ok: false, reason: 'unchanged', modeSkipped: 1 })
    })

    test('the stop is not a first-message stop: a step that is not a mode step never counts in modeSkipped', () => {
        const mixed: Step = {
            id: 'x',
            at: 1,
            label: { kind: 'field', field: PAIR },
            ops: [setOp(OTHER_ROW, num(1), num(2)), setOp(PAIR, PAIR_BEFORE, PAIR_AFTER)],
        }
        const live = createLive({ [OTHER_ROW]: num(9), [PAIR]: PAIR_AFTER })
        const plan = planOf(planRevert(recordOf([anchor(), mixed]), 'a0', live.reader))
        expect(plan.modeSkipped).toBeUndefined()
        expect(plan.writes.map((write) => (write.op === 'set' ? write.path : write.op))).toEqual([PAIR])
    })
})
