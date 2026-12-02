/**
 * S11, S13 and TS33 d at table level for `triggerV2Specs.ts`: the Control field tables against the pinned default
 * effects, the category table against the engine lists, the Save planner, `elseBranchOf` against `replaceEffect` on
 * crafted indents, and `displayText`. Titles saying "regression reproducer" fail against a stub module; titles saying
 * "compatibility guard" pass before and after.
 */
import { describe, expect, test, vi } from 'vitest'

// The engine module is imported only for its two allow lists; stores.svelte schedules a module refresh at import
// time that reads a half-initialised import cycle, so that refresh is stubbed.
vi.mock('src/ts/process/modules', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/modules')>()),
    moduleUpdate: vi.fn(),
}))

import { languageEnglish } from '../../../../lang/en'
import type { triggerEffect, triggerEffectV2 } from '../../../process/triggers'
import { displayAllowList, requestAllowList } from '../../../process/triggers'
import { clippedJson } from '../../../../lib/Studio/StudioScriptsRows.svelte'
import { LOW_LEVEL_EFFECT_TYPES, SPECIAL_EFFECT_TYPES } from '../triggerSupport'
import { appendEffect, insertEffectBefore, replaceEffect } from '../triggerV2Blocks'
import { V2_DEFAULT_TYPES, v2DefaultEffect, type V2DefaultType } from '../triggerV2Defaults'
import {
    EFFECT_CATEGORIES, V2_EFFECT_SPECS, displayText, elseBranchOf, fieldLabelText, hasEffectSpec, pickerCategoriesOf, planSheetSave,
} from '../triggerV2Specs'
import { CORPUS_IDS, corpusArray } from './triggerBlockCorpus.test-helpers'
import { SC5_STRING_INDENT, SC5_STRING_INDENT_EXPECTED } from './triggerSheetFixtures.test-helpers'

// An absent category yields no cells at import; the length assertion below then fails on an assertion, not on a collection error.
const CONTROL_TYPES = EFFECT_CATEGORIES.find((category) => category.key === 'Control')?.types ?? []
const NO_CONFIG_TYPES = ['v2Loop', 'v2BreakLoop', 'v2StopTrigger', 'v2UpdateGUI', 'v2StopPromptSending', 'v2SendAIprompt', 'v2GetLorebookCount']
// Classic shows no form for it, so its default `outputVar` is the one key no field covers (spec 3.5, TS33 d).
const UNSHOWN_KEYS: Readonly<Record<string, readonly string[]>> = { v2GetLorebookCount: ['outputVar'] }
const IF_TYPES = ['v2If', 'v2IfAdvanced']

describe('S13 the category table against the engine', () => {
    test('compatibility guard: the categories flatten to the default types without v2Else', () => {
        const flat = EFFECT_CATEGORIES.flatMap((category) => [...category.types])
        expect(flat).toEqual(V2_DEFAULT_TYPES.filter((type) => type !== 'v2Else'))
    })

    test('compatibility guard: Special and Low Level equal the lists triggerSupport keeps', () => {
        const typesOf = (key: string): readonly string[] => EFFECT_CATEGORIES.find((category) => category.key === key)!.types
        expect(typesOf('Special')).toEqual(SPECIAL_EFFECT_TYPES)
        expect(typesOf('Low Level')).toEqual(LOW_LEVEL_EFFECT_TYPES)
    })

    test('compatibility guard: Deprecated is the last category', () => {
        expect(EFFECT_CATEGORIES[EFFECT_CATEGORIES.length - 1].key).toBe('Deprecated')
    })

    test('compatibility guard: the Control types a display or request event hides are the ones its allow list lacks', () => {
        const hidden = (list: readonly string[]): string[] => CONTROL_TYPES.filter((type) => !list.includes(type))
        expect(hidden(displayAllowList)).toEqual(['v2Loop', 'v2Command', 'v2RunTrigger'])
        expect(hidden(requestAllowList)).toEqual(['v2Loop', 'v2Command', 'v2RunTrigger'])
    })
})

describe('TS33 d at table level: a spec covers exactly the keys a default effect carries', () => {
    const typesOf = (key: string): readonly string[] => EFFECT_CATEGORIES.find((category) => category.key === key)?.types ?? []

    test('regression reproducer: the types with a spec are Control, Chat, Alert, String, Data, Array, Dictionary, Lorebook V2, Others, Special, Low Level and Deprecated, in classic order', () => {
        expect([...V2_EFFECT_SPECS.keys()]).toEqual([...CONTROL_TYPES, ...typesOf('Chat'), ...typesOf('Alert'), ...typesOf('String'), ...typesOf('Data'), ...typesOf('Array'), ...typesOf('Dictionary'), ...typesOf('Lorebook V2'), ...typesOf('Others'), ...typesOf('Special'), ...typesOf('Low Level'), ...typesOf('Deprecated')])
        expect(CONTROL_TYPES).toHaveLength(12)
        expect(typesOf('Chat')).toHaveLength(10)
        expect(typesOf('Alert')).toHaveLength(3)
        expect(typesOf('String')).toHaveLength(10)
        expect(typesOf('Data')).toHaveLength(8)
        expect(typesOf('Array')).toHaveLength(13)
        expect(typesOf('Dictionary')).toHaveLength(9)
        expect(typesOf('Lorebook V2')).toHaveLength(8)
        expect(typesOf('Others')).toHaveLength(7)
        expect(typesOf('Special')).toHaveLength(7)
        expect(typesOf('Low Level')).toHaveLength(4)
        expect(typesOf('Deprecated')).toHaveLength(7)
        expect(V2_EFFECT_SPECS.size).toBe(98)
    })

    test.each(([...V2_EFFECT_SPECS.keys()] as V2DefaultType[]).map((type) => [type]))('regression reproducer: %s field keys plus operand type keys equal the default keys', (type) => {
        const spec = V2_EFFECT_SPECS.get(type)!
        const keys = spec.fields.flatMap((field) => field.typeKey === undefined ? [field.key] : [field.key, field.typeKey])
        const defaults = Object.keys(v2DefaultEffect(type)).filter((key) => !['type', 'indent', 'endOfLoop', ...(UNSHOWN_KEYS[type] ?? [])].includes(key))
        expect([...keys].sort()).toEqual([...defaults].sort())
        expect(new Set(keys).size).toBe(keys.length)
    })

    test('regression reproducer: only v2Loop, v2BreakLoop, v2StopTrigger, v2UpdateGUI, v2StopPromptSending, v2SendAIprompt and v2GetLorebookCount have no field', () => {
        const empty = [...V2_EFFECT_SPECS.keys()].filter((type) => V2_EFFECT_SPECS.get(type)!.fields.length === 0)
        expect([...empty].sort()).toEqual([...NO_CONFIG_TYPES].sort())
    })

    test('regression reproducer: v2SetVar keeps classic order var, operator, value and carries the six operators', () => {
        const fields = V2_EFFECT_SPECS.get('v2SetVar')!.fields
        expect(fields.map((field) => field.key)).toEqual(['var', 'operator', 'value'])
        expect(fields[1].options!.map((option) => option.value)).toEqual(['=', '+=', '-=', '*=', '/=', '%='])
    })

    test('regression reproducer: v2IfAdvanced has the truthy rule and twelve conditions', () => {
        const condition = V2_EFFECT_SPECS.get('v2IfAdvanced')!.fields.find((field) => field.key === 'condition')!
        expect(condition.options).toHaveLength(12)
        expect(condition.also).toEqual({ '≡': { target: 'true', targetType: 'value' } })
    })

    test('regression reproducer: hasEffectSpec is true for every one of the 98 pickable types and false for the structural rows and inherited names', () => {
        for (const type of CONTROL_TYPES) expect(hasEffectSpec(type), type).toBe(true)
        for (const category of EFFECT_CATEGORIES) for (const type of category.types) expect(hasEffectSpec(type), type).toBe(true)
        for (const type of ['v2Else', 'v2Header', 'v2EndIndent', 'constructor', '__proto__', 'toString', '', 'v2Nope']) {
            expect(hasEffectSpec(type), type).toBe(false)
        }
    })
})

describe('SC-6 Chat and Alert specs', () => {
    const fieldsOf = (type: string): string[] => V2_EFFECT_SPECS.get(type)!.fields.map((field) => field.key)

    test('regression reproducer: classic field order of the multi-field types', () => {
        expect(fieldsOf('v2CutChat')).toEqual(['start', 'end'])
        expect(fieldsOf('v2ModifyChat')).toEqual(['index', 'value'])
        expect(fieldsOf('v2Impersonate')).toEqual(['role', 'value'])
        expect(fieldsOf('v2QuickSearchChat')).toEqual(['value', 'condition', 'depth', 'outputVar'])
        expect(fieldsOf('v2GetAlertSelect')).toEqual(['display', 'value', 'outputVar'])
    })

    test('regression reproducer: enum options are the classic values', () => {
        const options = (type: string, key: string): string[] => V2_EFFECT_SPECS.get(type)!.fields.find((field) => field.key === key)!.options!.map((option) => option.value)
        expect(options('v2Impersonate', 'role')).toEqual(['user', 'char'])
        expect(options('v2QuickSearchChat', 'condition')).toEqual(['loose', 'strict', 'regex'])
    })

    test('regression reproducer: fieldLabelText resolves the classic labels outside triggerInputLabels', () => {
        expect(fieldLabelText(languageEnglish, 'depth')).toBe(languageEnglish.depth)
        expect(fieldLabelText(languageEnglish, 'conditionRegex')).toBe(languageEnglish.sidebarUi.conditionRegex)
        expect(fieldLabelText(languageEnglish, 'outputVar')).toBe(languageEnglish.triggerInputLabels.outputVar)
    })
})

describe('pickerCategoriesOf', () => {
    test('regression reproducer: every type supported lists all 12 categories, Deprecated last and flagged', () => {
        const categories = pickerCategoriesOf(() => true)
        expect(categories.map((category) => category.key)).toEqual(EFFECT_CATEGORIES.map((category) => category.key))
        expect(categories.map((category) => category.deprecated)).toEqual(categories.map((_c, i) => i === categories.length - 1))
    })

    test('regression reproducer: a category with no supported type is left out and every listed type is editable', () => {
        const categories = pickerCategoriesOf((type) => type === 'v2SetVar' || type === 'v2CutChat' || type === 'v2SendAIprompt')
        expect(categories.map((category) => category.key)).toEqual(['Control', 'Chat', 'Low Level'])
        expect(categories[0].types).toEqual([{ type: 'v2SetVar', editable: true }])
        expect(categories[1].types).toEqual([{ type: 'v2CutChat', editable: true }])
        expect(categories[2].types).toEqual([{ type: 'v2SendAIprompt', editable: true }])
    })

    test('regression reproducer: nothing supported lists nothing', () => {
        expect(pickerCategoriesOf(() => false)).toEqual([])
    })
})

const draftOf = (type: Parameters<typeof v2DefaultEffect>[0]): triggerEffectV2 => v2DefaultEffect(type)

describe('S11 planSheetSave', () => {
    test.each(['v2SetVar', 'v2IfAdvanced', 'v2Loop', 'v2LoopNTimes'] as const)('regression reproducer: add %s equals appendEffect', (type) => {
        for (const elseOn of [false, true]) {
            const base = corpusArray('W3')
            const addElse = elseOn && type === 'v2IfAdvanced'
            expect(planSheetSave({ kind: 'add' }, base, draftOf(type), elseOn)).toEqual(appendEffect(base, draftOf(type), { addElse }))
        }
    })

    test.each(['v2SetVar', 'v2IfAdvanced', 'v2LoopNTimes'] as const)('regression reproducer: insert %s above each row equals insertEffectBefore', (type) => {
        const base = corpusArray('W3')
        for (let i = 0; i < base.length; i++) {
            for (const elseOn of [false, true]) {
                const addElse = elseOn && type === 'v2IfAdvanced'
                expect(planSheetSave({ kind: 'insert', index: i }, base, draftOf(type), elseOn)).toEqual(insertEffectBefore(base, i, draftOf(type), { addElse }))
            }
        }
    })

    test('regression reproducer: edit equals replaceEffect, with the Else toggle on and off', () => {
        const base = corpusArray('W3')
        const edited = { ...(base[0] as triggerEffectV2), source: 'x' } as triggerEffectV2
        for (const elseOn of [false, true]) {
            expect(planSheetSave({ kind: 'edit', index: 0 }, base, edited, elseOn)).toEqual(replaceEffect(base, 0, edited, { addElse: elseOn }))
        }
        const noElse = corpusArray('W2')
        const withElse = planSheetSave({ kind: 'edit', index: 0 }, noElse, noElse[0] as triggerEffectV2, true)!
        expect(withElse).toHaveLength(noElse.length + 2)
    })

    test('regression reproducer: the Else option never reaches a loop type, whatever the caller asks', () => {
        for (const type of ['v2Loop', 'v2LoopNTimes'] as const) {
            const base = corpusArray('W1')
            expect(planSheetSave({ kind: 'add' }, base, draftOf(type), true)).toEqual(appendEffect(base, draftOf(type), { addElse: false }))
            expect(planSheetSave({ kind: 'insert', index: 1 }, base, draftOf(type), true)).toEqual(insertEffectBefore(base, 1, draftOf(type), { addElse: false }))
        }
    })

    test('regression reproducer: a refused plan is null and the open-time copy is not changed', () => {
        const base = corpusArray('W2')
        const before = JSON.stringify(base)
        expect(planSheetSave({ kind: 'edit', index: 99 }, base, draftOf('v2SetVar'), false)).toBeNull()
        expect(planSheetSave({ kind: 'insert', index: -1 }, base, draftOf('v2SetVar'), false)).toBeNull()
        expect(JSON.stringify(base)).toBe(before)
    })
})

describe('S11 elseBranchOf', () => {
    test('regression reproducer: the state follows replaceEffect over every If row of the corpus', () => {
        for (const id of CORPUS_IDS) {
            const effects = corpusArray(id)
            effects.forEach((row, index) => {
                if (!IF_TYPES.includes((row as { type?: string }).type ?? '')) return
                const state = elseBranchOf(effects, index)
                if (state === 'noEnd') {
                    expect(replaceEffect(effects, index, row as triggerEffectV2, { addElse: true }), `${id}[${index}]`).toBeNull()
                    return
                }
                expect(replaceEffect(effects, index, row as triggerEffectV2, { addElse: state === 'else' }), `${id}[${index}]`).toEqual(effects)
            })
        }
    })

    test('regression reproducer: well-formed lists report else only where an Else follows the End', () => {
        expect(elseBranchOf(corpusArray('W3'), 0)).toBe('else')
        expect(elseBranchOf(corpusArray('W2'), 0)).toBe('none')
        expect(elseBranchOf(corpusArray('M1'), 0)).toBe('noEnd')
    })

    test.each(Object.keys(SC5_STRING_INDENT) as Array<keyof typeof SC5_STRING_INDENT>)('regression reproducer: %s on string and absent indents', (id) => {
        const effects = SC5_STRING_INDENT[id]() as unknown as triggerEffect[]
        expect(elseBranchOf(effects, 0)).toBe(SC5_STRING_INDENT_EXPECTED[id])
        const state = elseBranchOf(effects, 0)
        if (state !== 'noEnd') {
            expect(replaceEffect(effects, 0, effects[0] as triggerEffectV2, { addElse: state === 'else' })).toEqual(effects)
        }
    })

    test('regression reproducer: a row that is not an If is none, and so is a loop or a missing row', () => {
        const effects = corpusArray('W4')
        expect(elseBranchOf(effects, 0)).toBe('none')
        expect(elseBranchOf(effects, 99)).toBe('none')
        expect(elseBranchOf([null as unknown as triggerEffect], 0)).toBe('none')
    })

    test('compatibility guard: a malformed Else with no closing End reads as else and turning it off keeps the rows', () => {
        const effects = [
            { ...v2DefaultEffect('v2IfAdvanced') },
            { type: 'v2EndIndent', indent: 1 },
            { type: 'v2Else', indent: 0 },
        ] as triggerEffect[]
        expect(elseBranchOf(effects, 0)).toBe('else')
        expect(replaceEffect(effects, 0, effects[0] as triggerEffectV2, { addElse: false })).toHaveLength(3)
    })
})

describe('S11 displayText', () => {
    test('regression reproducer: strings, numbers, booleans, null and absent', () => {
        expect(displayText('abc')).toBe('abc')
        expect(displayText('')).toBe('')
        expect(displayText(5)).toBe('5')
        expect(displayText(0)).toBe('0')
        expect(displayText(true)).toBe('true')
        expect(displayText(10n)).toBe('10')
        expect(displayText(null)).toBe('')
        expect(displayText(undefined)).toBe('')
    })

    test('regression reproducer: an object or array shows its JSON, a long one is cut like a row', () => {
        expect(displayText({ a: 1 })).toBe('{"a":1}')
        expect(displayText([1, 2])).toBe('[1,2]')
        const long = { text: 'x'.repeat(5000) }
        expect(displayText(long)).toBe(clippedJson(long).shown)
        expect(displayText(long).length).toBeLessThan(JSON.stringify(long).length)
        const pair = { text: 'x'.repeat(1990) + '\u{1F600}'.repeat(50) }
        expect(displayText(pair)).toBe(clippedJson(pair).shown)
    })

    test('regression reproducer: a value with no JSON form shows nothing', () => {
        const cyclic: Record<string, unknown> = {}
        cyclic.self = cyclic
        expect(displayText(cyclic)).toBe('')
        expect(displayText(() => 1)).toBe('')
    })
})
