// @vitest-environment jsdom
/**
 * TS33 a to d, one row per Control type: adding and inserting through the sheet equals the block rules, a changed field
 * differs by exactly its key, unknown keys and key order survive, and the rendered fields are the keys of the default
 * effect. (TS33 e lives in `StudioScriptsForm.picker.svelte.test.ts` and TS33 f in `StudioTriggerEffectSheet.svelte.test.ts`.)
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 600 }))
const db = $state({ db: { characters: [], modules: [], showDeprecatedTriggerV1: false } }) as LiveDb
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
const stores = { MobileGUI: writable(false), settingsOpen: writable(false), ReloadGUIPointer: writable(0), CharConfigSubMenu: writable(0), SettingsMenuIndex: writable(-1), botMakerMode: writable(false), sideBarStore: writable(false), frozenSaveKeysStore: writable([]) }

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('../../ts/stores.svelte', () => ({
    get DBState() { return db },
    get popUpEditorStore() { return popUpEditorStore },
    get selIdState() { return { selId: 0 } },
    get QuickSettings() { return { open: true } },
    get MobileGUI() { return stores.MobileGUI },
    get settingsOpen() { return stores.settingsOpen },
    get ReloadGUIPointer() { return stores.ReloadGUIPointer },
    get CharConfigSubMenu() { return stores.CharConfigSubMenu },
    get SettingsMenuIndex() { return stores.SettingsMenuIndex },
    get botMakerMode() { return stores.botMakerMode },
    get sideBarStore() { return stores.sideBarStore },
    get frozenSaveKeysStore() { return stores.frozenSaveKeysStore },
}))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => h.count, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../ts/process/triggers', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from '../../lang/en'
import { corpusArray } from '../../ts/studio/edit/tests/triggerBlockCorpus.test-helpers'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { SC5_EXTRA } from '../../ts/studio/edit/tests/triggerSheetFixtures.test-helpers'
import { appendEffect, insertEffectBefore } from '../../ts/studio/edit/triggerV2Blocks'
import { v2DefaultEffect, type V2DefaultType } from '../../ts/studio/edit/triggerV2Defaults'
import { EFFECT_CATEGORIES, V2_EFFECT_SPECS, type EffectField } from '../../ts/studio/edit/triggerV2Specs'
import type { triggerEffect } from '../../ts/process/triggers'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const bytes = (): string => listBytes(db)
const effectsOf = (): Row[] => live()[1].effect as Row[]
// An absent category yields no cells at import; the guard test below then fails on an assertion, not on a collection error.
const CONTROL = (EFFECT_CATEGORIES.find((category) => category.key === 'Control')?.types ?? []) as readonly V2DefaultType[]
const sheet = (): HTMLElement | null => part('studio-scripts-effect-sheet')

beforeEach(() => {
    setStudioEnabled(true)
    resetToastHostForTests()
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => h.width })
})

afterEach(async () => {
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
})

async function start(effects: unknown[]): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: [HEADER(), { ...EVENT('E1', effects), type: 'start' }, { ...EVENT('E2'), type: 'start' }] })], [], h)
    await mountForm(rig)
    parts('studio-scripts-event-row')[0].click()
    flushSync()
    await settle()
}

const effectMenu = (index: number): HTMLElement => document.querySelector<HTMLElement>(`[data-part="studio-scripts-effect-menu"][data-index="${index}"]`)!

async function menuAction(index: number, action: string): Promise<void> {
    effectMenu(index).click()
    await settle()
    document.querySelector<HTMLButtonElement>(`[data-menu="effect"] [data-action="${action}"]`)!.click()
    await settle()
}

async function pickType(type: string): Promise<void> {
    await vi.waitFor(() => { flushSync(); expect(document.querySelector(`button[data-type="${type}"]`)).not.toBeNull() })
    document.querySelector<HTMLButtonElement>(`button[data-type="${type}"]`)!.click()
    await settle()
}

const field = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-part="studio-scripts-field"][data-field="${key}"]`)!
type AnyControl = HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement
const control = (key: string): AnyControl => (field(key).querySelector<AnyControl>('textarea, input') ?? field(key).querySelector<AnyControl>('select'))!
const typeSelect = (key: string): HTMLSelectElement => document.querySelector<HTMLSelectElement>(`[data-type-field="${key}"]`)!
const elseBox = (): HTMLInputElement | null => part('studio-scripts-effect-sheet-else') as HTMLInputElement | null

function chooseIn(select: HTMLSelectElement, value: string): void {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

function typeField(key: string, value: string): void {
    const element: HTMLElement = control(key)
    if (element instanceof HTMLTextAreaElement) typeInto(element, value)
    else if (element instanceof HTMLInputElement) {
        element.value = value
        element.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
    }
}

async function save(): Promise<void> {
    click('studio-scripts-effect-sheet-save')
    await settle()
}

/** The keys whose stored values differ between two effects, counting an added or dropped key. */
const diffKeys = (before: Row, after: Row): string[] => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))

describe('TS33 a: adding and inserting equal the block rules', () => {
    test('the Control category lists the twelve types the cells below run over', () => {
        expect(CONTROL).toHaveLength(12)
    })

    test.each(CONTROL.map((type) => [type]))('regression reproducer: %s added at the end', async (type) => {
        const base = corpusArray('W3') as triggerEffect[]
        await start(base)
        click('studio-scripts-effect-add')
        await pickType(type)
        await save()
        expect(steps(rig)).toBe(1)
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(appendEffect(base, v2DefaultEffect(type), { addElse: false })))
        rig.service.undo(A)
        await settle()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(base))
    })

    test('regression reproducer: v2IfAdvanced added with the Else toggle on', async () => {
        const base = corpusArray('W3') as triggerEffect[]
        await start(base)
        click('studio-scripts-effect-add')
        await pickType('v2IfAdvanced')
        elseBox()!.click()
        flushSync()
        await save()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(appendEffect(base, v2DefaultEffect('v2IfAdvanced'), { addElse: true })))
    })

    const base = corpusArray('W3') as triggerEffect[]
    test.each(base.map((_, index) => [index, String((base[index] as Row).type)]))('regression reproducer: above row %i (%s) inserts the default v2Comment as the block rule does', async (index) => {
        await start(corpusArray('W3'))
        await menuAction(index, 'insert-above')
        await pickType('v2Comment')
        await save()
        expect(steps(rig)).toBe(1)
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(insertEffectBefore(base, index, v2DefaultEffect('v2Comment'), { addElse: false })))
    })

    test.each(CONTROL.map((type) => [type]))('regression reproducer: %s inserted above the last row', async (type) => {
        await start(corpusArray('W3'))
        const last = base.length - 1
        await menuAction(last, 'insert-above')
        await pickType(type)
        await save()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(insertEffectBefore(base, last, v2DefaultEffect(type), { addElse: false })))
    })

    test('regression reproducer: an inserted If with Else on equals the block rule', async () => {
        await start(corpusArray('W3'))
        await menuAction(0, 'insert-above')
        await pickType('v2IfAdvanced')
        elseBox()!.click()
        flushSync()
        await save()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(insertEffectBefore(base, 0, v2DefaultEffect('v2IfAdvanced'), { addElse: true })))
    })
})

/** How the test changes one field of a spec, and the key it must change. */
interface Touch { key: string; act: () => void }

function touchesOf(type: string): Touch[] {
    const touches: Touch[] = []
    for (const spec of V2_EFFECT_SPECS.get(type)!.fields) touches.push(...touchOf(spec))
    return touches
}

function touchOf(spec: EffectField): Touch[] {
    const out: Touch[] = []
    if (spec.kind === 'operand' || spec.kind === 'ifTarget') {
        out.push({ key: spec.typeKey!, act: () => chooseIn(typeSelect(spec.typeKey!), 'var') })
        out.push({ key: spec.key, act: () => typeField(spec.key, 'changed') })
    } else if (spec.kind === 'enum') {
        out.push({ key: spec.key, act: () => chooseIn(control(spec.key), spec.options!.find((option) => option.value !== '=' && option.value !== '≡')!.value) })
    } else if (spec.kind === 'eventName') {
        out.push({ key: spec.key, act: () => chooseIn(control(spec.key), 'E2') })
    } else {
        out.push({ key: spec.key, act: () => typeField(spec.key, 'changed') })
    }
    return out
}

describe('TS33 b: one changed field differs by exactly its key', () => {
    const cells = CONTROL.flatMap((type) => touchesOf(type).map((touch) => [type, touch.key] as const))
    test.each(cells)('regression reproducer: %s, field %s', async (type, key) => {
        const original = { ...v2DefaultEffect(type) } as Row
        await start([original, ...(type === 'v2IfAdvanced' ? [{ type: 'v2EndIndent', indent: 1 }] : [])])
        const before = bytes()
        await menuAction(0, 'edit')
        touchesOf(type).find((touch) => touch.key === key)!.act()
        await save()
        expect(steps(rig)).toBe(1)
        expect(diffKeys(original, effectsOf()[0])).toEqual([key])
        rig.service.undo(A)
        await settle()
        expect(bytes()).toBe(before)
    })
})

describe('TS33 c: unknown keys, key order and foreign values survive an edit', () => {
    const EDITS: readonly (string | null)[] = ['var', 'var', 'outputVar', 'source', 'value', 'value', 'source', null, 'value']
    test.each(EDITS.map((key, index) => [index, key] as const))('regression reproducer: SC5_EXTRA effect %i, edit of %s', async (index, key) => {
        const list = SC5_EXTRA()
        await start(list[1].effect as unknown[])
        const original = JSON.stringify(list[1].effect)
        await menuAction(index, 'edit')
        if (key === null) {
            await save()
            expect(JSON.stringify(effectsOf())).toBe(original)
            expect(steps(rig)).toBe(0)
            return
        }
        typeField(key, 'q')
        await save()
        const expected = JSON.parse(original) as Row[]
        expected[index][key] = 'q'
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(expected))
    })
})

describe('TS33 d: the rendered fields are the keys of the default effect', () => {
    test.each(CONTROL.map((type) => [type]))('regression reproducer: %s', async (type) => {
        await start([v2DefaultEffect(type), ...(type === 'v2IfAdvanced' ? [{ type: 'v2EndIndent', indent: 1 }] : [])])
        await menuAction(0, 'edit')
        const shown = new Set<string>()
        for (const element of document.querySelectorAll<HTMLElement>('[data-part="studio-scripts-field"]')) shown.add(element.dataset.field!)
        for (const element of document.querySelectorAll<HTMLElement>('[data-type-field]')) shown.add(element.dataset.typeField!)
        const keys = Object.keys(v2DefaultEffect(type)).filter((key) => !['type', 'indent', 'endOfLoop'].includes(key))
        expect([...shown].sort()).toEqual([...keys].sort())
        const noConfig = sheet()!.textContent!.includes(languageEnglish.noConfig)
        expect(noConfig).toBe(['v2Loop', 'v2BreakLoop', 'v2StopTrigger'].includes(type))
    })
})
