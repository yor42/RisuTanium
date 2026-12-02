// @vitest-environment jsdom
/**
 * The V1 editor of the scripts form over the real history service and the real toast host. Every cell mounts the form
 * and drives its controls; expected values come from the language table and literals written as classic writes them, so
 * nothing here imports the editor's own spec module. Lists come from the shared fixtures, which the card decoder keeps as
 * written (see the form's card fixture suite).
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0, width: 1200 }))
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
import { retireAssetToasts } from '../../ts/studio/edit/studioToasts'
import { buildV1Field, triggerRowRef } from '../../ts/studio/edit/triggerOps'
import { MIXED_V1_CODE, MIXED_V1_HEADER, MIXED_V1_LUA, NON_OBJECT_X, V1, V1_LUA_SECOND } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { resetToastHostForTests, toastHost } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import { A, charWith, dropRig, keyOn, listBytes, makeRig, mountForm, moduleKey, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const bytes = (): string => listBytes(db)
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

async function start(list: unknown[], over: Record<string, unknown> = {}): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list, ...over })], [], h, false, retireAssetToasts)
    await mountForm(rig)
}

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

// ---------------------------------------------------------------- helpers

const rowButton = (index: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-v1-row"][data-index="${index}"]`)
const rowAction = (name: 'move-up' | 'move-down' | 'delete', index: number): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(`[data-action="${name}"][data-index="${index}"]`)
const listItem = (list: 'conditions' | 'effect', row: number, index: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="${list === 'conditions' ? 'studio-scripts-v1-conditions' : 'studio-scripts-v1-effects'}"][data-row="${row}"] > [data-index="${index}"]`)
const itemAction = (list: 'conditions' | 'effect', row: number, index: number, name: 'move-up' | 'move-down' | 'remove'): HTMLButtonElement | null => listItem(list, row, index)?.querySelector<HTMLButtonElement>(`[data-action="${name}"]`) ?? null
const rowField = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-field"][data-field="${name}"]:not([data-list])`)
const itemField = (list: 'conditions' | 'effect', index: number, name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-part="studio-scripts-field"][data-list="${list}"][data-index="${index}"][data-field="${name}"]`)
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
const controlOf = (box: HTMLElement | null): Control => {
    const control = box?.querySelector<Control>('input, select, textarea')
    if (!control) throw new Error('no control')
    return control
}
const fieldKeys = (list: 'conditions' | 'effect', index: number): string[] => Array.from(listItem(list, 0, index)?.querySelectorAll<HTMLElement>('[data-part="studio-scripts-field"]') ?? []).map((box) => box.dataset.field ?? '')
const notice = (): string | null => part('studio-form-refusal')?.textContent ?? null
const toastTexts = (): string[] => toastHost.visible.map((toast) => toast.text)

async function openRow(index: number): Promise<void> {
    rowButton(index)?.click()
    await settle()
}

async function press(button: HTMLElement | null): Promise<void> {
    if (button === null) throw new Error('no button')
    button.click()
    await settle()
}

function typeIn(control: Control, text: string): void {
    control.focus()
    control.value = text
    control.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    flushSync()
}

function blur(control: Control): void {
    control.blur()
    flushSync()
}

async function edit(control: Control, text: string): Promise<void> {
    typeIn(control, text)
    blur(control)
    await settle()
}

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}

const focusedWithin = (selector: string): boolean => document.activeElement?.closest(selector) != null

// ---------------------------------------------------------------- classic's templates, written out

const COND_TEMPLATE: Record<string, Row> = {
    value: { type: 'value', var: '', value: '', operator: '=' },
    var: { type: 'var', var: '', value: '', operator: '=' },
    exists: { type: 'exists', value: '', type2: 'loose', depth: 3 },
    chatindex: { type: 'chatindex', value: '', operator: '=' },
}

const EFFECT_TEMPLATE: Record<string, Row> = {
    systemprompt: { type: 'systemprompt', value: '', location: 'historyend' },
    setvar: { type: 'setvar', var: '', value: '', operator: '=' },
    impersonate: { type: 'impersonate', role: 'char', value: '' },
    command: { type: 'command', value: '' },
    stop: { type: 'stop' },
    runtrigger: { type: 'runtrigger', value: '' },
    runLLM: { type: 'runLLM', value: '', inputVar: '' },
    checkSimilarity: { type: 'checkSimilarity', source: '', value: '', inputVar: '' },
    showAlert: { type: 'showAlert', alertType: 'normal', value: '', inputVar: '' },
    extractRegex: { type: 'extractRegex', value: '', regex: '', flags: '', inputVar: '', result: '' },
    runImgGen: { type: 'runImgGen', value: '', negValue: '', inputVar: '' },
    sendAIprompt: { type: 'sendAIprompt' },
    cutchat: { type: 'cutchat', start: '', end: '' },
    modifychat: { type: 'modifychat', value: '', index: '' },
    runAxLLM: { type: 'runAxLLM', value: '', inputVar: '' },
}

// The fields classic shows per effect type, in its order; `enum` carries the option values in classic's order.
const EFFECT_FIELDS: Record<string, [string, 'text' | 'enum', string[]?][]> = {
    systemprompt: [['location', 'enum', ['start', 'historyend', 'promptend']], ['value', 'text']],
    setvar: [['var', 'text'], ['operator', 'enum', ['=', '+=', '-=', '*=', '/=']], ['value', 'text']],
    impersonate: [['role', 'enum', ['user', 'char']], ['value', 'text']],
    command: [['value', 'text']],
    stop: [],
    runtrigger: [['value', 'text']],
    runLLM: [['value', 'text'], ['inputVar', 'text']],
    checkSimilarity: [['source', 'text'], ['value', 'text'], ['inputVar', 'text']],
    showAlert: [['alertType', 'enum', ['normal', 'error', 'input', 'select']], ['value', 'text'], ['inputVar', 'text']],
    extractRegex: [['value', 'text'], ['regex', 'text'], ['flags', 'text'], ['result', 'text'], ['inputVar', 'text']],
    runImgGen: [['value', 'text'], ['negValue', 'text'], ['inputVar', 'text']],
    sendAIprompt: [],
    cutchat: [['start', 'text'], ['end', 'text']],
    modifychat: [['index', 'text'], ['value', 'text']],
    runAxLLM: [['value', 'text'], ['inputVar', 'text']],
}

const COND_FIELDS: Record<string, [string, 'text' | 'enum' | 'number', string[]?][]> = {
    value: [['var', 'text'], ['operator', 'enum', ['true', '=', '!=', '>', '<', '>=', '<=', 'null']], ['value', 'text']],
    var: [['var', 'text'], ['operator', 'enum', ['true', '=', '!=', '>', '<', '>=', '<=', 'null']], ['value', 'text']],
    exists: [['type2', 'enum', ['loose', 'strict', 'regex']], ['value', 'text'], ['depth', 'number']],
    chatindex: [['operator', 'enum', ['true', '=', '!=', '>', '<', '>=', '<=', 'null']], ['value', 'text']],
}

const ONE = (over: Row = {}): Row => ({ ...V1('Row'), ...over })

// ---------------------------------------------------------------- V-1 Add row

describe('V-1 Add row, and one editor instance for the empty and the V1 body', () => {
    test('on an empty list it lands one step with an exact undo, focuses the new comment and keeps the list node', async () => {
        await start([])
        expect(part('studio-scripts-form')?.textContent).toContain(L.studioScriptsModeEmpty)
        const list = part('studio-scripts-v1-list')
        const add = part('studio-scripts-v1-add-row')
        expect(list).not.toBeNull()
        await press(add)
        expect(steps(rig)).toBe(1)
        expect(live()).toEqual([{ comment: '', type: 'start', conditions: [], effect: [] }])
        expect(part('studio-scripts-v1-list')).toBe(list)
        expect(part('studio-scripts-v1-add-row')).toBe(add)
        expect(part('studio-scripts-form')?.textContent).toContain(L.triggerV1Warning)
        await vi.waitFor(() => expect(focusedWithin('[data-field="comment"]')).toBe(true))
        expect(rig.service.undo(A)).toEqual({ ok: true })
        await settle()
        expect(bytes()).toBe('[]')
        expect(part('studio-scripts-v1-list')).toBe(list)
        expect(part('studio-scripts-form')?.textContent).toContain(L.studioScriptsModeEmpty)
    })

    test('on a V1 list it appends one row', async () => {
        await start([V1('R0')])
        await press(part('studio-scripts-v1-add-row'))
        expect(steps(rig)).toBe(1)
        expect(live()).toHaveLength(2)
        expect(live()[0]).toEqual(V1('R0'))
    })

    test('on a module with no trigger key it writes the slot', async () => {
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod' }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        await press(part('studio-scripts-v1-add-row'))
        expect(db.db.modules[0].trigger).toEqual([{ comment: '', type: 'start', conditions: [], effect: [] }])
        expect(rig.service.view(moduleKey('m1')).done).toHaveLength(1)
    })
})

// ---------------------------------------------------------------- V-2 Delete

describe('V-2 Delete', () => {
    test('asks nothing, lands one step, records a v1 item and Restore works after a later step', async () => {
        await start([V1('A'), V1('B')])
        await press(rowAction('delete', 0))
        expect(steps(rig)).toBe(1)
        expect(part('studio-scripts-confirm')).toBeNull()
        expect(live()).toEqual([V1('B')])
        const items = rig.service.view(A).deleted
        expect(items).toHaveLength(1)
        expect(toastTexts()).toEqual([L.studioScriptsRowRemoved('A')])
        await press(part('studio-scripts-v1-add-row'))
        expect(steps(rig)).toBe(2)
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(live().map((row) => row.comment)).toEqual(['A', 'B', ''])
        expect(toastTexts()[0]).toBe(L.studioScriptsRowRestored)
    })

    test('deleting the last row focuses Add row, and the editor stays mounted', async () => {
        await start([V1('A')])
        const list = part('studio-scripts-v1-list')
        await press(rowAction('delete', 0))
        expect(live()).toEqual([])
        expect(part('studio-scripts-v1-list')).toBe(list)
        expect(part('studio-scripts-form')?.textContent).toContain(L.studioScriptsModeEmpty)
        await vi.waitFor(() => expect(document.activeElement).toBe(part('studio-scripts-v1-add-row')))
    })

    test('with an inert next row 0 the toast is the step Undo, and focus goes to the mode group', async () => {
        await start(NON_OBJECT_X())
        const original = bytes()
        await press(rowAction('delete', 0))
        expect(live()).toEqual(['x'])
        expect(toastTexts()).toEqual([L.studioScriptsRowRemoved('R0')])
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(toastTexts()[0]).toBe(L.studioAssetUndone)
        expect(bytes()).toBe(original)
        await unmountAll()
        dropRig()
        await start(NON_OBJECT_X())
        await press(rowAction('delete', 0))
        await vi.waitFor(() => expect(document.activeElement).toBe(part('studio-scripts-mode')))
    })

    test('with an inert row after the deleted one, focus goes to that row\'s Remove', async () => {
        await start([V1('A'), V1('B'), 'x'])
        await press(rowAction('delete', 1))
        expect(live()).toEqual([V1('A'), 'x'])
        await vi.waitFor(() => expect(document.activeElement).toBe(document.querySelector('[data-part="studio-scripts-unreadable-remove"][data-index="1"]')))
    })
})

// ---------------------------------------------------------------- V-3 Move

describe('V-3 Move', () => {
    test('the buttons move one place, the ends are disabled and the landed row is focused', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        expect(rowAction('move-up', 0)?.disabled).toBe(true)
        expect(rowAction('move-down', 2)?.disabled).toBe(true)
        expect(rowAction('move-down', 0)?.disabled).toBe(false)
        await press(rowAction('move-down', 0))
        expect(live().map((row) => row.comment)).toEqual(['R1', 'R0', 'R2'])
        expect(steps(rig)).toBe(1)
        await vi.waitFor(() => expect(document.activeElement).toBe(rowButton(1)))
        await press(rowAction('move-up', 2))
        expect(live().map((row) => row.comment)).toEqual(['R1', 'R2', 'R0'])
    })

    test('Alt+Down and Alt+Up on the name button move the row by one', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        keyOn(rowButton(1) as HTMLElement, 'ArrowDown', { altKey: true })
        await settle()
        expect(live().map((row) => row.comment)).toEqual(['R0', 'R2', 'R1'])
        keyOn(rowButton(2) as HTMLElement, 'ArrowUp', { altKey: true })
        await settle()
        expect(live().map((row) => row.comment)).toEqual(['R0', 'R1', 'R2'])
        keyOn(rowButton(0) as HTMLElement, 'ArrowUp', { altKey: true })
        await settle()
        expect(steps(rig)).toBe(2)
    })

    test('the open state follows the row through a move and a delete above it', async () => {
        await start([V1('R0'), V1('R1'), V1('R2')])
        await openRow(2)
        expect(rowButton(2)?.getAttribute('aria-expanded')).toBe('true')
        await press(rowAction('delete', 0))
        expect(rowButton(1)?.getAttribute('aria-expanded')).toBe('true')
        expect(rowButton(0)?.getAttribute('aria-expanded')).toBe('false')
        await press(rowAction('move-up', 1))
        expect(rowButton(0)?.getAttribute('aria-expanded')).toBe('true')
        expect(rowButton(1)?.getAttribute('aria-expanded')).toBe('false')
    })

    test('Up and Down move focus between the rows without a write', async () => {
        await start([V1('R0'), V1('R1')])
        rowButton(0)?.focus()
        keyOn(rowButton(0) as HTMLElement, 'ArrowDown')
        await vi.waitFor(() => expect(document.activeElement).toBe(rowButton(1)))
        expect(steps(rig)).toBe(0)
    })
})

// ---------------------------------------------------------------- V-4 Comment and type

describe('V-4 Comment and type', () => {
    test('Enter commits the comment, and an IME Enter does not', async () => {
        await start([V1('R0')])
        await openRow(0)
        const input = controlOf(rowField('comment')) as HTMLInputElement
        typeIn(input, 'Named')
        keyOn(input, 'Enter', { isComposing: true })
        keyOn(input, 'Enter', { keyCode: 229 })
        expect(steps(rig)).toBe(0)
        keyOn(input, 'Enter')
        await settle()
        expect(steps(rig)).toBe(1)
        expect(live()[0].comment).toBe('Named')
    })

    test('the type select lists the four types; a display row shows the other entry and choosing it writes nothing', async () => {
        await start([ONE({ type: 'display' })])
        await openRow(0)
        const select = controlOf(rowField('type')) as HTMLSelectElement
        const options = Array.from(select.options)
        expect(options.map((option) => option.textContent)).toEqual([L.studioScriptsOtherType('display'), L.triggerStart, L.triggerOutput, L.triggerInput, L.triggerManual])
        expect(options.slice(1).map((option) => option.value)).toEqual(['start', 'output', 'input', 'manual'])
        await choose(select, options[0].value)
        expect(steps(rig)).toBe(0)
        expect(select.value).toBe(options[0].value)
        expect(live()[0].type).toBe('display')
        await choose(select, 'output')
        expect(live()[0].type).toBe('output')
        expect(steps(rig)).toBe(1)
    })
})

// ---------------------------------------------------------------- V-5 Add templates

describe('V-5 Add templates', () => {
    test('a condition add appends the classic condition', async () => {
        await start([ONE()])
        await openRow(0)
        await press(document.querySelector<HTMLElement>('[data-part="studio-scripts-v1-condition-add"]'))
        expect((live()[0].conditions as Row[])).toEqual([{ type: 'value', value: '', operator: 'true', var: '' }])
        expect(steps(rig)).toBe(1)
        expect(listItem('conditions', 0, 0)).not.toBeNull()
    })

    test.each([['start', 'systemprompt'], ['output', 'setvar'], ['input', 'setvar'], ['manual', 'setvar'], ['display', 'setvar']])('an effect add on a %s row appends %s', async (type, effect) => {
        await start([ONE({ type, effect: [] })])
        await openRow(0)
        await press(document.querySelector<HTMLElement>('[data-part="studio-scripts-v1-effect-add"]'))
        expect(live()[0].effect).toEqual([EFFECT_TEMPLATE[effect]])
        expect(Object.keys((live()[0].effect as Row[])[0])).toEqual(Object.keys(EFFECT_TEMPLATE[effect]))
    })
})

// ---------------------------------------------------------------- V-6 Type change

describe('V-6 Type change writes the whole template', () => {
    const conditionPairs = Object.keys(COND_TEMPLATE).flatMap((from) => Object.keys(COND_TEMPLATE).filter((to) => to !== from).map((to) => [from, to] as const))
    test.each(conditionPairs)('condition %s to %s', async (from, to) => {
        const source = { ...COND_TEMPLATE[from], junk: 'k' }
        const before = [{ type: 'chatindex', value: 'n', operator: '=' }, source, { type: 'var', var: 'v', value: 'w', operator: '!=' }]
        await start([ONE({ conditions: clone(before) })])
        await openRow(0)
        await choose(controlOf(itemField('conditions', 1, 'type')) as HTMLSelectElement, to)
        const after = live()[0].conditions as Row[]
        expect(JSON.stringify(after[1])).toBe(JSON.stringify(COND_TEMPLATE[to]))
        expect(after[0]).toEqual(before[0])
        expect(after[2]).toEqual(before[2])
        expect(steps(rig)).toBe(1)
    })

    const effectTargets = Object.keys(EFFECT_TEMPLATE)
    test.each(effectTargets.filter((to) => to !== 'setvar'))('effect setvar to %s', async (to) => {
        const source = { type: 'setvar', var: 'a', value: 'b', operator: '+=', junk: 'k' }
        const before = [{ type: 'command', value: 'c' }, source, { type: 'stop' }]
        await start([ONE({ type: 'start', effect: clone(before) })])
        await openRow(0)
        await choose(controlOf(itemField('effect', 1, 'type')) as HTMLSelectElement, to)
        const after = live()[0].effect as Row[]
        expect(JSON.stringify(after[1])).toBe(JSON.stringify(EFFECT_TEMPLATE[to]))
        expect(after[0]).toEqual(before[0])
        expect(after[2]).toEqual(before[2])
    })

    test('choosing the type already stored writes nothing', async () => {
        await start([ONE({ effect: [{ type: 'setvar', var: 'a', value: 'b', operator: '=' }] })])
        await openRow(0)
        await choose(controlOf(itemField('effect', 0, 'type')) as HTMLSelectElement, 'setvar')
        expect(steps(rig)).toBe(0)
    })
})

// ---------------------------------------------------------------- V-7 Field edits

describe('V-7 Field edits', () => {
    test.each(Object.keys(EFFECT_FIELDS))('effect %s: the fields in classic order, each edit changes its key only', async (type) => {
        const element = { ...EFFECT_TEMPLATE[type], junk: 'k' }
        const before = [{ type: 'command', value: 'c' }, element, { type: 'stop' }]
        await start([ONE({ type: 'start', effect: clone(before) })])
        await openRow(0)
        expect(listItem('effect', 0, 1)).not.toBeNull()
        expect(fieldKeys('effect', 1).filter((key) => key !== 'type')).toEqual(EFFECT_FIELDS[type].map(([key]) => key))
        for (const [key, kind, options] of EFFECT_FIELDS[type]) {
            const control = controlOf(itemField('effect', 1, key))
            const next = kind === 'enum' ? (options as string[]).find((value) => value !== (live()[0].effect as Row[])[1][key]) as string : `edited-${key}`
            if (kind === 'enum') await choose(control as HTMLSelectElement, next)
            else await edit(control, next)
            const current = live()[0].effect as Row[]
            expect(current[1][key], key).toBe(next)
            expect(Object.keys(current[1])).toEqual([...Object.keys(element)])
            expect(current[0]).toEqual(before[0])
            expect(current[2]).toEqual(before[2])
        }
    })

    test.each(Object.keys(COND_FIELDS))('condition %s: the fields in classic order, each edit changes its key only', async (type) => {
        const element = { ...COND_TEMPLATE[type], operator: type === 'exists' ? undefined : '=', junk: 'k' }
        if (type === 'exists') delete (element as Row).operator
        const before = [{ type: 'chatindex', value: 'n', operator: '=' }, element, { type: 'var', var: 'v', value: 'w', operator: '!=' }]
        await start([ONE({ conditions: clone(before) })])
        await openRow(0)
        expect(listItem('conditions', 0, 1)).not.toBeNull()
        expect(fieldKeys('conditions', 1).filter((key) => key !== 'type')).toEqual(COND_FIELDS[type].map(([key]) => key))
        for (const [key, kind, options] of COND_FIELDS[type]) {
            const control = controlOf(itemField('conditions', 1, key))
            if (kind === 'enum') {
                const next = (options as string[]).find((value) => value !== (live()[0].conditions as Row[])[1][key] && value !== 'null' && value !== 'true') as string
                await choose(control as HTMLSelectElement, next)
                expect((live()[0].conditions as Row[])[1][key]).toBe(next)
            } else if (kind === 'number') {
                await edit(control, '7')
                expect((live()[0].conditions as Row[])[1][key]).toBe(7)
            } else {
                await edit(control, `edited-${key}`)
                expect((live()[0].conditions as Row[])[1][key]).toBe(`edited-${key}`)
            }
            const current = live()[0].conditions as Row[]
            expect(Object.keys(current[1])).toEqual(Object.keys(element))
            expect(current[0]).toEqual(before[0])
            expect(current[2]).toEqual(before[2])
        }
    })

    test('a number field writes a number for finite text and nothing for empty or non-finite text', async () => {
        await start([ONE({ conditions: [{ type: 'exists', value: 'x', type2: 'loose', depth: 3 }] })])
        await openRow(0)
        const depth = (): HTMLInputElement => controlOf(itemField('conditions', 0, 'depth')) as HTMLInputElement
        await edit(depth(), '12')
        expect((live()[0].conditions as Row[])[0].depth).toBe(12)
        expect(steps(rig)).toBe(1)
        for (const text of ['', '  ', 'abc', 'Infinity']) {
            await edit(depth(), text)
            expect(steps(rig), JSON.stringify(text)).toBe(1)
            expect(depth().value).toBe('12')
        }
    })

    test('the value is hidden for the operators null and true, and shown for another or a missing operator', async () => {
        await start([ONE({ conditions: [{ type: 'var', var: 'v', operator: 'null', value: '' }, { type: 'var', var: 'v', operator: 'true', value: '' }, { type: 'var', var: 'v', operator: '~', value: 'x' }, { type: 'var', var: 'v', value: 'x' }, { type: 'chatindex', value: '1', operator: '>' }] })])
        await openRow(0)
        const shown = (index: number): boolean => itemField('conditions', index, 'value') !== null
        expect([0, 1, 2, 3, 4].map(shown)).toEqual([false, false, true, true, true])
        await choose(controlOf(itemField('conditions', 0, 'operator')) as HTMLSelectElement, '=')
        expect(shown(0)).toBe(true)
    })
})

// ---------------------------------------------------------------- V-8 Warnings

const ALL_EFFECTS = Object.keys(EFFECT_TEMPLATE)
const LOW_LEVEL = new Set(['runLLM', 'checkSimilarity', 'showAlert', 'sendAIprompt', 'extractRegex', 'runImgGen', 'runAxLLM'])

function expectedWarnings(rowType: string, effect: string, on: boolean): string[] {
    const out: string[] = []
    if ((rowType !== 'start' && (effect === 'systemprompt' || effect === 'stop')) || (rowType !== 'output' && effect === 'sendAIprompt')) out.push('invalid')
    if (!on && LOW_LEVEL.has(effect)) out.push('lowLevel')
    return out
}

function shownWarnings(): string[][] {
    return ALL_EFFECTS.map((_, index) => Array.from(listItem('effect', 0, index)?.querySelectorAll<HTMLElement>('[data-part="studio-scripts-v1-warning"]') ?? []).map((node) => node.dataset.warning ?? ''))
}

describe('V-8 Warnings follow the owner-level Low Level reading', () => {
    const effects = (): Row[] => ALL_EFFECTS.map((type) => clone(EFFECT_TEMPLATE[type]))

    test.each([[true, true], [1, true], ['true', true], ['false', true], [false, false], [undefined, false]])('a character flag %j reads %s', async (flag, on) => {
        await start([ONE({ type: 'input', effect: effects() })], flag === undefined ? { lowLevelAccess: undefined } : { lowLevelAccess: flag })
        await openRow(0)
        expect(shownWarnings()).toEqual(ALL_EFFECTS.map((effect) => expectedWarnings('input', effect, on)))
    })

    test.each([[1, true], [undefined, false]])('a module flag %j reads %s', async (flag, on) => {
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', ...(flag === undefined ? {} : { lowLevelAccess: flag }), trigger: [ONE({ type: 'input', effect: effects() })] }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        await openRow(0)
        expect(shownWarnings()).toEqual(ALL_EFFECTS.map((effect) => expectedWarnings('input', effect, on)))
    })

    test.each(['start', 'input', 'output', 'manual', 'display'])('a %s row: the invalid warnings follow its type', async (type) => {
        await start([ONE({ type, effect: effects() })], { lowLevelAccess: true })
        await openRow(0)
        expect(shownWarnings()).toEqual(ALL_EFFECTS.map((effect) => expectedWarnings(type, effect, true)))
    })

    test('a row\'s own flag never changes the reading', async () => {
        await start([ONE({ type: 'input', lowLevelAccess: true, effect: effects() })], { lowLevelAccess: false })
        await openRow(0)
        expect(shownWarnings()).toEqual(ALL_EFFECTS.map((effect) => expectedWarnings('input', effect, false)))
        expect(shownWarnings().some((list) => list.includes('lowLevel'))).toBe(true)
    })
})

// ---------------------------------------------------------------- V-9 Kinds and the marker

describe('V-9 Kinds and the every-trigger marker', () => {
    const FIRSTS: [string, Row | null][] = [
        ['triggerlua', { type: 'triggerlua', code: '' }],
        ['triggercode', { type: 'triggercode', code: '' }],
        ['v2SetVar', { type: 'v2SetVar', var: 'a', operator: '=', valueType: 'value', value: '1' }],
        ['setvar', { type: 'setvar', var: '', value: '', operator: '=' }],
        ['madeUp', { type: 'madeUp' }],
        ['none', null],
    ]
    const withFirst = (first: Row | null, extra: Row[] = []): Row => V1('Extra', [...(first === null ? [] : [first]), ...extra])

    test.each(FIRSTS)('a row at index 1 whose first effect is %s', async (name, first) => {
        for (const extras of [[], [{ type: 'command', value: 'c' }]]) {
            await unmountAll()
            dropRig()
            await start([V1('R0'), withFirst(first, extras)])
            expect(part('studio-scripts-every-trigger') !== null, `${name} ${extras.length}`).toBe(name === 'triggerlua' || name === 'triggercode')
        }
    })

    test.each(FIRSTS.filter(([name]) => name !== 'triggerlua' && name !== 'triggercode'))('row 0 whose first effect is %s never shows the marker', async (_name, first) => {
        await start([withFirst(first), V1('R1')])
        expect(part('studio-scripts-every-trigger')).toBeNull()
    })

    test('each kind renders its part, and a v2 effect says its mode', async () => {
        const effect: unknown[] = [
            { type: 'setvar', var: '', value: '', operator: '=' },
            { type: 'v2SetVar', var: 'a', operator: '=', valueType: 'value', value: '1' },
            { type: 'v2EndIndent', indent: 1 },
            { type: 'triggerlua', code: 'print(1)' },
            { type: 'triggercode', code: 'old' },
            { type: 'madeUp' },
            'text',
            null,
        ]
        await start([V1('R0'), V1('R1', effect as Row[])])
        await openRow(1)
        const items = Array.from(document.querySelectorAll<HTMLElement>('[data-part="studio-scripts-v1-effects"][data-row="1"] > li'))
        expect(items).toHaveLength(8)
        expect(items[0].querySelector('[data-part="studio-scripts-field"]')).not.toBeNull()
        expect(items[1].querySelector('[data-part="studio-scripts-effect-other"]')?.textContent).toBe(L.studioScriptsEffectOtherMode('V2', 'v2SetVar'))
        expect(items[2].querySelector('[data-part="studio-scripts-effect-other"]')?.textContent).toBe(L.studioScriptsEffectOtherMode('V2', 'v2EndIndent'))
        expect(items[3].querySelector('[data-part="studio-scripts-effect-lua"]')?.textContent).toContain(L.studioScriptsEffectLua)
        expect(items[4].querySelector('[data-part="studio-scripts-effect-legacy"]')?.textContent).toContain(L.studioScriptsEffectLegacy)
        expect(items[5].querySelector('[data-part="studio-scripts-effect-unknown"]')?.textContent).toBe(L.studioScriptsUnknownEffect('madeUp'))
        expect(items[6].querySelector('pre')?.textContent).toBe('"text"')
        expect(items[7].querySelector('pre')?.textContent).toBe('null')
        for (const index of [1, 2, 3, 4, 5, 6, 7]) expect(items[index].querySelector('[data-part="studio-scripts-field"]'), `${index}`).toBeNull()
    })
})

// ---------------------------------------------------------------- V-10 D16

describe('V-10 Mode refusals show the form\'s line and write nothing', () => {
    test.each([['MIXED_V1_LUA', MIXED_V1_LUA], ['MIXED_V1_CODE', MIXED_V1_CODE], ['MIXED_V1_HEADER', MIXED_V1_HEADER]])('%s: moving row 1 up and deleting row 0 are refused', async (_name, make) => {
        await start(make())
        const original = bytes()
        await press(rowAction('move-up', 1))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        await press(rowAction('delete', 0))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        expect(steps(rig)).toBe(0)
        expect(bytes()).toBe(original)
        expect(toastHost.visible).toHaveLength(0)
    })

    test('a refused action keeps focus on the focused button, a select or a button is never blurred', async () => {
        await start(MIXED_V1_LUA())
        const button = rowAction('move-up', 1)
        button?.focus()
        await press(button)
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        expect(document.activeElement).toBe(button)
    })

    test('V1_LUA_SECOND: row 0 effects cannot lose their first or reorder it, and ordinary row-0 edits land', async () => {
        await start(V1_LUA_SECOND())
        await openRow(0)
        const original = bytes()
        await press(itemAction('effect', 0, 0, 'remove'))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        await press(itemAction('effect', 0, 0, 'move-down'))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        await press(itemAction('effect', 0, 1, 'move-up'))
        expect(notice()).toBe(L.studioScriptsModeWouldChange)
        expect(steps(rig)).toBe(0)
        expect(bytes()).toBe(original)
        await edit(controlOf(rowField('comment')), 'Renamed')
        expect(steps(rig)).toBe(1)
        expect(notice()).toBeNull()
        expect(live()[0].comment).toBe('Renamed')
    })
})

// ---------------------------------------------------------------- V-11 Stale refs and renewal

describe('V-11 One step per commit, stale refs and ref renewal', () => {
    test('typing without a blur changes nothing; the blur lands one step and one mark', async () => {
        await start([ONE()])
        await openRow(0)
        const original = bytes()
        const marks = rig.marks.count
        const input = controlOf(rowField('comment'))
        typeIn(input, 'typed')
        expect(bytes()).toBe(original)
        expect(rig.marks.count).toBe(marks)
        expect(steps(rig)).toBe(0)
        blur(input)
        await settle()
        expect(steps(rig)).toBe(1)
        expect(rig.marks.count).toBe(marks + 1)
        expect(live()[0].comment).toBe('typed')
    })

    test('a change made elsewhere to the row between focus and blur refuses the commit and is kept', async () => {
        await start([ONE()])
        await openRow(0)
        const input = controlOf(rowField('comment'))
        input.focus()
        const ref = triggerRowRef(live(), 0)
        expect(ref).not.toBeNull()
        expect(rig.service.objEdit(A, buildV1Field(ref as NonNullable<typeof ref>, 'type', 'output').build)).toMatchObject({ ok: true })
        flushSync()
        input.value = 'typed'
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
        blur(input)
        await settle()
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(steps(rig)).toBe(1)
        expect(live()[0].type).toBe('output')
        expect(live()[0].comment).toBe('Row')
        expect(input.value).toBe('Row')
    })

    test('(a) Enter, more typing and a blur land two steps with no refusal', async () => {
        await start([ONE()])
        await openRow(0)
        const input = controlOf(rowField('comment'))
        typeIn(input, 'one')
        keyOn(input, 'Enter')
        await settle()
        typeIn(input, 'two')
        blur(input)
        await settle()
        expect(steps(rig)).toBe(2)
        expect(notice()).toBeNull()
        expect(live()[0].comment).toBe('two')
    })

    test('(a) a refused commit does not stop the next input from landing', async () => {
        await start([ONE()])
        await openRow(0)
        const input = controlOf(rowField('comment'))
        input.focus()
        const ref = triggerRowRef(live(), 0)
        rig.service.objEdit(A, buildV1Field(ref as NonNullable<typeof ref>, 'type', 'output').build)
        flushSync()
        input.value = 'a'
        input.dispatchEvent(new InputEvent('input', { bubbles: true }))
        keyOn(input, 'Enter')
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        typeIn(input, 'b')
        blur(input)
        await settle()
        expect(live()[0].comment).toBe('b')
        expect(notice()).toBeNull()
    })

    test('(b) two change events on one focused select land two steps', async () => {
        await start([ONE()])
        await openRow(0)
        const select = controlOf(rowField('type')) as HTMLSelectElement
        select.focus()
        await choose(select, 'input')
        await choose(select, 'output')
        expect(steps(rig)).toBe(2)
        expect(live()[0].type).toBe('output')
        expect(notice()).toBeNull()
    })

    test('(b) a focused select keeps working after a Studio undo of its own landed step', async () => {
        await start([ONE()])
        await openRow(0)
        const select = controlOf(rowField('type')) as HTMLSelectElement
        select.focus()
        await choose(select, 'input')
        expect(live()[0].type).toBe('input')
        expect(rig.service.undo(A)).toEqual({ ok: true })
        await settle()
        expect(live()[0].type).toBe('start')
        await choose(select, 'output')
        expect(notice()).toBeNull()
        expect(live()[0].type).toBe('output')
        expect(steps(rig)).toBe(1)
    })

    test('(b) two commits to one effect field land two steps', async () => {
        await start([ONE({ effect: [{ type: 'setvar', var: '', value: '', operator: '=' }] })])
        await openRow(0)
        const select = controlOf(itemField('effect', 0, 'operator')) as HTMLSelectElement
        select.focus()
        await choose(select, '+=')
        await choose(select, '-=')
        expect(steps(rig)).toBe(2)
        expect((live()[0].effect as Row[])[0].operator).toBe('-=')
    })

    test('V-11c focus and blur with no input write nothing and mark nothing', async () => {
        await start([ONE()])
        await openRow(0)
        const marks = rig.marks.count
        const input = controlOf(rowField('comment'))
        input.focus()
        blur(input)
        await settle()
        expect(steps(rig)).toBe(0)
        expect(rig.marks.count).toBe(marks)
    })
})

// ---------------------------------------------------------------- V-12 Element actions

describe('V-12 Effect and condition actions', () => {
    const MIXED: Row[] = [
        { type: 'setvar', var: '', value: '', operator: '=' },
        { type: 'v2SetVar', var: 'a', operator: '=', valueType: 'value', value: '1' },
        { type: 'v2EndIndent', indent: 1 },
        { type: 'triggerlua', code: 'x' },
        { type: 'triggercode', code: 'y' },
        { type: 'madeUp' },
        'text' as unknown as Row,
        null as unknown as Row,
    ]

    test.each(MIXED.map((_, index) => [index]))('effect %i moves down and up as written and delete drops it', async (index) => {
        await start([V1('R0'), V1('R1', clone(MIXED))])
        await openRow(1)
        const original = clone(MIXED)
        if (index < MIXED.length - 1) {
            await press(itemAction('effect', 1, index, 'move-down'))
            const swapped = original.slice()
            swapped.splice(index + 1, 0, ...swapped.splice(index, 1))
            expect((live()[1].effect)).toEqual(swapped)
            expect(JSON.stringify(live()[1].effect)).toBe(JSON.stringify(swapped))
            await vi.waitFor(() => expect(focusedWithin(`[data-part="studio-scripts-v1-effects"][data-row="1"] > [data-index="${index + 1}"]`)).toBe(true))
            await press(itemAction('effect', 1, index + 1, 'move-up'))
            expect(JSON.stringify(live()[1].effect)).toBe(JSON.stringify(original))
        } else {
            expect(itemAction('effect', 1, index, 'move-down')?.disabled).toBe(true)
        }
        if (index > 0) expect(itemAction('effect', 1, index, 'move-up')?.disabled).toBe(false)
        else expect(itemAction('effect', 1, 0, 'move-up')?.disabled).toBe(true)
        const before = steps(rig)
        await press(itemAction('effect', 1, index, 'remove'))
        const removed = original.slice()
        removed.splice(index, 1)
        expect(JSON.stringify(live()[1].effect)).toBe(JSON.stringify(removed))
        expect(steps(rig)).toBe(before + 1)
        expect(document.querySelectorAll('[data-part="studio-scripts-v1-effects"][data-row="1"] > li')).toHaveLength(MIXED.length - 1)
    })

    test('no move or delete writes an indent key', async () => {
        await start([V1('R0'), V1('R1', clone(MIXED))])
        await openRow(1)
        const indents = (): string => JSON.stringify((live()[1].effect as unknown[]).map((effect) => (typeof effect === 'object' && effect !== null ? (effect as Row).indent : undefined)))
        const before = clone(MIXED).map((effect) => (typeof effect === 'object' && effect !== null ? (effect as Row).indent : undefined))
        await press(itemAction('effect', 1, 0, 'move-down'))
        await press(itemAction('effect', 1, 1, 'move-down'))
        expect(JSON.parse(indents()).filter((value: unknown) => value !== null && value !== undefined)).toEqual(before.filter((value) => value !== undefined))
        expect(JSON.stringify(live()[1].effect)).not.toContain('"indent":0')
    })

    test('a condition delete drops one element and keeps its neighbours and the focus path', async () => {
        const conditions = [{ type: 'var', var: 'a', value: 'b', operator: '=' }, 'junk', { type: 'weird' }]
        await start([ONE({ conditions: clone(conditions) })])
        await openRow(0)
        await press(itemAction('conditions', 0, 1, 'remove'))
        expect(live()[0].conditions).toEqual([conditions[0], conditions[2]])
        await vi.waitFor(() => expect(focusedWithin('[data-part="studio-scripts-v1-conditions"] > [data-index="1"]')).toBe(true))
        await press(itemAction('conditions', 0, 1, 'remove'))
        await vi.waitFor(() => expect(focusedWithin('[data-part="studio-scripts-v1-conditions"] > [data-index="0"]')).toBe(true))
        await press(itemAction('conditions', 0, 0, 'remove'))
        expect(live()[0].conditions).toEqual([])
        await vi.waitFor(() => expect(document.activeElement).toBe(part('studio-scripts-v1-condition-add')))
    })

    test('an effect delete focuses the item now at that index, else the Add button', async () => {
        await start([ONE({ effect: [{ type: 'command', value: 'a' }, { type: 'command', value: 'b' }] })])
        await openRow(0)
        await press(itemAction('effect', 0, 1, 'remove'))
        await vi.waitFor(() => expect(focusedWithin('[data-part="studio-scripts-v1-effects"] > [data-index="0"]')).toBe(true))
        await press(itemAction('effect', 0, 0, 'remove'))
        await vi.waitFor(() => expect(document.activeElement).toBe(part('studio-scripts-v1-effect-add')))
    })

    test('a new condition or effect focuses its first control', async () => {
        await start([ONE({ conditions: [], effect: [] })])
        await openRow(0)
        await press(part('studio-scripts-v1-condition-add'))
        await vi.waitFor(() => expect(focusedWithin('[data-part="studio-scripts-v1-conditions"] > [data-index="0"]')).toBe(true))
        await press(part('studio-scripts-v1-effect-add'))
        await vi.waitFor(() => expect(focusedWithin('[data-part="studio-scripts-v1-effects"] > [data-index="0"]')).toBe(true))
    })
})

// ---------------------------------------------------------------- V-13 A module slot

describe('V-13 A module slot', () => {
    test('a row write replaces the trigger key only', async () => {
        const trigger = [V1('A')]
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', lowLevelAccess: 1, description: 'd', lorebook: [{ comment: 'c' }], trigger }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        const others = JSON.stringify({ ...db.db.modules[0], trigger: undefined })
        await openRow(0)
        await edit(controlOf(rowField('comment')), 'Named')
        expect((db.db.modules[0].trigger as Row[])[0].comment).toBe('Named')
        expect(JSON.stringify({ ...db.db.modules[0], trigger: undefined })).toBe(others)
        expect(rig.service.view(moduleKey('m1')).done).toHaveLength(1)
    })
})

// ---------------------------------------------------------------- V-14 A read-only copy

describe('V-14 A read-only copy', () => {
    test('every control is disabled and nothing is written', async () => {
        rig = makeRig(db, [charWith({ triggerscript: [ONE({ effect: [{ type: 'setvar', var: '', value: '', operator: '=' }], conditions: [{ type: 'var', var: 'a', value: 'b', operator: '=' }] }), V1('R1')] })], [], h)
        await mountForm(rig, { readOnlyCopy: true })
        await openRow(0)
        const controls = Array.from(document.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-part="studio-scripts-v1-list"] input, [data-part="studio-scripts-v1-list"] select, [data-part="studio-scripts-v1-list"] textarea, [data-part="studio-scripts-v1-list"] [data-action], [data-part="studio-scripts-v1-add-row"], [data-part="studio-scripts-v1-condition-add"], [data-part="studio-scripts-v1-effect-add"]'))
        expect(controls.length).toBeGreaterThan(10)
        expect(controls.filter((control) => !control.disabled)).toEqual([])
        expect(steps(rig)).toBe(0)
    })
})

// ---------------------------------------------------------------- V-25 Windowing

describe('V-25 A long list is windowed', () => {
    const ROW = 44
    let segmentTop = 100

    beforeEach(() => {
        segmentTop = 100
        document.body.style.overflowY = 'auto'
        const rectOf = (element: Element): { top: number; height: number } => {
            if (element === document.body) return { top: 0, height: 600 }
            if (element.getAttribute('data-part') === 'studio-scripts-v1-list') return { top: segmentTop, height: 0 }
            return { top: 0, height: ROW }
        }
        setWindowGeometryForTests({ rectOf, viewport: () => 600, scrollBy: () => {}, schedule: (callback) => { callback(); return () => {} } })
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const { top, height } = rectOf(this)
            return { top, bottom: top + height, left: 0, right: 280, width: 280, height, x: 0, y: top, toJSON: () => ({}) }
        })
    })

    afterEach(() => {
        vi.restoreAllMocks()
        document.body.style.overflowY = ''
        setWindowGeometryForTests(undefined)
    })

    const mountedIndexes = (): number[] => Array.from(document.querySelectorAll<HTMLElement>('[data-part="studio-scripts-v1-row"]')).map((row) => Number(row.dataset.index))

    test('300 rows do not all mount; an open row stays mounted when the window moves away from it', async () => {
        await start(Array.from({ length: 300 }, (_, index) => V1(`R${index}`)))
        const before = mountedIndexes()
        expect(before.length).toBeGreaterThan(0)
        expect(before.length).toBeLessThan(100)
        expect(before).toContain(0)
        await openRow(0)
        segmentTop = -ROW * 150
        document.body.dispatchEvent(new Event('scroll'))
        flushSync()
        await settle()
        const after = mountedIndexes()
        expect(after).toContain(0)
        expect(after).not.toContain(1)
        expect(after.some((index) => index >= 100)).toBe(true)
        expect(after.length).toBeLessThan(100)
    })
})
