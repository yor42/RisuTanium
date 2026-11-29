// The trigger step builders, pure: each builder runs against a live reader over plain lists and its result (label,
// drafts, refusal kind) is read directly. The history service, completion and the planner are exercised by the
// `.service`, `.module` and `.restore` files of this suite.
import { describe, expect, test } from 'vitest'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import { parseObjLabel, type ObjDraft } from 'src/ts/studio/history/objectListOps'
import type { ObjBuildResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { modeTemplate, v1RowTemplate, v2EventTemplate } from '../triggerTemplates'
import {
    buildEventAdd,
    buildEventDelete,
    buildEventEffects,
    buildEventMove,
    buildEventPaste,
    buildEventRename,
    buildEventType,
    buildImport,
    buildLuaEdit,
    buildLuaPopupClose,
    buildModeSwitch,
    buildV1Array,
    buildV1Field,
    buildV1RowAdd,
    buildV1RowDelete,
    buildV1RowMove,
    switchOfferOf,
    triggerListFingerprint,
    triggerLuaKey,
    triggerRowRef,
    type TriggerOp,
    type TriggerRowRef,
} from '../triggerOps'
import { EVENT, HEADER, LUA_ROW, NO_EFFECT, NON_OBJECT_NULL, NON_OBJECT_X, V1, type Row } from './triggerOpsFixtures.test-helpers'

// An absent list reads empty and a non-array reads as no list, as the holder reader does.
const reader = (rows: unknown): LiveReader => ({
    field: () => ({ had: false }),
    greetings: () => null,
    fmIndex: () => null,
    objList: (list) => (list !== 'trigger' ? null : rows === undefined || rows === null ? [] : Array.isArray(rows) ? rows : null),
    prop: () => ({ had: false }),
})
const V2 = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]

function ref(rows: readonly unknown[], index: number): TriggerRowRef {
    const found = triggerRowRef(rows, index)
    if (found === null) throw new Error(`no ref for row ${index}`)
    return found
}

function built(op: TriggerOp, rows: unknown, id = 'D1'): Extract<ObjBuildResult, { ok: true }> {
    const result = op.build(id, reader(rows))
    if (result.ok === false) throw new Error(`refused: ${result.reason} ${String(op.refusal())}`)
    return result
}

const drafts = (op: TriggerOp, rows: unknown): ObjDraft[] => built(op, rows).drafts

describe('TS15-5: the empty offer', () => {
    test('V1 on an empty or absent list is unchanged and writes nothing', () => {
        for (const rows of [[], undefined, null]) {
            const op = buildModeSwitch('v1', { kind: 'empty' })
            expect(op.build('D', reader(rows))).toEqual({ ok: false, reason: 'unchanged' })
            expect(op.refusal()).toBeNull()
        }
    })

    test('V2 and Lua on an empty list insert the template rows untagged', () => {
        for (const mode of ['v2', 'lua'] as const) {
            const op = buildModeSwitch(mode, { kind: 'empty' })
            const result = built(op, [])
            expect(result.drafts).toEqual(modeTemplate(mode).map((entry, index) => ({ op: 'objInsert', list: 'trigger', index, entry })))
            expect(result.label).toStrictEqual({ kind: 'obj', list: 'trigger', action: 'replace', name: mode, count: 0 })
            expect(op.landedDeletedId()).toBeNull()
        }
    })

    test('a list that is no longer empty is changed elsewhere', () => {
        const op = buildModeSwitch('v2', { kind: 'empty' })
        expect(op.build('D', reader([V1('x')]))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('changedElsewhere')
    })
})

describe('TS15-P1: rows the seam cannot hold', () => {
    test.each([['a string row', NON_OBJECT_X], ['a null row', NON_OBJECT_NULL]])('%s gives no offer, and a hand-made one is refused unreadable', (_name, make) => {
        const rows = make()
        expect(switchOfferOf(rows)).toBeNull()
        const op = buildModeSwitch('v2', { kind: 'list', fingerprint: triggerListFingerprint(rows), count: rows.length })
        expect(op.build('D', reader(rows))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('unreadable')
    })

    test('a plain row without effect gives an offer', () => {
        expect(switchOfferOf(NO_EFFECT())).toMatchObject({ kind: 'list', count: 1 })
        expect(switchOfferOf([])).toEqual({ kind: 'empty' })
    })
})

describe('the mode switch on a list', () => {
    test('removes every row highest first under the build id with span list, then inserts untagged', () => {
        const rows = V2().slice(0, 3)
        const offer = switchOfferOf(rows)
        if (offer === null) throw new Error('no offer')
        const op = buildModeSwitch('lua', offer)
        const result = built(op, rows, 'DX')
        expect(result.drafts).toEqual([
            { op: 'objRemove', list: 'trigger', index: 2, deletedId: 'DX', span: 'list' },
            { op: 'objRemove', list: 'trigger', index: 1, deletedId: 'DX', span: 'list' },
            { op: 'objRemove', list: 'trigger', index: 0, deletedId: 'DX', span: 'list' },
            { op: 'objInsert', list: 'trigger', index: 0, entry: modeTemplate('lua')[0] },
        ])
        expect(result.label).toStrictEqual({ kind: 'obj', list: 'trigger', action: 'replace', name: 'lua', count: 3 })
        expect(op.landedDeletedId()).toBe('DX')
        expect(op.landed()).toBeNull()
    })

    test('a list changed since the offer is changed elsewhere', () => {
        const rows = V2()
        const offer = switchOfferOf(rows)
        if (offer === null) throw new Error('no offer')
        const op = buildModeSwitch('lua', offer)
        const changed = V2()
        changed[1].comment = 'other'
        expect(op.build('D', reader(changed))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('changedElsewhere')
    })
})

describe('TS16-1: no V2 builder names index 0', () => {
    const rows = V2()
    const zero = ref(rows, 0)
    const one = ref(rows, 1)
    const cells: [string, TriggerOp][] = [
        ['delete', buildEventDelete([zero])],
        ['delete with a valid row', buildEventDelete([zero, one])],
        ['move from 0', buildEventMove(zero, 1)],
        ['move to 0', buildEventMove(one, 0)],
        ['paste before 0', buildEventPaste(zero, [v2EventTemplate()])],
        ['rename', buildEventRename(zero, 'Z')],
        ['type', buildEventType(zero, 'start')],
        ['effects', buildEventEffects(zero, [])],
    ]
    test.each(cells)('%s is notAllowed and builds no drafts', (_name, op) => {
        expect(op.build('D', reader(rows))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('notAllowed')
    })
})

describe('TS-B1: the last event and duplicate refs', () => {
    test('a delete that would leave no event is notAllowed', () => {
        const single = [HEADER(), EVENT('E1')]
        const op = buildEventDelete([ref(single, 1)])
        expect(op.build('D', reader(single)).ok).toBe(false)
        expect(op.refusal()).toBe('notAllowed')
        const two = [HEADER(), EVENT('E1'), EVENT('E2')]
        const all = buildEventDelete([ref(two, 1), ref(two, 2)])
        expect(all.build('D', reader(two)).ok).toBe(false)
        expect(all.refusal()).toBe('notAllowed')
    })

    test('the same ref twice is notAllowed, while one ref on that list builds one remove', () => {
        const rows = V2()
        const r1 = ref(rows, 1)
        const twice = buildEventDelete([r1, r1])
        expect(twice.build('D', reader(rows)).ok).toBe(false)
        expect(twice.refusal()).toBe('notAllowed')
        const once = buildEventDelete([r1])
        expect(drafts(once, rows)).toEqual([{ op: 'objRemove', list: 'trigger', index: 1, deletedId: 'D1', span: 'v2' }])
        expect(once.landedDeletedId()).toBe('D1')
    })

    test('a multi delete removes highest first under one deleted id', () => {
        const rows = V2()
        const op = buildEventDelete([ref(rows, 1), ref(rows, 2)])
        expect(drafts(op, rows)).toEqual([
            { op: 'objRemove', list: 'trigger', index: 2, deletedId: 'D1', span: 'v2' },
            { op: 'objRemove', list: 'trigger', index: 1, deletedId: 'D1', span: 'v2' },
        ])
    })

    test('a V1 delete may take the last row', () => {
        const rows = [V1('only')]
        const op = buildV1RowDelete(ref(rows, 0))
        expect(drafts(op, rows)).toEqual([{ op: 'objRemove', list: 'trigger', index: 0, deletedId: 'D1', span: 'v1' }])
    })
})

describe('strict row refs (MC-5450)', () => {
    test('a ref whose anchor changed, or whose index moved, is changed elsewhere and nothing is searched', () => {
        const rows = V2()
        const r2 = ref(rows, 2)
        const edited = V2()
        edited[2].comment = 'renamed outside'
        const op = buildEventType(r2, 'start')
        expect(op.build('D', reader(edited)).ok).toBe(false)
        expect(op.refusal()).toBe('changedElsewhere')
        const shifted = [HEADER(), EVENT('E0'), ...V2().slice(1)]
        const moved = buildEventType(r2, 'start')
        expect(moved.build('D', reader(shifted)).ok).toBe(false)
        expect(moved.refusal()).toBe('changedElsewhere')
        const gone = buildEventType(ref(V2(), 3), 'start')
        expect(gone.build('D', reader(V2().slice(0, 2))).ok).toBe(false)
        expect(gone.refusal()).toBe('changedElsewhere')
    })

    test('triggerRowRef is null out of range, for a non-object row and for a row without a JSON form', () => {
        expect(triggerRowRef([HEADER()], 1)).toBeNull()
        expect(triggerRowRef([HEADER()], -1)).toBeNull()
        expect(triggerRowRef(NON_OBJECT_X(), 1)).toBeNull()
        expect(triggerRowRef(NON_OBJECT_NULL(), 1)).toBeNull()
        expect(triggerRowRef([{ big: 1n }], 0)).toBeNull()
        expect(triggerRowRef(V2(), 1)).toMatchObject({ index: 1 })
    })
})

describe('TS-B3: pasted and imported rows keep their key order', () => {
    const unsorted = [{ type: 'manual', effect: [], zeta: 1, comment: 'u', alpha: { b: 1, a: 2 }, conditions: [] }]
    // The classic export writes the rows after the header as `JSON.stringify(rows, null, 2)`.
    const exported = JSON.stringify(unsorted, null, 2)

    test('paste', () => {
        const rows = V2()
        const result = drafts(buildEventPaste(ref(rows, 1), JSON.parse(exported)), rows)
        expect(result).toHaveLength(1)
        expect(JSON.stringify((result[0] as { entry: object }).entry)).toBe(JSON.stringify(unsorted[0]))
    })

    test('import', () => {
        const rows = V2()
        const result = drafts(buildImport(JSON.parse(exported), ref(rows, 0).anchor), rows)
        expect(result).toEqual([{ op: 'objInsert', list: 'trigger', index: 4, entry: unsorted[0] }])
        expect(JSON.stringify((result[0] as { entry: object }).entry)).toBe(JSON.stringify(unsorted[0]))
    })

    test('import and paste insert at the list end and above the row, one untagged insert per row', () => {
        const rows = V2()
        const copies = [EVENT('c1'), EVENT('c2')]
        expect(drafts(buildEventPaste(ref(rows, 2), copies), rows).map((d) => (d as { index: number }).index)).toEqual([2, 3])
        expect(drafts(buildImport(copies, ref(rows, 0).anchor), rows).map((d) => (d as { index: number }).index)).toEqual([4, 5])
    })
})

describe('TS-B6: labels and the refusal reset', () => {
    const rows = V2()
    const r1 = ref(rows, 1)
    const v1 = [V1('R0'), V1('R1')]
    const v1Ref = ref(v1, 1)
    const lua = [LUA_ROW()]
    const base = { kind: 'obj', list: 'trigger' } as const
    const cells: [string, TriggerOp, unknown, Record<string, unknown>][] = [
        ['lua edit', buildLuaEdit('x', 'k'), lua, { action: 'edit', name: null, field: 'lua' }],
        ['lua popup close', buildLuaPopupClose({ anchor: triggerRowRef(lua, 0)?.anchor ?? -1, effects: [{ type: 'triggerlua', code: '' }], code: '' }, 'x', 'k'), lua, { action: 'edit', name: null, field: 'lua' }],
        ['import', buildImport([EVENT('i')], ref(rows, 0).anchor), rows, { action: 'import', name: null, count: 1 }],
        ['event add', buildEventAdd(), rows, { action: 'add', name: null }],
        ['event delete', buildEventDelete([r1]), rows, { action: 'delete', name: 'E1', count: 1 }],
        ['event delete several', buildEventDelete([r1, ref(rows, 2)]), rows, { action: 'delete', name: null, count: 2 }],
        ['event move', buildEventMove(r1, 2), rows, { action: 'move', name: 'E1' }],
        ['event paste', buildEventPaste(r1, [EVENT('c')]), rows, { action: 'duplicate', name: null, count: 1 }],
        ['event rename', buildEventRename(r1, 'N'), rows, { action: 'edit', name: 'N', field: 'comment' }],
        ['event type', buildEventType(r1, 'start'), rows, { action: 'edit', name: 'E1', field: 'type' }],
        ['event effects', buildEventEffects(r1, [{ type: 'v2ConsoleLog', sourceType: 'value', source: '', indent: 0 }]), rows, { action: 'edit', name: 'E1', field: 'effect' }],
        ['v1 add', buildV1RowAdd(), v1, { action: 'add', name: null }],
        ['v1 delete', buildV1RowDelete(v1Ref), v1, { action: 'delete', name: 'R1', count: 1 }],
        ['v1 move', buildV1RowMove(v1Ref, 0), v1, { action: 'move', name: 'R1' }],
        ['v1 type', buildV1Field(v1Ref, 'type', 'manual'), v1, { action: 'edit', name: 'R1', field: 'type' }],
        ['v1 comment', buildV1Field(v1Ref, 'comment', 'Q'), v1, { action: 'edit', name: 'Q', field: 'comment' }],
        ['v1 conditions', buildV1Array(v1Ref, 'conditions', [{ type: 'value', value: '', operator: 'true', var: '' }]), v1, { action: 'edit', name: 'R1', field: 'conditions' }],
        ['v1 effect', buildV1Array(v1Ref, 'effect', []), v1, { action: 'edit', name: 'R1', field: 'effect' }],
    ]

    test.each(cells)('%s', (_name, op, list, expected) => {
        const result = built(op, list)
        expect(result.label).toStrictEqual({ ...base, ...expected })
        expect(parseObjLabel(result.label as unknown as Record<string, unknown>)).toEqual(result.label)
        expect(op.refusal()).toBeNull()
    })

    test('the switch labels carry the new mode and the rows removed', () => {
        const offer = switchOfferOf(rows)
        if (offer === null) throw new Error('no offer')
        const label = built(buildModeSwitch('v2', offer), rows).label
        expect(label).toStrictEqual({ ...base, action: 'replace', name: 'v2', count: 4 })
        expect(parseObjLabel(label as unknown as Record<string, unknown>)).toEqual(label)
    })

    test('refusal() is reset by every build', () => {
        const op = buildEventAdd()
        expect(op.build('D', reader('broken'))).toEqual({ ok: false, reason: 'precondition' })
        expect(op.refusal()).toBe('unreadable')
        expect(op.build('D', reader(rows)).ok).toBe(true)
        expect(op.refusal()).toBeNull()
        expect(op.landed()).toBe(4)
        expect(op.build('D', reader('broken')).ok).toBe(false)
        expect(op.landed()).toBeNull()
    })

    test('an unchanged result clears a refusal', () => {
        const op = buildLuaPopupClose({ anchor: 1, effects: [], code: 'a' }, 'a', 'k')
        expect(op.build('D', reader('broken'))).toEqual({ ok: false, reason: 'unchanged' })
        expect(op.refusal()).toBeNull()
    })
})

describe('landed()', () => {
    test('the index of the step: first inserted row for add, paste and import, the edited row for edits, the destination for a move, null for deletes', () => {
        const rows = V2()
        const r1 = ref(rows, 1)
        const cases: [TriggerOp, number | null][] = [
            [buildEventAdd(), 4],
            [buildEventPaste(r1, [EVENT('a'), EVENT('b')]), 1],
            [buildImport([EVENT('a')], ref(rows, 0).anchor), 4],
            [buildEventType(r1, 'start'), 1],
            [buildEventRename(r1, 'N'), 1],
            [buildEventMove(r1, 3), 3],
            [buildEventDelete([r1]), null],
        ]
        for (const [op, landed] of cases) {
            built(op, rows)
            expect(op.landed()).toBe(landed)
        }
    })
})

describe('the Lua builders', () => {
    test('the typing key is bound to the form instance and joins every Lua step', () => {
        expect(triggerLuaKey('f1')).toBe('trigger:f1:0:lua')
        const result = built(buildLuaEdit('print(1)', triggerLuaKey('f1')), [LUA_ROW()])
        expect(result.coalesceKey).toBe('trigger:f1:0:lua')
        expect(result.drafts).toEqual([{ op: 'objSet', list: 'trigger', index: 0, field: 'effect', after: { had: true, value: [{ type: 'triggerlua', code: 'print(1)' }] } }])
    })

    test('a legacy triggercode row 0 is changed elsewhere', () => {
        const op = buildLuaEdit('x', 'k')
        expect(op.build('D', reader([{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: '' }] }])).ok).toBe(false)
        expect(op.refusal()).toBe('changedElsewhere')
    })

    test('a popup close refused when row 0 was edited outside, and merged with the typing key otherwise', () => {
        const open = { anchor: ref([LUA_ROW()], 0).anchor, effects: [{ type: 'triggerlua' as const, code: '' }], code: '' }
        const edited = buildLuaPopupClose(open, 'x', 'k')
        expect(edited.build('D', reader([{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'outside' }] }])).ok).toBe(false)
        expect(edited.refusal()).toBe('changedElsewhere')
        const result = built(buildLuaPopupClose(open, 'x', 'k'), [LUA_ROW()])
        expect(result.coalesceKey).toBe('k')
        expect(result.drafts).toEqual([{ op: 'objSet', list: 'trigger', index: 0, field: 'effect', after: { had: true, value: [{ type: 'triggerlua', code: 'x' }] } }])
    })
})

describe('the V1 builders', () => {
    test('the templates are what the classic add buttons write', () => {
        expect(drafts(buildV1RowAdd(), [])).toEqual([{ op: 'objInsert', list: 'trigger', index: 0, entry: v1RowTemplate() }])
        expect(drafts(buildEventAdd(), V2())).toEqual([{ op: 'objInsert', list: 'trigger', index: 4, entry: v2EventTemplate() }])
    })

    test('a field or array write on a row the editors cannot read is unreadable', () => {
        const op = buildV1Field(ref(NO_EFFECT(), 0), 'comment', 'x')
        expect(op.build('D', reader(NO_EFFECT())).ok).toBe(false)
        expect(op.refusal()).toBe('unreadable')
    })
})
