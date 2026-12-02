import { describe, expect, test } from 'vitest'
import { V1_EFFECT_TYPES } from '../../assets/referenceTargets'
import { liveSpanOf } from '../../scriptMode'
import { v1ConditionTemplate, v1ConditionTypeTemplate, v1EffectTemplate, v1EffectTypeTemplate } from '../triggerTemplates'
import {
    V1_CONDITION_SPECS,
    V1_CONDITION_TYPES,
    V1_CONDITION_TYPE_FIELD,
    V1_EFFECT_SPECS,
    V1_EFFECT_TYPES_ORDERED,
    V1_EFFECT_TYPE_FIELD,
    V1_LOW_LEVEL_EFFECTS,
    reindexOpen,
    v1AddCondition,
    v1AddEffect,
    v1ChangeType,
    v1ConditionView,
    v1DeleteRestorable,
    v1EffectDropTo,
    v1EffectSpec,
    v1EffectWarnings,
    v1FieldShown,
    v1MoveElement,
    v1RemoveAt,
    v1RowDropTo,
    v1RowMoveTo,
    v1SelectValue,
    v1SetField,
} from '../triggerV1Specs'

type El = Record<string, unknown>
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const THREE = (): El[] => [
    { type: 'setvar', var: 'a', value: '1', operator: '=', extra: 1 },
    { type: 'command', value: 'b' },
    { type: 'stop' },
]

describe('V-17 the specs equal what the templates write', () => {
    test('every effect type has a spec, and the fields plus the type are the template keys', () => {
        expect([...V1_EFFECT_TYPES_ORDERED].sort()).toEqual([...V1_EFFECT_TYPES].sort())
        for (const type of V1_EFFECT_TYPES_ORDERED) {
            const template = v1EffectTypeTemplate(type) as unknown as El
            const keys = [...V1_EFFECT_SPECS[type].fields.map((field) => field.key), 'type']
            expect([...new Set(keys)].sort(), type).toEqual(Object.keys(template).sort())
        }
    })

    test('every condition type has a spec, and the fields plus the type are the template keys', () => {
        for (const type of V1_CONDITION_TYPES) {
            const template = v1ConditionTypeTemplate(type) as unknown as El
            const keys = [...V1_CONDITION_SPECS[type].fields.map((field) => field.key), 'type']
            expect([...new Set(keys)].sort(), type).toEqual(Object.keys(template).sort())
        }
        expect(V1_CONDITION_TYPES).toEqual(['value', 'exists', 'var', 'chatindex'])
    })

    test('the type selects list the same types as the templates, in classic order', () => {
        expect(V1_EFFECT_TYPE_FIELD.options?.map((option) => option.value)).toEqual(['setvar', 'impersonate', 'command', 'systemprompt', 'stop', 'runtrigger', 'runLLM', 'checkSimilarity', 'showAlert', 'sendAIprompt', 'extractRegex', 'runImgGen', 'cutchat', 'modifychat', 'runAxLLM'])
        expect(V1_CONDITION_TYPE_FIELD.options?.map((option) => option.value)).toEqual(['value', 'exists', 'var', 'chatindex'])
    })

    test('the operator options and the hidden value follow classic', () => {
        const operator = V1_CONDITION_SPECS.var.fields.find((field) => field.key === 'operator')
        expect(operator?.options?.map((option) => option.value)).toEqual(['true', '=', '!=', '>', '<', '>=', '<=', 'null'])
        const value = V1_CONDITION_SPECS.var.fields.find((field) => field.key === 'value')
        expect(value).toBeDefined()
        if (value === undefined) return
        expect(v1FieldShown(value, { operator: 'null' })).toBe(false)
        expect(v1FieldShown(value, { operator: 'true' })).toBe(false)
        expect(v1FieldShown(value, { operator: '~' })).toBe(true)
        expect(v1FieldShown(value, {})).toBe(true)
        expect(v1FieldShown(value, { operator: 3 })).toBe(true)
        expect(v1FieldShown(value, { operator: null })).toBe(true)
    })

    test('v1EffectSpec knows exactly the fifteen types', () => {
        for (const type of V1_EFFECT_TYPES_ORDERED) expect(v1EffectSpec(type)).not.toBeNull()
        for (const other of ['v2SetVar', 'triggerlua', 'toString', '', 3, null, undefined]) expect(v1EffectSpec(other)).toBeNull()
    })
})

describe('V-17 the warnings', () => {
    test('the low-level set is the seven the engine skips', () => {
        expect([...V1_LOW_LEVEL_EFFECTS].sort()).toEqual(['checkSimilarity', 'extractRegex', 'runAxLLM', 'runImgGen', 'runLLM', 'sendAIprompt', 'showAlert'])
    })

    test('invalid and low-level follow classic over row type, effect type and the owner reading', () => {
        for (const rowType of ['start', 'input', 'output', 'manual', 'display', undefined]) {
            for (const effect of V1_EFFECT_TYPES_ORDERED) {
                for (const lowLevel of [true, false]) {
                    const expected: string[] = []
                    if ((rowType !== 'start' && (effect === 'systemprompt' || effect === 'stop')) || (rowType !== 'output' && effect === 'sendAIprompt')) expected.push('invalid')
                    if (!lowLevel && V1_LOW_LEVEL_EFFECTS.has(effect)) expected.push('lowLevel')
                    expect(v1EffectWarnings(rowType, effect, lowLevel), `${String(rowType)} ${effect} ${lowLevel}`).toEqual(expected)
                }
            }
        }
        expect(v1EffectWarnings('start', 'madeUp', false)).toEqual([])
    })
})

describe('V-17 select value and condition view', () => {
    test('a stored value the options do not list is null (the OTHER entry)', () => {
        expect(v1SelectValue('=', ['=', '!='])).toBe('=')
        expect(v1SelectValue('~', ['=', '!='])).toBeNull()
        expect(v1SelectValue(3, ['3'])).toBeNull()
        expect(v1SelectValue(undefined, ['='])).toBeNull()
        expect(v1SelectValue('toString', ['='])).toBeNull()
    })

    test('a condition is a spec, another type, or JSON', () => {
        expect(v1ConditionView({ type: 'var', var: 'x' })).toEqual({ kind: 'spec', type: 'var', element: { type: 'var', var: 'x' } })
        expect(v1ConditionView({ type: 'weird' })).toEqual({ kind: 'other', typeText: 'weird' })
        expect(v1ConditionView({ type: 7 })).toEqual({ kind: 'other', typeText: '7' })
        expect(v1ConditionView({})).toEqual({ kind: 'other', typeText: '' })
        for (const value of [null, 'x', 4, [1]]) expect(v1ConditionView(value)).toEqual({ kind: 'json' })
    })
})

describe('V-17 the array helpers touch only their element and never their input', () => {
    test('add appends the classic templates', () => {
        const list = THREE()
        const before = clone(list)
        expect(v1AddCondition(list)).toEqual([...before, v1ConditionTemplate()])
        expect(v1AddEffect(list, 'start')).toEqual([...before, v1EffectTemplate('start')])
        expect(v1AddEffect(list, 'output')).toEqual([...before, v1EffectTemplate('output')])
        expect(v1AddEffect(list, 'display')).toEqual([...before, v1EffectTemplate('manual')])
        expect(list).toEqual(before)
    })

    test('change type replaces only element j with the whole template', () => {
        const list = THREE()
        const before = clone(list)
        const next = v1ChangeType(list, 1, 'effect', 'runLLM')
        expect(next).toEqual([before[0], v1EffectTypeTemplate('runLLM'), before[2]])
        expect(v1ChangeType(list, 0, 'condition', 'exists')?.[0]).toEqual(v1ConditionTypeTemplate('exists'))
        expect(v1ChangeType(list, 3, 'effect', 'stop')).toBeNull()
        expect(v1ChangeType(list, -1, 'effect', 'stop')).toBeNull()
        expect(v1ChangeType(list, 1, 'effect', 'nope')).toBeNull()
        expect(v1ChangeType(list, 1, 'condition', 'setvar')).toBeNull()
        expect(list).toEqual(before)
    })

    test('set field keeps key order, unknown keys and the neighbours', () => {
        const list = THREE()
        const before = clone(list)
        const next = v1SetField(list, 0, 'value', 'z')
        expect(next).toEqual([{ type: 'setvar', var: 'a', value: 'z', operator: '=', extra: 1 }, before[1], before[2]])
        expect(Object.keys(next?.[0] as El)).toEqual(['type', 'var', 'value', 'operator', 'extra'])
        expect(Object.keys((v1SetField(list, 2, 'start', '1')?.[2]) as El)).toEqual(['type', 'start'])
        expect(v1SetField(list, 5, 'value', 'z')).toBeNull()
        expect(v1SetField(['x'], 0, 'value', 'z')).toBeNull()
        expect(list).toEqual(before)
    })

    test('remove drops only element j', () => {
        const list = THREE()
        const before = clone(list)
        expect(v1RemoveAt(list, 1)).toEqual([before[0], before[2]])
        expect(v1RemoveAt(list, 3)).toBeNull()
        expect(v1RemoveAt(list, -1)).toBeNull()
        expect(list).toEqual(before)
    })

    test('move is remove plus insert at the post-removal index', () => {
        const list = ['a', 'b', 'c', 'd']
        for (let from = 0; from < 4; from++) {
            for (let to = 0; to < 4; to++) {
                if (from === to) {
                    expect(v1MoveElement(list, from, to)).toBeNull()
                    continue
                }
                const expected = list.slice()
                expected.splice(to, 0, ...expected.splice(from, 1))
                expect(v1MoveElement(list, from, to), `${from}->${to}`).toEqual(expected)
            }
        }
        expect(v1MoveElement(list, 0, 4)).toBeNull()
        expect(v1MoveElement(list, -1, 1)).toBeNull()
        expect(v1MoveElement(list, 1.5, 2)).toBeNull()
    })

    test('a move of a non-object and of an indent-carrying effect writes no key', () => {
        const list: unknown[] = [{ type: 'v2EndIndent', indent: 2 }, 'x', null]
        const next = v1MoveElement(list, 0, 2)
        expect(next).toEqual(['x', null, { type: 'v2EndIndent', indent: 2 }])
    })
})

describe('V-17 row move, open set and restore rule', () => {
    test('row move up and down stay inside the list', () => {
        expect(v1RowMoveTo(0, 3, 'up')).toBeNull()
        expect(v1RowMoveTo(0, 3, 'down')).toBe(1)
        expect(v1RowMoveTo(2, 3, 'down')).toBeNull()
        expect(v1RowMoveTo(2, 3, 'up')).toBe(1)
        expect(v1RowMoveTo(0, 1, 'down')).toBeNull()
    })

    test('the open set keeps its rows through add, delete and move', () => {
        const open = new Set([0, 2])
        expect([...reindexOpen(open, { kind: 'add', index: 3 })].sort()).toEqual([0, 2])
        expect([...reindexOpen(open, { kind: 'add', index: 0 })].sort()).toEqual([1, 3])
        expect([...reindexOpen(open, { kind: 'delete', index: 0 })].sort()).toEqual([1])
        expect([...reindexOpen(open, { kind: 'delete', index: 1 })].sort()).toEqual([0, 1])
        for (let from = 0; from < 4; from++) {
            for (let to = 0; to < 4; to++) {
                if (from === to) continue
                const names = ['r0', 'r1', 'r2', 'r3']
                const moved = names.slice()
                moved.splice(to, 0, ...moved.splice(from, 1))
                const reopened = reindexOpen(new Set([0, 2]), { kind: 'move', from, to })
                expect([...reopened].map((index) => moved[index]).sort(), `${from}->${to}`).toEqual(['r0', 'r2'])
            }
        }
    })

    test('Restore is offered only for a recorded item in a V1 or empty list', () => {
        const v1 = [{ comment: '', type: 'start', conditions: [], effect: [] }]
        expect(v1DeleteRestorable('id', [])).toBe(true)
        expect(v1DeleteRestorable('id', v1)).toBe(true)
        expect(v1DeleteRestorable(null, v1)).toBe(false)
        expect(v1DeleteRestorable('id', ['x'])).toBe(false)
        expect(liveSpanOf(['x'])).toBeNull()
    })
})

describe('V-24 the drop indexes', () => {
    test('an effect dropped before item `at` lands where the zone is, for every cell', () => {
        for (let count = 1; count <= 4; count++) {
            for (let from = 0; from < count; from++) {
                for (let at = 0; at <= count; at++) {
                    const to = v1EffectDropTo(from, at, count)
                    if (at === from || at === from + 1) {
                        expect(to, `${count} ${from} ${at}`).toBeNull()
                        continue
                    }
                    const items = Array.from({ length: count }, (_, index) => index)
                    const expected = items.filter((index) => index !== from)
                    expected.splice(at > from ? at - 1 : at, 0, from)
                    expect(to).not.toBeNull()
                    expect(v1MoveElement(items, from, to as number), `${count} ${from} ${at}`).toEqual(expected)
                }
            }
        }
        expect(v1EffectDropTo(0, -1, 3)).toBeNull()
        expect(v1EffectDropTo(0, 4, 3)).toBeNull()
    })

    test('a row drop allows index 0, refuses the count and the same index', () => {
        expect(v1RowDropTo(1, 3, 0)).toBe(0)
        expect(v1RowDropTo(0, 3, 2)).toBe(2)
        expect(v1RowDropTo(1, 3, 3)).toBeNull()
        expect(v1RowDropTo(1, 3, 1)).toBeNull()
        expect(v1RowDropTo(1, 3, -1)).toBeNull()
        expect(v1RowDropTo(1, 3, 0.5)).toBeNull()
    })
})
