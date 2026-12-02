// @vitest-environment jsdom

/**
 * V-18: the field specs of `triggerV1Specs.ts` against the real, unchanged classic `TriggerV1Data`, mounted and opened the
 * way a user does (maintainer decision MC-329). For each condition type and each of the fifteen effect types, the controls
 * classic renders after its name and type controls, in order, are the type select (with its options in classic's order and
 * labels) followed by one control per spec field the element shows: a select with the same option values and labels, or a
 * text control (classic uses an input or a textarea for the same value; the order and the enums are what is compared).
 *
 * The classic half is a compatibility guard (classic is unchanged); the spec half is the reproducer: a spec that drops a
 * field, reorders fields or options, or ignores `hiddenWhen` makes it fail.
 */
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/process/triggers'), () => ({
    displayAllowList: ['v2GetDisplayState', 'v2SetDisplayState'],
    requestAllowList: ['v2GetRequestState'],
}) as unknown as typeof import('src/ts/process/triggers'))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { hotkeys: [], longPressToPopupEditor: false, showDeprecatedTriggerV1: true, showDeprecatedTriggerV2: true } },
    selIdState: { selId: 0 },
    ReloadGUIPointer: writable(0),
    alertStore: writable({ type: 'none', msg: '' }),
    disableHighlight: writable(false),
    popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
}))
vi.mock('src/ts/gui/guisize', () => ({
    textAreaSize: writable(0),
    textAreaTextSize: writable(1),
}))
vi.mock('src/ts/gui/highlight', () => ({
    highlighter: vi.fn(),
    getNewHighlightId: vi.fn(() => 1),
    removeHighlight: vi.fn(),
    AllCBS: ['random', 'randint'],
}))
vi.mock('src/ts/util', () => ({
    sleep: vi.fn(async () => {}),
    sortableOptions: { delay: 300, delayOnTouchOnly: true, filter: '.no-sort', onMove: () => true },
}))
vi.mock('src/ts/platform', () => ({ isMobile: false }))
vi.mock('src/ts/hotkey', () => ({ hotkeyMatches: vi.fn(() => false) }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertMd: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ openURL: vi.fn() }))
vi.mock('sortablejs', () => ({ default: { create: () => ({ destroy() {} }) } }))

import type { Component } from 'svelte'
import TriggerV1Data from 'src/lib/SideBars/Scripts/TriggerV1Data.svelte'
import { languageEnglish } from '../../../../lang/en'
import { v1ConditionTypeTemplate, v1EffectTypeTemplate } from '../triggerTemplates'
import {
    V1_CONDITION_SPECS,
    V1_CONDITION_TYPES,
    V1_CONDITION_TYPE_FIELD,
    V1_EFFECT_SPECS,
    V1_EFFECT_TYPES_ORDERED,
    V1_EFFECT_TYPE_FIELD,
    v1FieldShown,
    type V1Field,
} from '../triggerV1Specs'
import { mountBound, openV1Row, unmountAll } from './classicTriggerDriver.test-helpers.svelte'

afterEach(async () => {
    await unmountAll()
})

type Seen = { tag: 'text' } | { tag: 'select'; options: [string, string][] }

/** The controls of the opened classic row after its name input and type select, in document order. */
function classicControls(): Seen[] {
    const body = document.body.querySelector<HTMLElement>('.seperator')
    if (body === null) throw new Error('the classic row is not open')
    // A highlighted text area is a contenteditable element, not a textarea.
    const all = Array.from(body.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('select, input, textarea, [contenteditable="true"]')).slice(2)
    return all.map((control): Seen => {
        if (control instanceof HTMLSelectElement) return { tag: 'select', options: Array.from(control.options).map((option): [string, string] => [option.value, option.textContent?.trim() ?? '']) }
        return { tag: 'text' }
    })
}

const optionsOf = (field: V1Field): [string, string][] => (field.options ?? []).map((option): [string, string] => [option.value, String(languageEnglish[option.labelKey])])

function specControls(typeField: V1Field, fields: readonly V1Field[], element: Record<string, unknown>): Seen[] {
    const seen: Seen[] = [{ tag: 'select', options: optionsOf(typeField) }]
    for (const field of fields) {
        if (!v1FieldShown(field, element)) continue
        if (field.kind === 'enum') seen.push({ tag: 'select', options: optionsOf(field) })
        else seen.push({ tag: 'text' })
    }
    return seen
}

async function mountRow(conditions: unknown[], effect: unknown[]): Promise<void> {
    await unmountAll()
    mountBound(TriggerV1Data as unknown as Component<never>, { comment: 'Row', type: 'start', conditions, effect }, { idx: 0, lowLevelAble: true })
    await openV1Row()
}

describe('V-18 the condition specs equal the controls classic renders', () => {
    test.each(V1_CONDITION_TYPES.map((type) => [type]))('a %s condition', async (type) => {
        const element = v1ConditionTypeTemplate(type) as unknown as Record<string, unknown>
        await mountRow([structuredClone(element)], [])
        expect(classicControls()).toEqual(specControls(V1_CONDITION_TYPE_FIELD, V1_CONDITION_SPECS[type].fields, element))
    })

    test.each([['value', 'null'], ['value', 'true'], ['var', 'null'], ['var', 'true'], ['chatindex', 'null'], ['chatindex', 'true']])('a %s condition with the operator %s hides its value', async (type, operator) => {
        const element = { ...(v1ConditionTypeTemplate(type as 'value') as unknown as Record<string, unknown>), operator }
        await mountRow([structuredClone(element)], [])
        const spec = specControls(V1_CONDITION_TYPE_FIELD, V1_CONDITION_SPECS[type as 'value'].fields, element)
        expect(classicControls()).toEqual(spec)
        const full = specControls(V1_CONDITION_TYPE_FIELD, V1_CONDITION_SPECS[type as 'value'].fields, { ...element, operator: '=' })
        expect(spec.length).toBe(full.length - 1)
    })

    test('the condition type options are classic\'s, in its order', async () => {
        await mountRow([structuredClone(v1ConditionTypeTemplate('value'))], [])
        const first = classicControls()[0]
        expect(first).toEqual({ tag: 'select', options: optionsOf(V1_CONDITION_TYPE_FIELD) })
        expect((first as { options: [string, string][] }).options.map(([value]) => value)).toEqual(['value', 'exists', 'var', 'chatindex'])
    })
})

describe('V-18 the effect specs equal the controls classic renders', () => {
    test.each(V1_EFFECT_TYPES_ORDERED.map((type) => [type]))('a %s effect', async (type) => {
        const element = v1EffectTypeTemplate(type) as unknown as Record<string, unknown>
        await mountRow([], [structuredClone(element)])
        expect(classicControls()).toEqual(specControls(V1_EFFECT_TYPE_FIELD, V1_EFFECT_SPECS[type].fields, element))
    })

    test('the effect type options are classic\'s, in its order', async () => {
        await mountRow([], [structuredClone(v1EffectTypeTemplate('setvar'))])
        const first = classicControls()[0]
        expect(first).toEqual({ tag: 'select', options: optionsOf(V1_EFFECT_TYPE_FIELD) })
        expect((first as { options: [string, string][] }).options.map(([value]) => value)).toEqual([...V1_EFFECT_TYPES_ORDERED])
    })
})
