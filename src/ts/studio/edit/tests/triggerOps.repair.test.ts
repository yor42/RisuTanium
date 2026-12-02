// The repair remove of an inert trigger row, pure: the builder runs against a live reader over plain lists and its
// drafts, label, span and refusal are read directly. The service, completion and the planner are exercised by
// `triggerOps.repair.svelte.test.ts`.
import { describe, expect, test } from 'vitest'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import type { ObjBuildResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { buildEventDelete, buildUnreadableRemove, triggerRowRef, type RepairOp } from '../triggerOps'
import {
    DAMAGED_THEN_LUA,
    DAMAGED_TWICE,
    EVENT,
    EFFECT_STRING,
    HEADER,
    HEADER_ONLY_DAMAGED,
    LEGACY_NONHEAD,
    LUA_NONHEAD,
    LUA_ROW0_DAMAGED,
    NON_OBJECT_NULL,
    NON_OBJECT_X,
    ONE_DAMAGED,
    V1,
    V1_DAMAGED,
    V1_ROW0_DAMAGED,
    V2_ROW0_DAMAGED,
    X_LUA_DAMAGED,
} from './triggerOpsFixtures.test-helpers'

const reader = (rows: unknown): LiveReader => ({
    field: () => ({ had: false }),
    greetings: () => null,
    fmIndex: () => null,
    objList: (list) => (list !== 'trigger' ? null : rows === undefined || rows === null ? [] : Array.isArray(rows) ? rows : null),
    prop: () => ({ had: false }),
})

function build(op: RepairOp, rows: unknown): ObjBuildResult {
    return op.build('D1', reader(rows))
}

function okOf(op: RepairOp, rows: unknown): Extract<ObjBuildResult, { ok: true }> {
    const result = build(op, rows)
    if (result.ok === false) throw new Error(`refused: ${result.reason} ${String(op.refusal())}`)
    return result
}

// The cell a repair of `rows[index]` lands in: the draft's tag fields and what the op reports.
function cell(rows: unknown[], index: number): { tagged: boolean; span: string | null; deletedId: string | null; nonEntry: boolean } {
    const op = buildUnreadableRemove(index, rows[index])
    const [draft] = okOf(op, rows).drafts
    if (draft.op !== 'objRemove') throw new Error('not a remove')
    return { tagged: draft.deletedId !== undefined, span: draft.span ?? null, deletedId: op.landedDeletedId(), nonEntry: draft.nonEntry === true }
}

describe('RA8: the strict reference', () => {
    test('an index out of range, a moved row and a changed row are changedElsewhere; nothing is built', () => {
        const rows = V1_DAMAGED()
        for (const [index, expected] of [[5, rows[1]], [-1, rows[1]], [1.5, rows[1]], [1, { comment: 'other' }], [0, rows[1]]] as const) {
            const op = buildUnreadableRemove(index, expected)
            expect(build(op, rows)).toEqual({ ok: false, reason: 'precondition' })
            expect(op.refusal()).toBe('changedElsewhere')
        }
    })

    test('a shifted list is never searched: the row is found at its index or refused', () => {
        const rows = [V1('R0'), V1('R1'), 'x']
        const op = buildUnreadableRemove(1, 'x')
        expect(build(op, rows)).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('changedElsewhere')
    })

    test('an editor-readable row is notAllowed', () => {
        const rows = V1_DAMAGED()
        const op = buildUnreadableRemove(0, rows[0])
        expect(build(op, rows)).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('notAllowed')
    })

    test('a list that is not an array is unreadable', () => {
        for (const rows of [{ a: 1 }, 'x', 5, true]) {
            const op = buildUnreadableRemove(0, 'x')
            expect(build(op, rows)).toEqual({ ok: false, reason: 'precondition' })
            expect(op.refusal()).toBe('unreadable')
        }
    })

    test('a row with no JSON form is changedElsewhere (KL1: there is no Remove for it)', () => {
        // Synthetic: the card decoder cannot produce a cyclic value, so this row is built by hand.
        const cyclic: Record<string, unknown> = { comment: 'c' }
        cyclic.self = cyclic
        const op = buildUnreadableRemove(0, cyclic)
        expect(build(op, [cyclic])).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('changedElsewhere')
    })

    test('refusal() is reset by every build and the landed accessors follow the last build', () => {
        const rows = V1_DAMAGED()
        const op = buildUnreadableRemove(1, rows[1])
        okOf(op, rows)
        expect(op.landedSpan()).toBe('v1')
        expect(op.landedDeletedId()).toBe('D1')
        expect(op.landed()).toBeNull()
        build(op, [])
        expect(op.refusal()).toBe('changedElsewhere')
        expect(op.landedSpan()).toBeNull()
        expect(op.landedDeletedId()).toBeNull()
    })
})

describe('RA6: the span of the removed row', () => {
    test('a row that is not an object is removed as a nonEntry, untagged, at every mode and index', () => {
        for (const rows of [NON_OBJECT_X(), NON_OBJECT_NULL(), [V1('R0'), 'x'], [HEADER(), EVENT('E'), 7], LUA_NONHEAD(), LEGACY_NONHEAD(), X_LUA_DAMAGED().slice(0, 2), ['x', V1('R1')]]) {
            const index = rows.findIndex((row) => typeof row !== 'object' || row === null)
            expect(index).toBeGreaterThanOrEqual(0)
            expect(cell(rows, index)).toEqual({ tagged: false, span: null, deletedId: null, nonEntry: true })
        }
    })

    test('V2 mode: row 0 untagged; index 1 or more tagged v2', () => {
        expect(cell(V2_ROW0_DAMAGED(), 0)).toEqual({ tagged: false, span: null, deletedId: null, nonEntry: false })
        expect(cell(EFFECT_STRING(), 2)).toEqual({ tagged: true, span: 'v2', deletedId: 'D1', nonEntry: false })
    })

    test('V1 mode: any index tagged v1, row 0 included', () => {
        expect(cell(V1_DAMAGED(), 1)).toEqual({ tagged: true, span: 'v1', deletedId: 'D1', nonEntry: false })
        expect(cell(V1_ROW0_DAMAGED(), 0)).toEqual({ tagged: true, span: 'v1', deletedId: 'D1', nonEntry: false })
        expect(cell(ONE_DAMAGED(), 0)).toEqual({ tagged: true, span: 'v1', deletedId: 'D1', nonEntry: false })
    })

    test('Lua and legacy mode: every object row is untagged', () => {
        expect(cell(LUA_ROW0_DAMAGED(), 0)).toEqual({ tagged: false, span: null, deletedId: null, nonEntry: false })
        expect(cell(LUA_NONHEAD(), 3)).toEqual({ tagged: false, span: null, deletedId: null, nonEntry: false })
        const legacy = [{ ...LEGACY_NONHEAD()[0] as object }, { comment: 'd' }]
        expect(cell(legacy, 1)).toEqual({ tagged: false, span: null, deletedId: null, nonEntry: false })
    })

    test('F7 control: a list whose row 0 is not an object reads V1, so a damaged object at index 2 is tagged v1', () => {
        expect(cell(X_LUA_DAMAGED(), 2)).toEqual({ tagged: true, span: 'v1', deletedId: 'D1', nonEntry: false })
    })

    test('the label is a delete of one row named by its comment, or unnamed', () => {
        const named = buildUnreadableRemove(1, { comment: 'gone' })
        expect(okOf(named, [V1('R0'), { comment: 'gone' }]).label).toEqual({ kind: 'obj', list: 'trigger', action: 'delete', name: 'gone', count: 1 })
        const unnamed = buildUnreadableRemove(1, 'x')
        expect(okOf(unnamed, NON_OBJECT_X()).label).toEqual({ kind: 'obj', list: 'trigger', action: 'delete', name: null, count: 1 })
    })
})

describe('RA7: the last event', () => {
    test('the only damaged V2 event may be removed, and the list keeps its header', () => {
        const rows = HEADER_ONLY_DAMAGED()
        const op = buildUnreadableRemove(1, rows[1])
        expect(okOf(op, rows).drafts).toEqual([{ op: 'objRemove', list: 'trigger', index: 1, deletedId: 'D1', span: 'v2' }])
    })

    test('the event delete still refuses to leave no event', () => {
        const rows = [HEADER(), EVENT('E1')]
        const op = buildEventDelete([triggerRowRef(rows, 1)!])
        expect(op.build('D', reader(rows))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('notAllowed')
    })
})

describe('T3 exemption: the repair does not gate on the mode', () => {
    test('removing a damaged row 0 that is followed by a Lua row builds (the mode follows the new row 0)', () => {
        const rows = DAMAGED_THEN_LUA()
        expect(okOf(buildUnreadableRemove(0, rows[0]), rows).drafts).toHaveLength(1)
    })

    test('removing index 2 while row 0 stays damaged builds', () => {
        const rows = DAMAGED_TWICE()
        expect(okOf(buildUnreadableRemove(2, rows[2]), rows).drafts).toHaveLength(1)
    })
})
