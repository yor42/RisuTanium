// @vitest-environment node
/**
 * The row and element checks of an Iris script suggestion, over rows built like the editors build them: the effect
 * and condition defaults of the real producers, so a drift in a producer shows here.
 */
import { describe, expect, test } from 'vitest'
import { modeTemplate, v1ConditionTypeTemplate, v1EffectTypeTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { v2DefaultEffect } from 'src/ts/studio/edit/triggerV2Defaults'
import { EVENT, HEADER, V1, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { checkRow, luaRowFlavour, orderChanges, planLists, renameCallerProblems, type PlannedChange } from '../irisScriptValidate'

const row = (over: Row = {}): Row => ({ comment: 'r', type: 'manual', conditions: [], effect: [], ...over })
const ok = (value: unknown, list: 'v1' | 'v2' | 'lua', stored: Row | null): boolean => checkRow(value, list, stored).ok
const errorOf = (value: unknown, list: 'v1' | 'v2' | 'lua', stored: Row | null): string => {
    const result = checkRow(value, list, stored)
    if (result.ok === true) {
        throw new Error('expected a refusal')
    }
    return result.error
}
const SET = (): Row => v2DefaultEffect('v2SetVar') as unknown as Row
const SETVAR = (): Row => ({ ...v1EffectTypeTemplate('setvar') }) as unknown as Row
const LUA = (code = 'c'): Row => ({ type: 'triggerlua', code })

describe('rows and elements', () => {
    test('T10 a V2 effect made by the producer is accepted, and a missing key is named', () => {
        expect(ok(row({ effect: [SET()] }), 'v2', EVENT('E1'))).toBe(true)
        const { valueType: _drop, ...broken } = SET()
        const message = errorOf(row({ effect: [broken] }), 'v2', EVENT('E1'))
        expect(message).toContain('Effect 1')
        expect(message).toContain('"valueType"')
    })

    test('T10 every producer default of every V2 and V1 type passes as a new element', () => {
        expect(ok(row({ effect: [v2DefaultEffect('v2If'), v2DefaultEffect('v2RunLLM'), { type: 'v2EndIndent', indent: 1 }] }), 'v2', EVENT('E1'))).toBe(true)
        expect(ok(row({ type: 'start', effect: [v1EffectTypeTemplate('runLLM'), v1EffectTypeTemplate('stop')], conditions: [v1ConditionTypeTemplate('exists'), v1ConditionTypeTemplate('chatindex')] }), 'v1', V1('R'))).toBe(true)
    })

    test('T10 an unknown V2 type, a nested value and a wrong kind are refused', () => {
        expect(ok(row({ effect: [{ type: 'v2Future', indent: 0 }] }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ effect: [{ ...SET(), value: { nested: 1 } }] }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ effect: [{ ...SET(), indent: '0' }] }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ effect: [{ ...SET(), indent: -1 }] }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ effect: [{ ...SET(), indent: 1.5 }] }), 'v2', EVENT('E1'))).toBe(false)
    })

    test('T10 code and header effects are never created: not in V1, not in an event, not in an add', () => {
        expect(ok(row({ type: 'start', effect: [LUA()] }), 'v1', V1('R'))).toBe(false)
        expect(ok(row({ effect: [{ type: 'v2Header', code: '', indent: 0 }] }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ effect: [{ type: 'triggercode', code: '' }] }), 'v2', null)).toBe(false)
    })

    test('T10 the conditions of a V2 event cannot change, and an add holds none', () => {
        const stored = { ...EVENT('E1'), conditions: [v1ConditionTypeTemplate('var')] }
        expect(ok(row({ conditions: [v1ConditionTypeTemplate('var')] }), 'v2', stored)).toBe(true)
        expect(ok(row({ conditions: [] }), 'v2', stored)).toBe(false)
        expect(ok(row({ conditions: [v1ConditionTypeTemplate('var')] }), 'v2', null)).toBe(false)
    })

    test('T10 a stored unknown element is carried, but refused in an add and when the order changes', () => {
        const unknown = { type: 'v2Future', indent: 0 }
        const stored = EVENT('E1', [unknown, SET()])
        expect(ok(row({ comment: 'new', effect: [unknown, SET()] }), 'v2', stored)).toBe(true)
        expect(ok(row({ effect: [unknown] }), 'v2', null)).toBe(false)
    })

    test('T10 an unchanged stored row type is carried, a changed one must be offered by the list', () => {
        const stored = V1('R')
        stored.type = 'display'
        expect(ok(row({ comment: 'x', type: 'display' }), 'v1', stored)).toBe(true)
        expect(ok(row({ comment: 'x', type: 'request' }), 'v1', stored)).toBe(false)
        expect(ok(row({ type: 'display' }), 'v1', V1('R'))).toBe(false)
        expect(ok(row({ type: 'display' }), 'v2', EVENT('E1'))).toBe(true)
        expect(ok(row({ type: 'nonsense' }), 'v2', EVENT('E1'))).toBe(false)
    })

    test('T10 a stored field of the wrong kind, or one with no plain form, is refused when the card changes it', () => {
        expect(ok(row({ comment: 'x' }), 'v2', { ...EVENT('E1'), comment: 5 })).toBe(false)
        expect(ok(row({ comment: 'x' }), 'v2', { ...EVENT('E1'), comment: [1] })).toBe(false)
        expect(ok(row({ comment: 'x' }), 'v2', { ...EVENT('E1'), comment: 5, type: 'manual' })).toBe(false)
        expect(ok(row({ comment: 5 }), 'v2', EVENT('E1'))).toBe(false)
    })

    test('T10 a carried v2Header cannot move to the first effect of a V1 row; a carried head must stay first', () => {
        const header = { type: 'v2Header', code: '', indent: 0 }
        const stored = V1('R', [SETVAR(), header])
        expect(ok(row({ type: 'start', effect: [header, SETVAR()] }), 'v1', stored)).toBe(false)
        expect(ok(row({ type: 'start', comment: 'n', effect: [SETVAR(), header] }), 'v1', stored)).toBe(true)
        expect(ok(row({ comment: 'n', effect: [header] }), 'v2', { ...HEADER(), effect: [header] })).toBe(true)
    })

    test('a comment of 201 characters or with a newline is refused only when changed', () => {
        expect(ok(row({ comment: 'a'.repeat(201) }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ comment: 'a\nb' }), 'v2', EVENT('E1'))).toBe(false)
        expect(ok(row({ comment: 'a'.repeat(201) }), 'v2', EVENT('a'.repeat(201)))).toBe(true)
    })

    test('T5 a row with another key, including lowLevelAccess, or a missing key is refused', () => {
        expect(ok({ ...row(), lowLevelAccess: true }, 'v2', EVENT('E1'))).toBe(false)
        expect(ok({ comment: 'r', type: 'manual', conditions: [] }, 'v2', EVENT('E1'))).toBe(false)
        expect(ok('text', 'v2', EVENT('E1'))).toBe(false)
    })
})

describe('rows of a Lua list', () => {
    const stored = (): Row => V1('R2', [SETVAR(), LUA()])

    test('T10L a V1-flavour and a V2-flavour row are accepted, a mixed row is refused', () => {
        expect(ok(row({ type: 'start', effect: [SETVAR()] }), 'lua', V1('R1'))).toBe(true)
        expect(ok(row({ type: 'manual', effect: [SET()] }), 'lua', EVENT('E1'))).toBe(true)
        expect(ok(row({ type: 'display', effect: [] }), 'lua', V1('R1'))).toBe(true)
        expect(ok(row({ type: 'display', effect: [SETVAR()] }), 'lua', V1('R1'))).toBe(false)
        expect(ok(row({ type: 'manual', effect: [SET(), SETVAR()] }), 'lua', V1('R1'))).toBe(false)
        expect(luaRowFlavour([SET(), SETVAR()], 'manual')).toBeNull()
    })

    test('T10L a new triggerlua is refused, a stored one is kept only in its place and at most once', () => {
        const code = LUA()
        expect(ok(row({ type: 'start', effect: [code, code, SETVAR()] }), 'lua', stored())).toBe(false)
        expect(ok(row({ type: 'start', effect: [code, SETVAR()] }), 'lua', stored())).toBe(false)
        expect(ok(row({ type: 'start', comment: 'new', effect: [SETVAR(), code] }), 'lua', stored())).toBe(true)
        expect(ok(row({ type: 'start', comment: 'new', effect: [SETVAR(), SETVAR(), code] }), 'lua', stored())).toBe(true)
        expect(ok(row({ type: 'start', effect: [SETVAR(), code, code] }), 'lua', stored())).toBe(false)
        expect(ok(row({ type: 'start', effect: [LUA('other')] }), 'lua', V1('R1'))).toBe(false)
    })

    test('T10L swapped carried unknowns are refused', () => {
        const a = { type: 'x1', v: 'a' }
        const b = { type: 'x2', v: 'b' }
        const base = V1('R', [a, b])
        expect(ok(row({ type: 'start', comment: 'n', effect: [a, b] }), 'lua', base)).toBe(true)
        expect(ok(row({ type: 'start', comment: 'n', effect: [b, a] }), 'lua', base)).toBe(false)
    })
})

describe('renames and plans', () => {
    const rows = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2', [{ type: 'v2RunTrigger', indent: 0, target: 'E1' }]), EVENT('E3')]
    const edit = (index: number, fields: Partial<PlannedChange['fields'] & object>, base: Row): PlannedChange => ({
        op: 'edit', index, code: null,
        fields: { comment: String(base.comment), type: String(base.type), conditions: [], effect: base.effect as never, ...fields },
    })
    const del = (index: number): PlannedChange => ({ op: 'delete', index, fields: null, code: null })

    test('T17 a rename with an unedited caller is refused', () => {
        expect(renameCallerProblems(rows(), 'v2', [edit(1, { comment: 'Renamed' }, rows()[1])])).toHaveLength(1)
    })

    test('T17 a caller edited away from the old name, or deleted on the card, is allowed', () => {
        const all = rows()
        const away = edit(2, { effect: [{ type: 'v2RunTrigger', indent: 0, target: 'Renamed' }] }, all[2])
        expect(renameCallerProblems(all, 'v2', [edit(1, { comment: 'Renamed' }, all[1]), away])).toEqual([])
        expect(renameCallerProblems(all, 'v2', [edit(1, { comment: 'Renamed' }, all[1]), del(2)])).toEqual([])
    })

    test('T17 a caller edited but still naming the old name is refused', () => {
        const all = rows()
        const still = edit(2, { comment: 'E2b' }, all[2])
        expect(renameCallerProblems(all, 'v2', [edit(1, { comment: 'Renamed' }, all[1]), still])).toHaveLength(1)
    })

    test('T17 the same holds for a V2-flavour row of a Lua list, and a V1 list is not checked', () => {
        const all = [modeTemplate('lua')[0] as unknown as Row, EVENT('E1', [SET()]), ...rows().slice(2)]
        expect(renameCallerProblems(all, 'lua', [edit(1, { comment: 'Renamed' }, all[1])])).toHaveLength(1)
        expect(renameCallerProblems(all, 'v1', [edit(1, { comment: 'Renamed' }, all[1])])).toEqual([])
    })

    test('a rename of an unnamed or unchanged-name trigger is not a rename', () => {
        const all = rows()
        all[1] = { ...all[1], comment: '' }
        expect(renameCallerProblems(all, 'v2', [edit(1, { comment: 'Renamed' }, all[1])])).toEqual([])
        expect(renameCallerProblems(rows(), 'v2', [edit(1, { effect: [SET()] as never }, rows()[1])])).toEqual([])
    })

    test('the apply order is the code, edits ascending, deletes descending, then adds as given', () => {
        const changes: PlannedChange[] = [
            { op: 'add', index: 9, fields: null, code: null },
            del(2),
            { op: 'edit', index: 5, fields: null, code: null },
            del(4),
            { op: 'edit', index: 3, fields: null, code: null },
            { op: 'lua', index: 0, fields: null, code: 'x' },
        ]
        expect(orderChanges(changes).map((change) => `${change.op}${change.index}`)).toEqual(['lua0', 'edit3', 'edit5', 'delete4', 'delete2', 'add9'])
    })

    test('planLists gives the list after each change, with the stored keys and order kept', () => {
        const all = rows()
        const lists = planLists(all, [del(3), edit(1, { comment: 'N' }, all[1])])
        expect(lists).toHaveLength(3)
        expect(lists[0]).toHaveLength(4)
        expect((lists[1][1] as Row).comment).toBe('N')
        expect(lists[2]).toHaveLength(3)
        expect(Object.keys(lists[1][1] as Row)).toEqual(Object.keys(all[1]))
    })
})
