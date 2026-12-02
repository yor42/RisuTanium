// @vitest-environment jsdom
/**
 * TS33 a, b and d for the SC-10 Special, Low Level and Deprecated types, one row per type: adding and inserting through the sheet equals
 * the block rules, a changed field differs by exactly its key, and the rendered fields are the keys of the default effect.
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
// The real allow lists, cut to the effects these cells use: every Special type plus the insert-above probe.
vi.mock('../../ts/process/triggers', () => ({
    displayAllowList: ['v2GetDisplayState', 'v2SetDisplayState', 'v2Comment'],
    requestAllowList: ['v2GetRequestState', 'v2SetRequestState', 'v2GetRequestStateRole', 'v2SetRequestStateRole', 'v2GetRequestStateLength', 'v2Comment'],
}))
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from '../../lang/en'
import { corpusArray } from '../../ts/studio/edit/tests/triggerBlockCorpus.test-helpers'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { appendEffect, insertEffectBefore } from '../../ts/studio/edit/triggerV2Blocks'
import { v2DefaultEffect, type V2DefaultType } from '../../ts/studio/edit/triggerV2Defaults'
import { EFFECT_CATEGORIES, V2_EFFECT_SPECS, fieldLabelText, type EffectField } from '../../ts/studio/edit/triggerV2Specs'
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
const SPECIAL_LOW_DEPRECATED = (['Special', 'Low Level', 'Deprecated'].flatMap((key) => EFFECT_CATEGORIES.find((category) => category.key === key)?.types ?? [])) as readonly V2DefaultType[]
// Classic shows no form for it (spec 3.5): the one default key no field covers.
const UNSHOWN: Readonly<Record<string, readonly string[]>> = { v2GetLorebookCount: ['outputVar'] }
/** The event type whose allow list offers the type: the Special types belong to display and request events only. */
const eventTypeOf = (type: string): string => type.includes('Display') ? 'display' : type.includes('Request') ? 'request' : 'start'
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

async function start(effects: unknown[], eventType = 'start', lowLevelAccess = true): Promise<void> {
    rig = makeRig(db, [charWith({ lowLevelAccess, triggerscript: [HEADER(), { ...EVENT('E1', effects), type: eventType }, { ...EVENT('E2'), type: 'start' }] })], [], h)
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
    const category = EFFECT_CATEGORIES.find((entry) => (entry.types as readonly string[]).includes(type))!.key
    await vi.waitFor(() => { flushSync(); expect(document.querySelector(`[data-category="${category}"]`)).not.toBeNull() })
    const header = document.querySelector<HTMLElement>(`[data-category="${category}"]`)!
    if (header.getAttribute('aria-expanded') !== 'true') {
        header.click()
        await settle()
    }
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
    test('the three categories list the eighteen types the cells below run over', () => {
        expect(SPECIAL_LOW_DEPRECATED).toHaveLength(18)
    })

    test.each(SPECIAL_LOW_DEPRECATED.map((type) => [type]))('regression reproducer: %s added at the end', async (type) => {
        const base = corpusArray('W3') as triggerEffect[]
        await start(base, eventTypeOf(type))
        click('studio-scripts-effect-add')
        await pickType(type)
        await save()
        expect(steps(rig)).toBe(1)
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(appendEffect(base, v2DefaultEffect(type), { addElse: false })))
        rig.service.undo(A)
        await settle()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(base))
    })

    const base = corpusArray('W3') as triggerEffect[]
    test.each(SPECIAL_LOW_DEPRECATED.map((type) => [type]))('regression reproducer: %s inserted above the last row', async (type) => {
        await start(corpusArray('W3'), eventTypeOf(type))
        const last = base.length - 1
        await menuAction(last, 'insert-above')
        await pickType(type)
        await save()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(insertEffectBefore(base, last, v2DefaultEffect(type), { addElse: false })))
    })
})

/** How the test changes one field of a spec, and the key it must change. */
interface Touch { key: string; act: () => void }

function touchesOf(type: string): Touch[] {
    const touches: Touch[] = []
    for (const spec of V2_EFFECT_SPECS.get(type)!.fields) touches.push(...touchOf(type, spec))
    return touches
}

function touchOf(type: string, spec: EffectField): Touch[] {
    const out: Touch[] = []
    if (spec.kind === 'operand' || spec.kind === 'ifTarget') {
        out.push({ key: spec.typeKey!, act: () => chooseIn(typeSelect(spec.typeKey!), 'var') })
        out.push({ key: spec.key, act: () => typeField(spec.key, 'changed') })
    } else if (spec.kind === 'enum') {
        out.push({ key: spec.key, act: () => chooseIn(control(spec.key), spec.options!.find((option) => option.value !== (v2DefaultEffect(type as V2DefaultType) as Row)[spec.key])!.value) })
    } else if (spec.kind === 'bool') {
        out.push({ key: spec.key, act: () => { const box = control(spec.key); box.checked = !box.checked; box.dispatchEvent(new Event('change', { bubbles: true })); flushSync() } })
    } else if (spec.kind === 'eventName') {
        out.push({ key: spec.key, act: () => chooseIn(control(spec.key), 'E2') })
    } else {
        out.push({ key: spec.key, act: () => typeField(spec.key, 'changed') })
    }
    return out
}

describe('TS33 b: one changed field differs by exactly its key', () => {
    const cells = SPECIAL_LOW_DEPRECATED.flatMap((type) => touchesOf(type).map((touch) => [type, touch.key] as const))
    test.each(cells)('regression reproducer: %s, field %s', async (type, key) => {
        const original = { ...v2DefaultEffect(type) } as Row
        await start([original], eventTypeOf(type))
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

describe('TS33 d: the rendered fields are the keys of the default effect', () => {
    test.each(SPECIAL_LOW_DEPRECATED.map((type) => [type]))('regression reproducer: %s', async (type) => {
        await start([v2DefaultEffect(type)], eventTypeOf(type))
        await menuAction(0, 'edit')
        const shown = new Set<string>()
        for (const element of document.querySelectorAll<HTMLElement>('[data-part="studio-scripts-field"]')) shown.add(element.dataset.field!)
        for (const element of document.querySelectorAll<HTMLElement>('[data-type-field]')) shown.add(element.dataset.typeField!)
        const keys = Object.keys(v2DefaultEffect(type)).filter((key) => ![...['type', 'indent', 'endOfLoop'], ...(UNSHOWN[type] ?? [])].includes(key))
        expect([...shown].sort()).toEqual([...keys].sort())
        const noConfig = sheet()!.textContent!.includes(languageEnglish.noConfig)
        expect(noConfig).toBe(['v2SendAIprompt', 'v2GetLorebookCount'].includes(type))
    })
})

describe('classic field order and label keys of the Special, Low Level and Deprecated types', () => {
    const shape = (type: string): string[] => V2_EFFECT_SPECS.get(type)!.fields.map((entry) => `${entry.key}:${entry.labelKey}`)

    test('regression reproducer: field order and labels follow classic', () => {
        expect(shape('v2GetDisplayState')).toEqual(['outputVar:outputVar'])
        expect(shape('v2SetDisplayState')).toEqual(['value:value'])
        expect(shape('v2GetRequestState')).toEqual(['index:index', 'outputVar:outputVar'])
        expect(shape('v2SetRequestState')).toEqual(['index:index', 'value:value'])
        expect(shape('v2GetRequestStateRole')).toEqual(['index:index', 'outputVar:outputVar'])
        expect(shape('v2SetRequestStateRole')).toEqual(['index:index', 'value:value'])
        expect(shape('v2GetRequestStateLength')).toEqual(['outputVar:outputVar'])
        expect(shape('v2SendAIprompt')).toEqual([])
        expect(shape('v2ImgGen')).toEqual(['value:prompt', 'negValue:negPrompt', 'outputVar:outputVar'])
        expect(shape('v2CheckSimilarity')).toEqual(['source:source', 'value:value', 'outputVar:outputVar'])
        expect(shape('v2RunLLM')).toEqual(['value:prompt', 'model:model', 'streaming:streaming', 'outputVar:outputVar'])
        expect(shape('v2If')).toEqual(['source:varName', 'condition:condition', 'target:value'])
        expect(shape('v2ModifyLorebook')).toEqual(['target:target', 'value:value'])
        expect(shape('v2GetLorebook')).toEqual(['target:target', 'outputVar:outputVar'])
        expect(shape('v2GetLorebookCount')).toEqual([])
        expect(shape('v2GetLorebookEntry')).toEqual(['index:index', 'outputVar:outputVar'])
        expect(shape('v2SetLorebookActivation')).toEqual(['index:index', 'value:alwaysActive'])
        expect(shape('v2GetLorebookIndexViaName')).toEqual(['name:name', 'outputVar:outputVar'])
    })

    test('regression reproducer: the RunLLM model choice and the deprecated If conditions are the classic values', () => {
        const options = (type: string, key: string): string[] => V2_EFFECT_SPECS.get(type)!.fields.find((entry) => entry.key === key)!.options!.map((option) => `${option.value}:${option.labelKey}`)
        expect(options('v2RunLLM', 'model')).toEqual(['model:modelMain', 'submodel:modelSub'])
        expect(options('v2If', 'condition')).toEqual(['=:conditionEqual', '!=:conditionNotEqual', '>:conditionGreater', '<:conditionLess', '>=:conditionGreaterEqual', '<=:conditionLessEqual'])
    })

    test('regression reproducer: fieldLabelText resolves streaming to the classic checkbox label', () => {
        expect(fieldLabelText(languageEnglish, 'streaming')).toBe(languageEnglish.streaming)
    })
})

describe('TS33 f: an existing effect stays editable where the picker would not offer it', () => {
    test('regression reproducer: a Low Level effect with the flag off opens its fields', async () => {
        await start([v2DefaultEffect('v2RunLLM')], 'start', false)
        await menuAction(0, 'edit')
        expect(field('outputVar')).not.toBeNull()
        expect(field('model')).not.toBeNull()
    })

    test('regression reproducer: a Special effect in a start event opens its fields', async () => {
        await start([v2DefaultEffect('v2GetRequestState')])
        await menuAction(0, 'edit')
        expect(field('index')).not.toBeNull()
    })
})

describe('the deprecated If keeps the Else option', () => {
    test('regression reproducer: adding v2If with Else on equals appendEffect with addElse', async () => {
        const base = corpusArray('W3') as triggerEffect[]
        await start(base)
        click('studio-scripts-effect-add')
        await pickType('v2If')
        elseBox()!.checked = true
        elseBox()!.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        await save()
        expect(JSON.stringify(effectsOf())).toBe(JSON.stringify(appendEffect(base, v2DefaultEffect('v2If'), { addElse: true })))
    })
})
