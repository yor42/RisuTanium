// The whole-row builders an Iris script proposal uses, pure: each builder runs against a live reader over plain lists
// and its result (label, drafts, refusal kind) is read directly.
import { describe, expect, test } from 'vitest'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import type { ObjDraft } from 'src/ts/studio/history/objectListOps'
import type { ObjBuildResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { v2EventTemplate } from '../triggerTemplates'
import { buildLuaListRowDelete, buildRowAppend, buildRowReplace, triggerRowRef, type TriggerOp, type TriggerRowRef } from '../triggerOps'
import { EVENT, HEADER, LUA_ROW, V1, type Row } from './triggerOpsFixtures.test-helpers'

const reader = (rows: unknown): LiveReader => ({
    field: () => ({ had: false }),
    greetings: () => null,
    fmIndex: () => null,
    objList: (list) => (list !== 'trigger' ? null : Array.isArray(rows) ? rows : null),
    prop: () => ({ had: false }),
})

function ref(rows: readonly unknown[], index: number): TriggerRowRef {
    const found = triggerRowRef(rows, index)
    if (found === null) throw new Error(`no ref for row ${index}`)
    return found
}

const run = (op: TriggerOp, rows: unknown): ObjBuildResult => op.build('D1', reader(rows))
const drafts = (op: TriggerOp, rows: unknown): ObjDraft[] => {
    const result = run(op, rows)
    if (result.ok === false) throw new Error(`refused: ${result.reason} ${String(op.refusal())}`)
    return result.drafts
}

const V2 = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2')]
const LUA = (): Row[] => [LUA_ROW(), V1('R1'), V1('R2')]

describe('buildRowReplace', () => {
    test('T14 writes one objSet per changed field and none for a field the row already holds', () => {
        const rows = V2()
        const op = buildRowReplace(ref(rows, 1), { comment: 'E1', type: 'input', effect: [] }, 'v2')
        expect(drafts(op, rows).map((draft) => (draft.op === 'objSet' ? draft.field : draft.op))).toEqual(['type'])
        expect(buildRowReplace(ref(rows, 1), { comment: 'E1' }, 'v2').build('D', reader(rows))).toEqual({ ok: false, reason: 'unchanged' })
    })

    test('T14 a V1 replace that makes row 0 start with Lua refuses modeWouldChange', () => {
        const rows = [V1('R0'), V1('R1')]
        const op = buildRowReplace(ref(rows, 0), { effect: [{ type: 'triggerlua', code: '' }] }, 'v1')
        expect(run(op, rows).ok).toBe(false)
        expect(op.refusal()).toBe('modeWouldChange')
    })

    test('T14 a stale ref refuses changedElsewhere and index 0 of a V2 or Lua list refuses notAllowed', () => {
        const rows = V2()
        const taken = ref(rows, 1)
        const moved = [rows[0], EVENT('other'), rows[1], rows[2]]
        const stale = buildRowReplace(taken, { comment: 'N' }, 'v2')
        expect(run(stale, moved).ok).toBe(false)
        expect(stale.refusal()).toBe('changedElsewhere')
        const zero = buildRowReplace({ index: 0, anchor: 1 }, { comment: 'N' }, 'v2')
        expect(run(zero, rows).ok).toBe(false)
        expect(zero.refusal()).toBe('notAllowed')
        const lua = LUA()
        const luaZero = buildRowReplace({ index: 0, anchor: 1 }, { comment: 'N' }, 'lua')
        expect(run(luaZero, lua).ok).toBe(false)
        expect(luaZero.refusal()).toBe('notAllowed')
    })

    test('T14 a replace offered for another mode than the list holds refuses', () => {
        const rows = V2()
        const op = buildRowReplace(ref(rows, 1), { comment: 'N' }, 'v1')
        expect(run(op, rows).ok).toBe(false)
        expect(op.refusal()).toBe('changedElsewhere')
    })
})

describe('buildRowAppend', () => {
    test('T14 inserts at the end as an add and refuses a value with no plain form', () => {
        const rows = V2()
        const result = run(buildRowAppend(v2EventTemplate(), 'v2'), rows)
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.label).toMatchObject({ list: 'trigger', action: 'add' })
            expect(result.drafts).toMatchObject([{ op: 'objInsert', index: 3 }])
        }
        const bad = buildRowAppend(10n, 'v2')
        expect(run(bad, rows).ok).toBe(false)
        expect(bad.refusal()).toBe('unreadable')
        const nonObject = buildRowAppend(null, 'v2')
        expect(run(nonObject, rows).ok).toBe(false)
        expect(nonObject.refusal()).toBe('unreadable')
    })

    test('T14 an empty V1 list takes a first row, since the card\'s own deletes may have emptied it', () => {
        const op = buildRowAppend(V1('R1'), 'v1')
        expect(drafts(op, [])).toEqual([{ op: 'objInsert', list: 'trigger', index: 0, entry: V1('R1') }])
    })

    test('T14 an add is one untagged insert and cannot change the mode', () => {
        const rows = [V1('R0')]
        const op = buildRowAppend(V1('R1'), 'v1')
        expect(drafts(op, rows)).toEqual([{ op: 'objInsert', list: 'trigger', index: 1, entry: V1('R1') }])
        const lua = buildRowAppend({ ...V1('R1') }, 'v1')
        expect(run(lua, LUA()).ok).toBe(false)
        expect(lua.refusal()).toBe('changedElsewhere')
    })
})

describe('buildLuaListRowDelete', () => {
    test('T14 deletes one row untagged, refuses row 0 and a list that is not Lua', () => {
        const rows = LUA()
        const out = drafts(buildLuaListRowDelete(ref(rows, 1)), rows)
        expect(out).toEqual([{ op: 'objRemove', list: 'trigger', index: 1 }])
        expect(Object.hasOwn(out[0], 'deletedId')).toBe(false)
        expect(Object.hasOwn(out[0], 'span')).toBe(false)
        const zero = buildLuaListRowDelete({ index: 0, anchor: 1 })
        expect(run(zero, rows).ok).toBe(false)
        expect(zero.refusal()).toBe('notAllowed')
        const v2 = V2()
        const wrong = buildLuaListRowDelete(ref(v2, 1))
        expect(run(wrong, v2).ok).toBe(false)
        expect(wrong.refusal()).toBe('changedElsewhere')
    })
})
