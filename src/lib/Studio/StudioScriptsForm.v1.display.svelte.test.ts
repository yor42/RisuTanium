// @vitest-environment jsdom
/**
 * V-15: nothing the V1 editor shows becomes markup, and a stored value its options do not list is shown as the other entry.
 * Hostile text goes into a row name, field values, an unknown condition type, an unknown effect type and Lua code; each shows
 * as characters in a text node or a control value, no element is made from it and no handler runs. No sanitizer runs in this
 * editor, so the proof is that no element appears at all; jsdom is used because its parser is the one that would build the
 * elements. Condition elements that are not objects show their JSON as text with a Delete that lands, and a select whose
 * stored value is not listed shows the other entry (never the first option) and writes nothing when that entry is chosen.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 1200 }))
const db = $state({ db: { characters: [], modules: [], showDeprecatedTriggerV1: false } }) as LiveDb
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
const stores = { MobileGUI: writable(false), settingsOpen: writable(false), ReloadGUIPointer: writable(0), CharConfigSubMenu: writable(0), SettingsMenuIndex: writable(-1), botMakerMode: writable(false), sideBarStore: writable(false), frozenSaveKeysStore: writable([]) }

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
import { retireAssetToasts } from '../../ts/studio/edit/studioToasts'
import { V1 } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { charWith, dropRig, makeRig, mountForm, part, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
type Probe = { __probe?: number }
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]

// Three kinds of hostile text in one string: an image with a handler, a script element and an svg with a handler.
const RAW = '<img src=x onerror=window.__probe=1><script>window.__probe=2</script>"><svg onload=window.__probe=3>'

beforeEach(() => {
    ;(window as unknown as Probe).__probe = undefined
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

async function show(list: unknown[]): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h, false, retireAssetToasts)
    await mountForm(rig)
    document.querySelector<HTMLElement>('[data-part="studio-scripts-v1-row"][data-index="0"]')!.click()
    await settle()
}

function expectNoMarkup(): void {
    expect(document.querySelector('img')).toBeNull()
    expect(document.querySelector('script')).toBeNull()
    expect(document.querySelector('svg[onload]')).toBeNull()
    expect((window as unknown as Probe).__probe).toBeUndefined()
}

const item = (list: 'conditions' | 'effect', index: number): HTMLElement => document.querySelector<HTMLElement>(`[data-part="${list === 'conditions' ? 'studio-scripts-v1-conditions' : 'studio-scripts-v1-effects'}"][data-row="0"] > [data-index="${index}"]`)!
const fieldIn = (box: HTMLElement, name: string): HTMLElement | null => box.querySelector<HTMLElement>(`[data-part="studio-scripts-field"][data-field="${name}"]`)

describe('V-15 hostile text shows as characters', () => {
    const hostile = (): Row => V1(RAW, [
        { type: 'systemprompt', location: 'historyend', value: RAW },
        { type: `x${RAW}`, value: RAW },
        { type: 'triggerlua', code: RAW },
        { type: 'setvar', var: RAW, operator: '=', value: RAW },
    ])

    test('the row name, the field values, an unknown effect type and the Lua code', async () => {
        await show([{ ...hostile(), conditions: [{ type: 'var', var: RAW, operator: '=', value: RAW }, { type: `y${RAW}` }] }])
        expect(document.querySelector('[data-part="studio-scripts-v1-row"]')?.textContent).toContain(RAW)
        expect((fieldIn(item('effect', 0), 'value')!.querySelector('textarea') as HTMLTextAreaElement).value).toBe(RAW)
        expect((fieldIn(item('effect', 3), 'var')!.querySelector('input') as HTMLInputElement).value).toBe(RAW)
        expect((fieldIn(item('conditions', 0), 'var')!.querySelector('input') as HTMLInputElement).value).toBe(RAW)
        expect(item('effect', 1).textContent).toContain(L.studioScriptsUnknownEffect(`x${RAW}`))
        expect(item('effect', 2).textContent).toContain(RAW)
        expect(item('conditions', 1).textContent).toContain(L.studioScriptsOtherType(`y${RAW}`))
        expectNoMarkup()
    })
})

describe('V-15 conditions that are not editable', () => {
    const conditions = (): unknown[] => [{ type: 'weird' }, { type: 7 }, null, 'x', [1], { type: 'var', var: 'a', operator: '=', value: 'b' }]

    test('an unknown or non-string type shows the other-type text and a Delete, with no field', async () => {
        await show([{ ...V1('R'), conditions: conditions() }])
        for (const [index, text] of [[0, 'weird'], [1, '7']] as const) {
            const box = item('conditions', index)
            expect(box.textContent).toContain(L.studioScriptsOtherType(text))
            expect(box.querySelector('[data-part="studio-scripts-field"]')).toBeNull()
            expect(box.querySelector('[data-action="remove"]')).not.toBeNull()
        }
    })

    test('null, a string and an array show their JSON as text, each with a Delete that lands', async () => {
        await show([{ ...V1('R'), conditions: conditions() }])
        for (const [index, text] of [[2, 'null'], [3, '"x"'], [4, '[1]']] as const) {
            const box = item('conditions', index)
            expect(box.textContent).toContain(text)
            expect(box.querySelector('[data-part="studio-scripts-field"]')).toBeNull()
            expect(box.querySelector('[data-action="remove"]')).not.toBeNull()
        }
        item('conditions', 3).querySelector<HTMLButtonElement>('[data-action="remove"]')!.click()
        flushSync()
        await settle()
        expect(live()[0].conditions).toEqual([{ type: 'weird' }, { type: 7 }, null, [1], { type: 'var', var: 'a', operator: '=', value: 'b' }])
        expect(steps(rig)).toBe(1)
    })
})

describe('V-15 a stored value the options do not list', () => {
    const select = (box: HTMLElement | null): HTMLSelectElement => box!.querySelector('select') as HTMLSelectElement

    test('an operator, a location and a role show the other entry and not the first option', async () => {
        await show([{ ...V1('R'), conditions: [{ type: 'var', var: 'a', operator: '~', value: 'b' }], effect: [{ type: 'systemprompt', location: 'nowhere', value: '' }, { type: 'impersonate', role: 3, value: '' }] }])
        const cases: [HTMLElement | null, string][] = [
            [fieldIn(item('conditions', 0), 'operator'), L.studioScriptsOtherType('~')],
            [fieldIn(item('effect', 0), 'location'), L.studioScriptsOtherType('nowhere')],
            [fieldIn(item('effect', 1), 'role'), L.studioScriptsOtherType('3')],
        ]
        for (const [box, label] of cases) {
            const control = select(box)
            const first = control.options[0]
            expect(first.textContent).toBe(label)
            expect(control.selectedOptions[0]).toBe(first)
            expect(control.options.length).toBeGreaterThan(1)
        }
        // The value of an unlisted operator is not hidden, as classic shows it.
        expect(fieldIn(item('conditions', 0), 'value')).not.toBeNull()
        expectNoMarkup()
    })

    test('choosing the other entry writes nothing', async () => {
        await show([{ ...V1('R'), effect: [{ type: 'systemprompt', location: 'nowhere', value: '' }] }])
        const control = select(fieldIn(item('effect', 0), 'location'))
        control.value = control.options[0].value
        control.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        expect(steps(rig)).toBe(0)
        expect(live()[0].effect).toEqual([{ type: 'systemprompt', location: 'nowhere', value: '' }])
        expect(control.selectedOptions[0]).toBe(control.options[0])
        expect(part('studio-form-refusal')).toBeNull()
    })
})
