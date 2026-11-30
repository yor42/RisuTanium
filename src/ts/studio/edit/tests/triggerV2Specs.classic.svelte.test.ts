// @vitest-environment jsdom

/**
 * S12, the drift guard for `triggerV2Specs.ts`: the real classic `TriggerV2List` is mounted unchanged in jsdom, and
 * (1) the categories and types its add picker offers must equal `EFFECT_CATEGORIES`, and (2) for each Control type the
 * accessible names of the controls of its edit form, in document order, must equal the names the spec's fields give
 * (label, operand type select, Else checkbox). Both live in classic's component data, so a change on either side
 * fails here. Compatibility guard: classic is unchanged, so it passes before and after a correct change.
 */
import { writable } from 'svelte/store'
import { afterAll, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/process/triggers'), () => ({
    displayAllowList: ['v2GetDisplayState', 'v2SetDisplayState'],
    requestAllowList: ['v2GetRequestState', 'v2SetRequestState', 'v2GetRequestStateRole', 'v2SetRequestStateRole', 'v2GetRequestStateLength'],
}) as unknown as typeof import('src/ts/process/triggers'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { showDeprecatedTriggerV2: true, showDeprecatedTriggerV1: true } as unknown as Record<string, unknown> })
    const selId = $state({ selId: 0 })
    return {
        DBState: state,
        selIdState: selId,
        alertStore: writable({ type: 'none', msg: '' }),
        disableHighlight: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertMd: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/util'))

import type { Component } from 'svelte'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import TriggerV2List from 'src/lib/SideBars/Scripts/TriggerV2List.svelte'
import { EFFECT_CATEGORIES, V2_EFFECT_SPECS, type EffectField } from '../triggerV2Specs'
import { v2DefaultEffect } from '../triggerV2Defaults'
import {
    buttonByText, categoryButtons, categoryLabelOf, chooseCategory, contextMenuOnRow, mountBound, mountV2Events, openPicker,
    openV2Panel, typeButtons, typeLabelOf, unmountAll, v2ListWith, type V2EventKind,
} from './classicTriggerDriver.test-helpers.svelte'

vi.setConfig({ testTimeout: 60_000 })

afterAll(async () => {
    await unmountAll()
})

const COMPONENT = TriggerV2List as unknown as Component<never>
const labels = language.triggerInputLabels as Record<string, string>

/** Category label to the labels of its type buttons, over every category the picker of this event kind shows. */
async function offeredByCategory(kind: V2EventKind): Promise<Map<string, string[]>> {
    await unmountAll()
    mountBound(COMPONENT, v2ListWith(kind), { lowLevelAble: true })
    await openV2Panel()
    await openPicker()
    const found = new Map<string, string[]>()
    const count = categoryButtons().length
    for (let c = 0; c < count; c++) {
        if (categoryButtons().length === 0) await openPicker()
        const label = categoryLabelOf(categoryButtons()[c])
        await chooseCategory(c)
        found.set(label, typeButtons().map(typeLabelOf))
    }
    return found
}

describe('S12 categories against the classic picker', () => {
    test('compatibility guard: the union over manual, display and request events is exactly EFFECT_CATEGORIES', async () => {
        const union = new Map<string, Set<string>>()
        for (const kind of ['manual', 'display', 'request'] as const) {
            for (const [label, types] of await offeredByCategory(kind)) {
                const known = union.get(label) ?? new Set<string>()
                for (const type of types) known.add(type)
                union.set(label, known)
            }
        }
        const expected = EFFECT_CATEGORIES.map((category) => ({
            label: language.triggerCategories[category.key] || category.key,
            types: category.types.map((type) => String(language.triggerDesc[type])).sort(),
        }))
        expect([...union.keys()].sort()).toEqual(expected.map((category) => category.label).sort())
        for (const category of expected) expect([...union.get(category.label)!].sort(), category.label).toEqual(category.types)
    })
})

/** The accessible name of a control: its `aria-labelledby` targets' text, else its `aria-label`. */
function nameOf(control: Element): string {
    const ids = control.getAttribute('aria-labelledby')
    if (ids) {
        return ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim()
    }
    return control.getAttribute('aria-label')?.trim() ?? ''
}

/** The names of the form controls between the title and the Save button of classic's open edit form, in document order. */
function classicNames(type: string): string[] {
    const title = Array.from(document.body.querySelectorAll('h2')).find((h2) => h2.textContent?.trim() === String(language.triggerDesc[type]))
    if (!title) throw new Error('edit form title not found: ' + type)
    const save = buttonByText(language.uiCommon.save)
    const controls = Array.from(document.body.querySelectorAll('input, textarea, select, [contenteditable="true"]')).filter((control) =>
        Boolean(title.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING)
        && Boolean(save.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_PRECEDING))
    return controls.map(nameOf)
}

const operandName = (label: string): string => fillLang(language.triggerInputLabels.operandType, { label })

/** The names the spec's fields give, in field order. Operand: its type select, then the value. */
function specNames(type: string, condition = '='): string[] {
    const names: string[] = []
    const add = (field: EffectField): void => {
        const label = labels[field.labelKey]
        if (field.kind === 'operand') names.push(operandName(label), label)
        else if (field.kind === 'ifTarget') {
            if (condition === '≡') names.push(label)
            else names.push(operandName(label), label)
        } else names.push(label)
    }
    for (const field of V2_EFFECT_SPECS.get(type)!.fields) add(field)
    if (type === 'v2IfAdvanced') names.push(language.triggerInputLabels.addElse)
    return names
}

describe('S12 edit forms against the spec fields', () => {
    test.each(Array.from(V2_EFFECT_SPECS.keys()).map((type) => [type]))('compatibility guard: classic %s form names the controls the spec lists', async (type) => {
        await mountV2Events(COMPONENT, [v2DefaultEffect(type as Parameters<typeof v2DefaultEffect>[0])])
        await contextMenuOnRow(0, language.edit)
        expect(classicNames(type)).toEqual(specNames(type))
    })

    test('compatibility guard: with the truthy condition classic shows one select for the target', async () => {
        await mountV2Events(COMPONENT, [{ ...v2DefaultEffect('v2IfAdvanced'), condition: '≡', target: 'true' }])
        await contextMenuOnRow(0, language.edit)
        expect(classicNames('v2IfAdvanced')).toEqual(specNames('v2IfAdvanced', '≡'))
    })
})
