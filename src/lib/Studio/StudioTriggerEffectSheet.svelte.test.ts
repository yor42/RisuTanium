// @vitest-environment jsdom
/**
 * The effect sheet over the real history service: the draft stays out of the owner until Save, one Save is one step, the
 * Else toggle follows the block rules, stored values of another shape survive an edit, a change elsewhere refuses the
 * Save, the sheet is modal and every route out releases what it held. Width is faked through `clientWidth`.
 */
import { flushSync, mount, unmount } from 'svelte'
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
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { SC5_EXTRA, SC5_FOREIGN, SC5_HOSTILE, SC5_RUNTRIGGER, SC5_STRING_INDENT, SC5_STRING_INDENT_EXPECTED, sc5ListOf } from '../../ts/studio/edit/tests/triggerSheetFixtures.test-helpers'
import { buildEventDelete, buildEventEffects, buildEventPaste, triggerRowRef } from '../../ts/studio/edit/triggerOps'
import { replaceEffect } from '../../ts/studio/edit/triggerV2Blocks'
import { v2DefaultEffect } from '../../ts/studio/edit/triggerV2Defaults'
import { elseBranchOf } from '../../ts/studio/edit/triggerV2Specs'
import type { triggerEffect, triggerEffectV2 } from '../../ts/process/triggers'
import { hasOpenShell } from '../Nexus/pattern/patternFocus'
import { STUDIO_HISTORY_STEP } from '../../ts/studio/historyStepContext'
import StudioTriggerEffectSheet from './StudioTriggerEffectSheet.svelte'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, keyOn, listBytes, makeRig, mountForm, part, parts, settle, steps, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const bytes = (): string => listBytes(db)
const effectsOf = (event = 1): Row[] => live()[event].effect as Row[]
const effectsNow = (event = 1): string => JSON.stringify(effectsOf(event))
const notice = (): string => part('studio-form-refusal')?.textContent ?? ''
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

/** Mounts the form over the list and selects event `selected`, so its effect list shows. */
async function start(list: unknown[], selected = 0, width = 600): Promise<void> {
    h.width = width
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h)
    await mountForm(rig)
    parts('studio-scripts-event-row')[selected].click()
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

const openEdit = (index: number): Promise<void> => menuAction(index, 'edit')

const field = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-part="studio-scripts-field"][data-field="${key}"]`)!
type AnyControl = HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement
/** The control that holds a field's value: its text box if it has one, else its select (an operand's type select is `typeSelect`). */
const control = (key: string): AnyControl => (field(key).querySelector<AnyControl>('textarea, input') ?? field(key).querySelector<AnyControl>('select'))!
const typeSelect = (key: string): HTMLSelectElement => document.querySelector<HTMLSelectElement>(`[data-type-field="${key}"]`)!
const elseBox = (): HTMLInputElement | null => part('studio-scripts-effect-sheet-else') as HTMLInputElement | null

function chooseIn(select: HTMLSelectElement, value: string): void {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

function typeIntoText(input: HTMLInputElement, value: string): void {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

/** Types into a text-like field, whichever control (single line or long text) the field uses. */
function typeField(key: string, value: string): void {
    const element = control(key)
    if (element instanceof HTMLTextAreaElement) typeInto(element, value)
    else typeIntoText(element, value)
}

async function save(): Promise<void> {
    click('studio-scripts-effect-sheet-save')
    await settle()
}

const SET_VAR = (): Row => ({ type: 'v2SetVar', var: 'a', value: '1', valueType: 'value', operator: '=', indent: 0 })
const eventWith = (effects: unknown[]): unknown[] => [HEADER(), EVENT('E1', effects)]

describe('TS13: the draft is a copy and Save is one step', () => {
    test('typing writes nothing, Cancel leaves the bytes, Save is one step equal to the block rule', async () => {
        await start(eventWith([SET_VAR()]))
        const before = bytes()
        await openEdit(0)
        typeField('value', 'typed')
        expect(bytes()).toBe(before)
        expect(h.count).toBe(0)
        click('studio-scripts-effect-sheet-cancel')
        await settle()
        expect(sheet()).toBeNull()
        expect(bytes()).toBe(before)
        expect(h.count).toBe(0)
        expect(steps(rig)).toBe(0)

        await openEdit(0)
        typeField('value', 'typed')
        typeIntoText(control('var'), 'b')
        await save()
        expect(steps(rig)).toBe(1)
        expect(h.count).toBe(1)
        const edited = { ...SET_VAR(), value: 'typed', var: 'b' }
        expect(effectsNow()).toBe(JSON.stringify(replaceEffect([SET_VAR()] as triggerEffect[], 0, edited as triggerEffectV2, { addElse: false })))
        rig.service.undo(A)
        await settle()
        expect(bytes()).toBe(JSON.stringify(eventWith([SET_VAR()])))
    })

    test('a Save with no change is no step, no mark and no line', async () => {
        await start(eventWith([SET_VAR()]))
        const before = bytes()
        await openEdit(0)
        await save()
        expect(sheet()).toBeNull()
        expect(steps(rig)).toBe(0)
        expect(h.count).toBe(0)
        expect(bytes()).toBe(before)
        expect(notice()).toBe('')
    })

    test('an outside write to the live effect does not change what the open sheet shows', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        const shown = (control('value') as HTMLTextAreaElement).value
        rig.service.objEdit(A, buildEventEffects(triggerRowRef(live(), 1)!, [{ ...SET_VAR(), value: 'outside' }] as triggerEffect[]).build)
        await settle()
        expect(sheet()).not.toBeNull()
        expect((control('value') as HTMLTextAreaElement).value).toBe(shown)
    })
})

describe('S1: the Else toggle follows the block rules', () => {
    const IF = (): Row => ({ ...v2DefaultEffect('v2IfAdvanced') })

    test('it is shown for an If only and starts off on a new effect', async () => {
        await start(eventWith([]))
        click('studio-scripts-effect-add')
        await vi.waitFor(() => { flushSync(); expect(document.querySelector('button[data-type="v2IfAdvanced"]')).not.toBeNull() })
        document.querySelector<HTMLButtonElement>('button[data-type="v2LoopNTimes"]')!.click()
        await settle()
        expect(elseBox()).toBeNull()
        click('studio-scripts-effect-sheet-cancel')
        await settle()
        click('studio-scripts-effect-add')
        await vi.waitFor(() => { flushSync(); expect(document.querySelector('button[data-type="v2IfAdvanced"]')).not.toBeNull() })
        document.querySelector<HTMLButtonElement>('button[data-type="v2IfAdvanced"]')!.click()
        await settle()
        expect(elseBox()!.checked).toBe(false)
        expect(elseBox()!.disabled).toBe(false)
        // The toggle is named by the shared add-else label, both as the control's accessible name and as its visible text.
        expect(elseBox()!.getAttribute('aria-label')).toBe(L.triggerInputLabels.addElse)
        expect(elseBox()!.closest('label')!.textContent!.trim()).toBe(L.triggerInputLabels.addElse)
    })

    test('an edit of an If with an Else starts on, an unrelated edit keeps the pair, turning it off removes the pair', async () => {
        const list = [IF(), { type: 'v2EndIndent', indent: 1 }, { type: 'v2Else', indent: 0 }, { type: 'v2EndIndent', indent: 1 }] as triggerEffect[]
        const ifAt = 0
        await start(eventWith(list))
        await openEdit(ifAt)
        expect(elseBox()!.checked).toBe(true)
        typeIntoText(control('source'), 'x')
        await save()
        expect(effectsOf().length).toBe(list.length)
        rig.service.undo(A)
        await settle()
        await openEdit(ifAt)
        elseBox()!.click()
        flushSync()
        await save()
        expect(effectsOf().length).toBe(list.length - 2)
        expect(effectsNow()).toBe(JSON.stringify(replaceEffect(list, ifAt, { ...(list[ifAt] as Row) } as triggerEffectV2, { addElse: false })))
    })

    test('an If with no matching End has the toggle disabled and other edits still save', async () => {
        const list = [{ ...IF() }] as triggerEffect[]
        await start(eventWith(list))
        await openEdit(0)
        expect(elseBox()!.disabled).toBe(true)
        typeIntoText(control('source'), 'x')
        await save()
        expect(steps(rig)).toBe(1)
        expect(effectsOf()[0].source).toBe('x')
        expect(effectsOf().length).toBe(1)
    })

    test.each(Object.keys(SC5_STRING_INDENT) as (keyof typeof SC5_STRING_INDENT)[])('S1b: %s string indents give the toggle state the block rules give and an unrelated edit changes no row count', async (name) => {
        const list = SC5_STRING_INDENT[name]() as triggerEffect[]
        expect(elseBranchOf(list, 0)).toBe(SC5_STRING_INDENT_EXPECTED[name])
        await start(eventWith(list))
        await openEdit(0)
        const state = SC5_STRING_INDENT_EXPECTED[name]
        expect(elseBox()!.disabled).toBe(state === 'noEnd')
        expect(elseBox()!.checked).toBe(state === 'else')
        typeIntoText(control('source'), 'x')
        await save()
        expect(effectsOf().length).toBe(list.length)
    })
})

describe('S2: the truthy condition', () => {
    test('choosing it sets the target to true and its type to value, and the target becomes a true / false / null select', async () => {
        await start(eventWith([{ ...v2DefaultEffect('v2IfAdvanced'), target: 'x', targetType: 'var' }]))
        await openEdit(0)
        expect(typeSelect('targetType')).not.toBeNull()
        chooseIn(control('condition'), '≡')
        expect(typeSelect('targetType')).toBeNull()
        const target = control('target') as unknown as HTMLSelectElement
        expect(target.tagName).toBe('SELECT')
        expect([...target.options].map((option) => option.value)).toEqual(['true', 'false', 'null'])
        expect(target.value).toBe('true')
        await save()
        const saved = effectsOf()[0]
        expect(saved.condition).toBe('≡')
        expect(saved.target).toBe('true')
        expect(saved.targetType).toBe('value')
    })

    test('leaving the truthy condition keeps the target as it was', async () => {
        await start(eventWith([{ ...v2DefaultEffect('v2IfAdvanced'), condition: '≡', target: 'null', targetType: 'value' }]))
        await openEdit(0)
        chooseIn(control('condition'), '=')
        await save()
        expect(effectsOf()[0].target).toBe('null')
        expect(effectsOf()[0].condition).toBe('=')
    })
})

describe('S3: the event-name choices', () => {
    test('rows 1..n in order, the current event included, an unnamed one labelled, a row the editor cannot read still listed, non-string names and non-object rows skipped', async () => {
        const list = SC5_RUNTRIGGER()
        await start(list)
        await openEdit(0)
        const select = control('target') as unknown as HTMLSelectElement
        const options = [...select.options].map((option) => [option.value, option.textContent])
        // A row with a non-string name or no object shape is skipped; a row whose effect list is unreadable still has its name, as classic lists it.
        expect(options).toEqual([['\u0000other', L.studioScriptsOtherType('Missing')], ['Caller', 'Caller'], ['', L.sidebarUi.unnamedTrigger], ['Last', 'Last'], ['Unholdable', 'Unholdable']])
    })

    test('a stored target not among the choices shows as another one and Save without touching keeps it', async () => {
        await start(SC5_RUNTRIGGER())
        await openEdit(0)
        const select = control('target') as unknown as HTMLSelectElement
        expect(select.options[select.selectedIndex].textContent).toBe(L.studioScriptsOtherType('Missing'))
        const before = bytes()
        await save()
        expect(bytes()).toBe(before)
        expect(steps(rig)).toBe(0)
    })

    test('a default empty target with an unnamed event present selects the unnamed event, and with none shows an empty extra option', async () => {
        await start([HEADER(), EVENT('E1', [v2DefaultEffect('v2RunTrigger')]), EVENT('E2')])
        await openEdit(0)
        const select = control('target') as unknown as HTMLSelectElement
        expect([...select.options].map((option) => option.textContent)).toEqual(['', 'E1', 'E2'])
        expect(select.options[select.selectedIndex].value).toBe('\u0000other')
        expect(select.textContent).not.toContain('Other: ')
    })
})

describe('S4: shown values and untouched keys', () => {
    test('an absent or foreign enum value shows an extra option, choosing it writes nothing and an absent valueType stays absent', async () => {
        await start(sc5ListOf([{ type: 'v2SetVar', var: 'a', value: 'b', operator: '^=', indent: 0 }]))
        await openEdit(0)
        const operator = control('operator') as unknown as HTMLSelectElement
        expect(operator.options[0].value).toBe('\u0000other')
        expect(operator.options[0].textContent).toBe(L.studioScriptsOtherType('^='))
        expect(typeSelect('valueType').options[0].textContent).toBe('')
        chooseIn(operator, '\u0000other')
        typeIntoText(control('var'), 'c')
        await save()
        const saved = effectsOf()[0]
        expect(saved.operator).toBe('^=')
        expect('valueType' in saved).toBe(false)
        expect(saved.var).toBe('c')
    })

    test('S4b: numbers show as digits and survive Save as numbers, typing makes a string, an object is shown and kept', async () => {
        await start(SC5_FOREIGN())
        await openEdit(0)
        expect((control('var') as HTMLInputElement).value).toBe('7')
        expect((control('value') as HTMLTextAreaElement).value).toBe('5')
        chooseIn(control('operator'), '+=')
        await save()
        expect(effectsOf()[0].var).toBe(7)
        expect(effectsOf()[0].value).toBe(5)
        expect(effectsOf()[0].operator).toBe('+=')
        await openEdit(0)
        typeIntoText(control('var'), '78')
        await save()
        expect(effectsOf()[0].var).toBe('78')
        expect(effectsOf()[0].value).toBe(5)

        await openEdit(2)
        expect((control('value') as HTMLInputElement).value).toBe('{"a":1}')
        const before = bytes()
        await save()
        expect(bytes()).toBe(before)
        expect(effectsOf()[2].value).toEqual({ a: 1 })
    })
})

describe('TS25-S: card strings render as text', () => {
    test('hostile names, targets and values create no element and show exactly', async () => {
        await start(SC5_HOSTILE())
        await openEdit(1)
        const select = control('target') as unknown as HTMLSelectElement
        expect([...select.options].map((option) => option.textContent)).toContain('<img src=x onerror=alert(1)>')
        expect([...select.options].map((option) => option.textContent)).toContain('"><svg onload=alert(3)>')
        expect(select.options[0].textContent).toBe(L.studioScriptsOtherType('<img src=x onerror=alert(2)>'))
        expect(sheet()!.querySelector('img, svg')).toBeNull()
        click('studio-scripts-effect-sheet-cancel')
        await settle()
        await openEdit(0)
        expect((control('value') as HTMLInputElement).value).toBe('"><svg onload=alert(1)>')
        expect(sheet()!.querySelector('img, svg')).toBeNull()
        click('studio-scripts-effect-sheet-cancel')
        await settle()
        // A foreign enum or operand type is shown as text in the extra option.
        await openEdit(2)
        expect((control('operator') as unknown as HTMLSelectElement).options[0].textContent).toBe(L.studioScriptsOtherType('<img src=x onerror=alert(4)>'))
        expect(typeSelect('valueType').options[0].textContent).toBe(L.studioScriptsOtherType('"><svg onload=alert(5)>'))
        // The panel's own icons are svg elements; hostile text would add an img or an element carrying an event handler.
        expect(sheet()!.querySelector('img, [onload], [onerror]')).toBeNull()
    })
})

describe('S5-E: the discard routes from the real focus', () => {
    test('focus starts inside the panel on the first field, and Esc sent from it closes the sheet without a step', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        await settle()
        expect(sheet()!.contains(document.activeElement)).toBe(true)
        expect(document.activeElement).toBe(control('var'))
        const before = bytes()
        // A changed draft: a route that commits instead of discarding would write it.
        typeIntoText(control('var'), 'typed')
        keyOn(document.activeElement as HTMLElement, 'Escape')
        await settle()
        expect(sheet()).toBeNull()
        expect(bytes()).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(h.count).toBe(0)
    })

    test('a noConfig type starts on Cancel, so a stray Enter never saves', async () => {
        await start(eventWith([v2DefaultEffect('v2Loop'), { type: 'v2EndIndent', indent: 1 }]))
        await openEdit(0)
        await settle()
        expect(document.activeElement).toBe(part('studio-scripts-effect-sheet-cancel'))
        expect(part('studio-scripts-effect-sheet-fields')!.textContent).toContain(L.noConfig)
    })

    test('the picker starts on its first enabled type', async () => {
        await start(eventWith([]))
        click('studio-scripts-effect-add')
        await vi.waitFor(() => { flushSync(); expect(document.querySelector('button[data-type]')).not.toBeNull() })
        await settle()
        expect(document.activeElement).toBe(document.querySelector('button[data-type]:not(:disabled)'))
    })

    test('Cancel and the scrim close it, a click inside the panel does not', async () => {
        await start(eventWith([SET_VAR()]))
        const before = bytes()
        await openEdit(0)
        sheet()!.click()
        flushSync()
        expect(sheet()).not.toBeNull()
        // A changed draft: a scrim that commits instead of discarding would write it.
        typeIntoText(control('var'), 'typed')
        sheet()!.parentElement!.click()
        await settle()
        expect(sheet()).toBeNull()
        expect(bytes()).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(h.count).toBe(0)
        await openEdit(0)
        click('studio-scripts-effect-sheet-cancel')
        await settle()
        expect(sheet()).toBeNull()
        expect(steps(rig)).toBe(0)
        expect(h.count).toBe(0)
    })
})

describe('S5-T: every route out releases the shell and the inert holds', () => {
    const noInert = (): boolean => document.querySelector('[inert]') === null

    test('while open the page behind is inert and the shell is held; Tab wraps inside the panel', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        await settle()
        expect(hasOpenShell()).toBe(true)
        expect(document.querySelector('[data-part="studio-scripts-effect-add"]')!.closest('[inert]')).not.toBeNull()
        const controls = [...sheet()!.querySelectorAll<HTMLElement>('input, select, textarea, button')].filter((element) => !element.hasAttribute('disabled'))
        controls[controls.length - 1].focus()
        const event = keyOn(controls[controls.length - 1], 'Tab')
        expect(event.defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(controls[0])
    })

    test.each(['cancel', 'escape', 'scrim', 'save', 'saveUnchanged', 'refusedSave', 'unmount'] as const)('route %s leaves no shell, no inert and focus on a live control', async (route) => {
        await start(eventWith([SET_VAR()]))
        const before = bytes()
        await openEdit(0)
        await settle()
        // The discard routes leave with a changed draft, so a route that commits instead would write it.
        if (route === 'cancel' || route === 'escape' || route === 'scrim') typeIntoText(control('var'), 'typed')
        if (route === 'cancel') click('studio-scripts-effect-sheet-cancel')
        else if (route === 'escape') keyOn(document.activeElement as HTMLElement, 'Escape')
        else if (route === 'scrim') sheet()!.parentElement!.click()
        else if (route === 'save') { typeIntoText(control('var'), 'z'); click('studio-scripts-effect-sheet-save') }
        else if (route === 'saveUnchanged') click('studio-scripts-effect-sheet-save')
        else if (route === 'refusedSave') {
            typeIntoText(control('var'), 'z')
            rig.service.objEdit(A, buildEventEffects(triggerRowRef(live(), 1)!, [{ ...SET_VAR(), value: 'outside' }] as triggerEffect[]).build)
            await settle()
            click('studio-scripts-effect-sheet-save')
        } else await unmountAll()
        await settle()
        expect(sheet()).toBeNull()
        expect(hasOpenShell()).toBe(false)
        expect(noInert()).toBe(true)
        if (route === 'cancel' || route === 'escape' || route === 'scrim') {
            expect(bytes()).toBe(before)
            expect(steps(rig)).toBe(0)
            expect(h.count).toBe(0)
        }
        if (route !== 'unmount') expect(document.activeElement).not.toBe(document.body)
    })
})

describe('S6: a change elsewhere refuses the Save', () => {
    const THREE = (): unknown[] => [HEADER(), EVENT('E1', [SET_VAR()]), EVENT('E2', [SET_VAR()]), EVENT('E3')]

    test('(i) an outside edit of the same event refuses, closes the sheet and shows the line', async () => {
        await start(THREE())
        await openEdit(0)
        typeIntoText(control('var'), 'z')
        rig.service.objEdit(A, buildEventEffects(triggerRowRef(live(), 1)!, [{ ...SET_VAR(), value: 'outside' }] as triggerEffect[]).build)
        await settle()
        const outside = effectsNow()
        await save()
        expect(sheet()).toBeNull()
        expect(effectsNow()).toBe(outside)
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
    })

    test('an Add refuses against the ref taken at the click', async () => {
        await start(THREE())
        click('studio-scripts-effect-add')
        await vi.waitFor(() => { flushSync(); expect(document.querySelector('button[data-type="v2Comment"]')).not.toBeNull() })
        rig.service.objEdit(A, buildEventEffects(triggerRowRef(live(), 1)!, [{ ...SET_VAR(), value: 'outside' }] as triggerEffect[]).build)
        await settle()
        document.querySelector<HTMLButtonElement>('button[data-type="v2Comment"]')!.click()
        await settle()
        const outside = effectsNow()
        await save()
        expect(effectsNow()).toBe(outside)
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
    })

    test('(ii) an outside edit of another event leaves the Save landing', async () => {
        await start(THREE())
        await openEdit(0)
        typeIntoText(control('var'), 'z')
        rig.service.objEdit(A, buildEventEffects(triggerRowRef(live(), 2)!, [{ ...SET_VAR(), value: 'outside' }] as triggerEffect[]).build)
        await settle()
        await save()
        expect(effectsOf(1)[0].var).toBe('z')
        expect(effectsOf(2)[0].value).toBe('outside')
        expect(notice()).toBe('')
    })

    test('(iii) an outside insert of an event above refuses the Save (strict index)', async () => {
        await start(THREE())
        await openEdit(0)
        typeIntoText(control('var'), 'z')
        rig.service.objEdit(A, buildEventPaste(triggerRowRef(live(), 1)!, [EVENT('N')]).build)
        await settle()
        const outside = bytes()
        await save()
        expect(bytes()).toBe(outside)
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
    })

    test('(iv) a menu opened before an outside edit refuses Insert above and Edit at Save', async () => {
        for (const action of ['insert-above', 'edit']) {
            await unmountAll()
            dropRig()
            await start(THREE())
            effectMenu(0).click()
            await settle()
            rig.service.objEdit(A, buildEventEffects(triggerRowRef(live(), 1)!, [{ ...SET_VAR(), value: 'outside' }] as triggerEffect[]).build)
            await settle()
            const outside = effectsNow()
            const item = document.querySelector<HTMLButtonElement>(`[data-menu="effect"] [data-action="${action}"]`)
            expect(item, action).not.toBeNull()
            item!.click()
            await settle()
            if (action === 'insert-above') {
                await vi.waitFor(() => { flushSync(); expect(document.querySelector('button[data-type="v2Comment"]')).not.toBeNull() })
                document.querySelector<HTMLButtonElement>('button[data-type="v2Comment"]')!.click()
                await settle()
            } else {
                typeIntoText(control('var'), 'z')
            }
            await save()
            expect(effectsNow(), action).toBe(outside)
            expect(notice(), action).toBe(L.studioScriptsChangedElsewhere)
        }
    })
})

describe('S8: editable ends while the sheet is open', () => {
    test('Save and every field are disabled, nothing is written and Cancel works', async () => {
        // The sheet mounted on its own with a live `editable`: the form's flag only changes through the owner's phase.
        const props = $state({ editable: true })
        const onsave = vi.fn()
        const oncancel = vi.fn()
        const host = document.createElement('div')
        document.body.appendChild(host)
        const app = mount(StudioTriggerEffectSheet, {
            target: host,
            props: {
                request: { kind: 'edit', index: 0 },
                effects: [SET_VAR()] as triggerEffect[],
                eventType: 'start',
                lowLevel: false,
                get editable() { return props.editable },
                readRows: () => eventWith([SET_VAR()]),
                opener: null,
                onsave,
                oncancel,
            },
        })
        try {
            flushSync()
            const controls = (): HTMLInputElement[] => [...sheet()!.querySelectorAll<HTMLInputElement>('[data-part="studio-scripts-field"] input, [data-part="studio-scripts-field"] select, [data-part="studio-scripts-field"] textarea')]
            expect(controls().length).toBeGreaterThan(0)
            expect(controls().some((element) => element.disabled)).toBe(false)
            props.editable = false
            await settle()
            expect(controls().filter((element) => !(element.disabled || element.readOnly)).map((element) => element.outerHTML)).toEqual([])
            expect((part('studio-scripts-effect-sheet-save') as HTMLButtonElement).disabled).toBe(true)
            click('studio-scripts-effect-sheet-save')
            await settle()
            expect(onsave).not.toHaveBeenCalled()
            click('studio-scripts-effect-sheet-cancel')
            expect(oncancel).toHaveBeenCalledTimes(1)
        } finally {
            await unmount(app)
            host.remove()
        }
    })

    test('the Else toggle of an If is disabled too', async () => {
        const props = $state({ editable: true })
        const list = [{ ...v2DefaultEffect('v2IfAdvanced') }, { type: 'v2EndIndent', indent: 1 }] as triggerEffect[]
        const host = document.createElement('div')
        document.body.appendChild(host)
        const app = mount(StudioTriggerEffectSheet, {
            target: host,
            props: {
                request: { kind: 'edit', index: 0 },
                effects: list,
                eventType: 'start',
                lowLevel: false,
                get editable() { return props.editable },
                readRows: () => eventWith(list),
                opener: null,
                onsave: vi.fn(),
                oncancel: vi.fn(),
            },
        })
        try {
            flushSync()
            expect(elseBox()!.disabled).toBe(false)
            props.editable = false
            await settle()
            expect(elseBox()!.disabled).toBe(true)
        } finally {
            await unmount(app)
            host.remove()
        }
    })
})

describe('S9: the selected event is deleted while the sheet is open', () => {
    test('the sheet closes and nothing is written by it', async () => {
        await start([HEADER(), EVENT('E1', [SET_VAR()]), EVENT('E2', [SET_VAR()]), EVENT('E3', [SET_VAR()])], 2)
        await openEdit(0)
        typeIntoText(control('var'), 'z')
        rig.service.objEdit(A, buildEventDelete([triggerRowRef(live(), 3)!]).build)
        await settle()
        expect(sheet()).toBeNull()
        expect(hasOpenShell()).toBe(false)
        expect(live().length).toBe(3)
        expect(live().every((row) => (row.effect as Row[]).every((effect) => effect.var !== 'z'))).toBe(true)
        expect(steps(rig)).toBe(1)
    })

    test('an outside delete of an earlier event leaves the sheet open and its Save is refused as changed elsewhere', async () => {
        await start([HEADER(), EVENT('E1', [SET_VAR()]), EVENT('E2', [SET_VAR()]), EVENT('E3', [SET_VAR()])], 1)
        await openEdit(0)
        typeIntoText(control('var'), 'z')
        rig.service.objEdit(A, buildEventDelete([triggerRowRef(live(), 1)!]).build)
        await settle()
        expect(sheet()).not.toBeNull()
        const outside = bytes()
        await save()
        expect(bytes()).toBe(outside)
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
    })
})

describe('S5-C: keys of a composition belong to the IME', () => {
    test('an Escape or Ctrl+K typed during a composition closes nothing', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        const area = control('value')
        for (const init of [{ key: 'Escape', isComposing: true }, { key: 'Escape', keyCode: 229 }, { key: 'k', ctrlKey: true, isComposing: true }]) {
            const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
            area.dispatchEvent(event)
            flushSync()
            expect(event.defaultPrevented).toBe(false)
            expect(sheet()).not.toBeNull()
        }
    })
})

describe('S10: a held composition reaches the draft before Save plans', () => {
    test('the composed text is saved', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        const area = control('value') as HTMLTextAreaElement
        area.focus()
        area.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        area.value = 'composed'
        area.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: true }))
        flushSync()
        await save()
        expect(effectsOf()[0].value).toBe('composed')
    })
})

describe('S5-F: the full-screen layer of a sheet field', () => {
    test('a history step offered by the screen above the sheet is not shown in the layer of a field', async () => {
        const host = document.createElement('div')
        document.body.appendChild(host)
        const app = mount(StudioTriggerEffectSheet, {
            target: host,
            context: new Map([[STUDIO_HISTORY_STEP, { step: () => false, can: () => true }]]),
            props: { request: { kind: 'edit', index: 0 }, effects: [SET_VAR()] as triggerEffect[], eventType: 'start', lowLevel: false, editable: true, readRows: () => eventWith([SET_VAR()]), opener: null, onsave: () => {}, oncancel: () => {} },
        })
        try {
            flushSync()
            field('value').querySelector<HTMLButtonElement>('[data-part="studio-lt-focus"]')!.click()
            await settle()
            expect(part('studio-lt-focus-layer')).not.toBeNull()
            expect(part('studio-lt-focus-undo')).toBeNull()
            expect(part('studio-lt-focus-redo')).toBeNull()
        } finally {
            await unmount(app)
            host.remove()
        }
    })

    test('it offers no history buttons and Esc closes that layer only', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        field('value').querySelector<HTMLButtonElement>('[data-part="studio-lt-focus"]')!.click()
        await settle()
        const layer = part('studio-lt-focus-layer')!
        expect(layer).not.toBeNull()
        expect(part('studio-lt-focus-undo')).toBeNull()
        expect(part('studio-lt-focus-redo')).toBeNull()
        keyOn(layer.querySelector<HTMLElement>('[data-part="studio-lt-focus-input"]')!, 'Escape')
        await settle()
        expect(part('studio-lt-focus-layer')).toBeNull()
        expect(sheet()).not.toBeNull()
    })
})

describe('TS30-S: the owner is removed while the sheet is open', () => {
    test('the character: the sheet goes, nothing is written, no shell and no inert hold stay', async () => {
        await start(eventWith([SET_VAR()]))
        await openEdit(0)
        typeIntoText(control('var'), 'z')
        db.db.characters.splice(0, 1)
        await settle()
        expect(sheet()).toBeNull()
        expect(hasOpenShell()).toBe(false)
        expect(document.querySelector('[inert]')).toBeNull()
        expect(steps(rig)).toBe(0)
    })

    test('the module: the same', async () => {
        h.width = 600
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', trigger: eventWith([SET_VAR()]) }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', chaId: null, moduleId: 'm1', slotIndex: 0 })
        parts('studio-scripts-event-row')[0].click()
        flushSync()
        await settle()
        await openEdit(0)
        db.db.modules.splice(0, 1)
        await settle()
        expect(sheet()).toBeNull()
        expect(hasOpenShell()).toBe(false)
        expect(document.querySelector('[inert]')).toBeNull()
    })
})

describe('TS33 f and A8: rejected effects stay editable', () => {
    test.each(['display', 'request'])('v2Loop, v2Command and v2RunTrigger in a %s event open the sheet and save one step', async (eventType) => {
        const effects = [v2DefaultEffect('v2Command'), v2DefaultEffect('v2RunTrigger'), v2DefaultEffect('v2Loop'), { type: 'v2EndIndent', indent: 1 }]
        await start([HEADER(), { ...EVENT('E1', effects), type: eventType }])
        await openEdit(0)
        expect(sheet()).not.toBeNull()
        typeField('value', 'cmd')
        await save()
        expect(steps(rig)).toBe(1)
        expect(effectsOf()[0].value).toBe('cmd')
        await openEdit(1)
        expect(sheet()).not.toBeNull()
        click('studio-scripts-effect-sheet-cancel')
        await settle()
        await openEdit(2)
        expect(sheet()).not.toBeNull()
    })
})

describe('A12 and the I-S1 text of a stored object', () => {
    test('SC5_EXTRA: an edit of one field keeps every other key, key order and foreign value', async () => {
        const list = SC5_EXTRA()
        await start(list)
        const original = JSON.stringify(list[1].effect)
        await openEdit(0)
        typeIntoText(control('var'), 'q')
        await save()
        const expected = (JSON.parse(original) as Row[])
        expected[0].var = 'q'
        expect(effectsNow()).toBe(JSON.stringify(expected))
    })
})

