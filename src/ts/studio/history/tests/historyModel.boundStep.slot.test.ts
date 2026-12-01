// A step that changed the first message together with the alternate first messages stops whole when the main text changed
// outside, also when the main text sits on the fix row (the restore slot of the first message). The registry is mocked to
// hold the fix row, so the test runs the same on the base and after: on the base `boundGroupOf` finds no literal `set
// firstMessage` in a revert or restore step that names the slot, and the undo applies partially instead of stopping.
// Every fixture is built as the producers build it (`commitStep` with `deriveRestoreWrites`, revert and restore steps
// through their planners). The live double resolves a path through `propertyOf`, as the owner does.
import { describe, expect, test, vi } from 'vitest'

vi.mock('../fieldRegistry', async (importOriginal) => {
    const original = await importOriginal<typeof import('../fieldRegistry')>()
    return {
        ...original,
        FIELD_SPECS: {
            ...original.FIELD_SPECS,
            firstMessageFix: { value: 'text', holders: ['character'], absent: 'delete', editWhenAbsent: true, property: 'firstMessage', keepForeign: true },
        },
        FIELD_PRESENTATION: {
            ...original.FIELD_PRESENTATION,
            firstMessageFix: original.FIELD_PRESENTATION.firstMessage,
        },
    }
})

import {
    applyReplayMove,
    commitStep,
    createModelState,
    deriveRestoreWrites,
    emptyRecord,
    planReplay,
    planRestorePoint,
    planRevert,
    type FieldValue,
    type LiveReader,
    type ModelState,
    type Op,
    type PlanResult,
    type RestorePath,
    type SetPath,
    type StepLabel,
    type StepPlan,
    type WriteOp,
} from '../historyModel'
import { characterOwnerKey } from '../ownerPhase'
import { propertyOf, restoreSlotOf } from '../fieldAccess'
import { FM_FIX_NAME, asPath } from './greetingFix.records.test-helpers'

interface LiveState {
    desc?: string
    firstMessage?: string
    list: string[]
}

const stringOf = (value: FieldValue): string | undefined => (value.had && typeof value.value === 'string' ? value.value : undefined)

function createLive(init: Partial<LiveState>) {
    const state: LiveState = { list: [], ...init }
    const reader: LiveReader = {
        field(path) {
            const value = propertyOf(path) === 'desc' ? state.desc : propertyOf(path) === 'firstMessage' ? state.firstMessage : undefined
            return value === undefined ? { had: false } : { had: true, value }
        },
        greetings: () => state.list,
        fmIndex: () => null,
        assetRows: () => null,
    }
    function apply(writes: readonly WriteOp[]): void {
        for (const write of writes) {
            if (write.op === 'set') {
                if (propertyOf(write.path) === 'desc') state.desc = stringOf(write.value)
                else if (propertyOf(write.path) === 'firstMessage') state.firstMessage = stringOf(write.value)
            } else if (write.op === 'listSet') {
                state.list[write.index] = write.value
            }
        }
    }
    return { state, reader, apply }
}

type Live = ReturnType<typeof createLive>

function landOp(state: LiveState, op: Op): void {
    if (op.op === 'set') {
        if (propertyOf(op.path) === 'desc') state.desc = stringOf(op.after)
        else if (propertyOf(op.path) === 'firstMessage') state.firstMessage = stringOf(op.after)
    } else if (op.op === 'listSet') {
        state.list[op.index] = op.after
    }
}

const text = (value: string): FieldValue => ({ had: true, value })
const setPath = (path: SetPath, before: string, after: string): Op => ({ op: 'set', path, before: text(before), after: text(after) })
const listSet = (index: number, before: string, after: string): Op => ({ op: 'listSet', index, before, after })
const FIRST_MESSAGE_LABEL: StepLabel = { kind: 'field', field: asPath('firstMessage') }
const DESC_LABEL: StepLabel = { kind: 'field', field: asPath('desc') }
const PAIR_SPLIT = { ok: false, reason: 'pairSplit' } as const

class Chain {
    state: ModelState = createModelState(emptyRecord(characterOwnerKey('c1'), 0))
    private counter = 0

    constructor(readonly live: Live) {}

    get record() {
        return this.state.record
    }

    land(label: StepLabel, ops: Op[]): string {
        const restoreWrites = deriveRestoreWrites(ops, this.live.state.list)
        for (const op of ops) landOp(this.live.state, op)
        this.counter += 1
        const id = `s${this.counter}`
        this.state = commitStep(this.state, { id, at: this.counter * 10_000, visitId: 'v1', label, ops, restoreWrites, coalesceKey: null, replacesRestore: true })
        return id
    }

    private landPlan(plan: StepPlan): void {
        this.live.apply(plan.writes)
        this.counter += 1
        this.state = commitStep(this.state, {
            id: `s${this.counter}`,
            at: this.counter * 10_000,
            visitId: 'v1',
            label: plan.label,
            ops: plan.ops,
            restoreWrites: plan.restoreWrites,
            coalesceKey: null,
            replacesRestore: false,
            deletedRemove: plan.deletedRemove,
            liveListHash: plan.liveListHash,
            afterListHash: plan.afterListHash,
        })
    }

    undo(): PlanResult {
        return planReplay(this.record, 'undo', this.live.reader)
    }

    redoAndLand(): PlanResult {
        const plan = planReplay(this.record, 'redo', this.live.reader)
        if (plan.ok) {
            this.live.apply(plan.writes)
            this.state = applyReplayMove(this.state, 'redo', plan, 100_000, 'v1')
        }
        return plan
    }

    revert(toStepId: string): PlanResult {
        const plan = planRevert(this.record, toStepId, this.live.reader)
        if (plan.ok) this.landPlan(plan)
        return plan
    }

    restore(): PlanResult {
        const plan = planRestorePoint(this.record.restore, this.live.reader, new Set<RestorePath>())
        if (plan.ok) this.landPlan(plan)
        return plan
    }
}

// The edit path a form uses for the first message: the restore slot of the base row. Under the mocked registry it is the
// fix row on the base build and after.
const MAIN = restoreSlotOf(asPath('firstMessage'))

function swapped(): { live: Live; chain: Chain; anchor: string } {
    const live = createLive({ desc: 'd0', firstMessage: 'M', list: ['A', 'G', 'C'] })
    const chain = new Chain(live)
    const anchor = chain.land(DESC_LABEL, [setPath(asPath('desc'), 'd0', 'd1')])
    chain.land(FIRST_MESSAGE_LABEL, [setPath(MAIN, 'M', 'G'), listSet(1, 'G', 'M')])
    return { live, chain, anchor }
}

describe('R3: a step that nets a swap through the first message slot stops whole when the main text changed outside', () => {
    test('the registry mock holds the fix row, so the main path resolves to it', () => {
        expect(MAIN).toBe(FM_FIX_NAME)
    })

    test('the undo of a revert that nets a swap', () => {
        const { live, chain, anchor } = swapped()
        expect(chain.revert(anchor).ok).toBe(true)
        const top = chain.record.done[chain.record.done.length - 1]
        expect(top.ops.filter((op) => op.op === 'set').map((op) => (op as { path: string }).path)).toContain(MAIN)
        live.state.firstMessage = 'Z'
        expect(chain.undo()).toEqual(PAIR_SPLIT)
    })

    test('the undo of a restore of a swap', () => {
        const live = createLive({ desc: 'd0', firstMessage: 'M', list: ['A', 'G', 'C'] })
        const chain = new Chain(live)
        chain.land(FIRST_MESSAGE_LABEL, [setPath(MAIN, 'M', 'G'), listSet(1, 'G', 'M')])
        expect(chain.restore().ok).toBe(true)
        live.state.firstMessage = 'Z'
        expect(chain.undo()).toEqual(PAIR_SPLIT)
    })

    test('the revert of a swap, nothing moved: both halves apply', () => {
        const { live, chain, anchor } = swapped()
        expect(chain.revert(anchor).ok).toBe(true)
        expect(live.state.firstMessage).toBe('M')
        expect(live.state.list).toEqual(['A', 'G', 'C'])
        expect(chain.undo().ok).toBe(true)
    })
})
