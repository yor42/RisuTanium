// @vitest-environment jsdom
/**
 * The V2 event list of the scripts form over the real history service: add, selection delete, moves, copy and paste, rename,
 * Trigger On, the stale-ref refusals, the layout switch and the inert rows. Width is faked through `clientWidth`.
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
import { fillLang } from '../../lang/fill'
import { corpusArray } from '../../ts/studio/edit/tests/triggerBlockCorpus.test-helpers'
import { EVENT, HEADER, HEADER_RUNTRIGGER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { effectKindOf, runsOnEveryTrigger } from '../../ts/studio/edit/triggerKinds'
import { effectPlan, type EffectAction } from '../../ts/studio/edit/triggerMenus'
import { buildEventEffects, buildEventMove, triggerRowRef } from '../../ts/studio/edit/triggerOps'
import { copyEffects, deleteEffect, moveEffectDown, pasteEffects } from '../../ts/studio/edit/triggerV2Blocks'
import { setStudioHistoryServiceForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { resetToastHostForTests, toastHost } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, keyOn, listBytes, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const bytes = (): string => listBytes(db)
const eventRows = (): HTMLElement[] => parts('studio-scripts-event-row')
const menuOf = (index: number): HTMLElement => document.querySelector<HTMLElement>(`[data-part="studio-scripts-event-menu"][data-index="${index}"]`)!
const names = (): string[] => live().slice(1).map((row) => String(row.comment))
const notice = (): string => part('studio-form-refusal')?.textContent ?? ''

async function start(list: unknown[], width = 1200): Promise<void> {
    h.width = width
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h)
    await mountForm(rig)
}

async function menuAction(index: number, action: string, force = false): Promise<void> {
    menuOf(index).click()
    await settle()
    const item = document.querySelector<HTMLButtonElement>(`[data-menu="event"] [data-action="${action}"]`)!
    expect(item).not.toBeNull()
    if (item.disabled && !force) return
    item.click()
    await settle()
}

function itemState(index: number): Record<string, boolean> {
    menuOf(index).click()
    flushSync()
    const state: Record<string, boolean> = {}
    for (const item of document.querySelectorAll<HTMLButtonElement>('[data-menu="event"] [data-action]')) state[item.dataset.action!] = !item.disabled
    menuOf(index).click()
    flushSync()
    return state
}

const four = (): unknown[] => [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]
const A_EFF = (): Row => ({ type: 'v2SetVar', var: 'a', value: '1', valueType: 'value', operator: '=', indent: 0 })
const B_EFF = (): Row => ({ type: 'v2SetVar', var: 'b', value: '2', valueType: 'value', operator: '=', indent: 0 })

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


const check = (index: number, on = true): void => {
    const box = document.querySelector<HTMLInputElement>(`input[type="checkbox"][data-index="${index}"]`)!
    box.checked = on
    box.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}
const countText = (): string => document.querySelector('[data-part="studio-scripts-events"]')!.textContent ?? ''
const nameInput = (): HTMLInputElement => part('studio-scripts-event-name') as HTMLInputElement
function rename(draft: string, how: 'blur' | 'enter' = 'blur'): void {
    const input = nameInput()
    input.dispatchEvent(new Event('focus'))
    input.value = draft
    if (how === 'blur') input.dispatchEvent(new Event('blur'))
    else keyOn(input, 'Enter')
    flushSync()
}
/** The outside change of the tests: a step the editor did not make, through the service. */
function outside(build: (rows: Row[]) => { build: Parameters<Rig['service']['objEdit']>[1] }): void {
    rig.service.objEdit(A, build(live()).build)
    flushSync()
}

describe('T1: add', () => {
    test('one add step selects the new event and focuses its name; undo and redo restore the bytes', async () => {
        await start(four())
        const before = bytes()
        click('studio-scripts-event-add')
        await settle()
        expect(steps(rig)).toBe(1)
        expect(live().length).toBe(5)
        expect(eventRows().length).toBe(4)
        expect(document.activeElement).toBe(nameInput())
        const after = bytes()
        rig.service.undo(A)
        await settle()
        expect(bytes()).toBe(before)
        rig.service.redo(A)
        await settle()
        expect(bytes()).toBe(after)
    })
})

describe('T2: selection delete', () => {
    test('two events go in one step with the toast text, and the toast Undo restores the bytes', async () => {
        await start(four())
        const before = bytes()
        click('studio-scripts-select-toggle')
        check(1)
        check(2)
        click('studio-scripts-selection-delete')
        await settle()
        expect(steps(rig)).toBe(1)
        expect(names()).toEqual(['E3'])
        expect(toastHost.visible.map((toast) => toast.text)).toEqual([L.studioScriptsEventDeleted('', 2)])
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(bytes()).toBe(before)
        expect(toastHost.visible.map((toast) => toast.text)).toEqual([L.studioScriptsEventRestored(2)])
    })

    test('an Undo that throws shows the event text, not the first-message text (#1197)', async () => {
        await start(four())
        click('studio-scripts-select-toggle')
        check(1)
        check(2)
        click('studio-scripts-selection-delete')
        await settle()
        setStudioHistoryServiceForTests(new Proxy(rig.service, {
            get: (target, property) => (property === 'restoreDeleted' ? () => { throw new Error('boom') } : Reflect.get(target, property)),
        }))
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(toastHost.visible.map((toast) => toast.text)).toEqual([L.studioScriptsEventRestoreFailed(2)])
    })

    test('an unnamed single event is named by the unnamed label', async () => {
        await start([HEADER(), EVENT(''), EVENT('E2')])
        await menuAction(1, 'delete')
        expect(toastHost.visible[0].text).toBe(L.studioScriptsEventDeleted(L.sidebarUi.unnamedTrigger, 1))
    })

    test('the last event and a full selection cannot be deleted, even by a forced click', async () => {
        await start(four())
        click('studio-scripts-select-toggle')
        check(1)
        check(2)
        check(3)
        const del = part('studio-scripts-selection-delete') as HTMLButtonElement
        expect(del.disabled).toBe(true)
        const before = bytes()
        del.click()
        flushSync()
        expect(bytes()).toBe(before)
        await unmountAll()
        dropRig()
        await start([HEADER(), EVENT('only')])
        expect(itemState(1).delete).toBe(false)
    })

    test('with an unreadable row in the list the Delete state follows the builder rule', async () => {
        await start([HEADER(), EVENT('E1'), 'x', EVENT('E3')])
        click('studio-scripts-select-toggle')
        check(1)
        expect((part('studio-scripts-selection-delete') as HTMLButtonElement).disabled).toBe(false)
        check(3)
        // Two checked of four rows after the header leaves one row listed: refs.length 2 >= rows.length - 1 (3).
        expect((part('studio-scripts-selection-delete') as HTMLButtonElement).disabled).toBe(false)
        check(1, false)
        check(3, false)
        expect((part('studio-scripts-selection-delete') as HTMLButtonElement).disabled).toBe(true)
    })
})

describe('T3: moves', () => {
    test('the menu moves one step each and offers only what the rule allows', async () => {
        await start(four())
        expect(itemState(1)).toMatchObject({ 'move-up': false, 'move-top': false, 'move-down': true, 'move-bottom': true })
        expect(itemState(3)).toMatchObject({ 'move-up': true, 'move-top': true, 'move-down': false, 'move-bottom': false })
        await menuAction(2, 'move-up')
        expect(names()).toEqual(['E2', 'E1', 'E3'])
        await menuAction(3, 'move-top')
        expect(names()).toEqual(['E3', 'E2', 'E1'])
        await menuAction(1, 'move-bottom')
        expect(names()).toEqual(['E2', 'E1', 'E3'])
        await menuAction(1, 'move-down')
        expect(names()).toEqual(['E1', 'E2', 'E3'])
        expect(steps(rig)).toBe(4)
        expect(toastHost.visible).toEqual([])
    })

    test('a single event cannot move; a forced click on a disabled item writes nothing and shows no notice', async () => {
        await start([HEADER(), EVENT('only')])
        const state = itemState(1)
        expect(state['move-up'] || state['move-down'] || state['move-top'] || state['move-bottom']).toBe(false)
        const before = bytes()
        await menuAction(1, 'move-up', true)
        expect(bytes()).toBe(before)
        expect(notice()).toBe('')
    })

    test('Alt+Up at the first event and Alt+Down at the last are no-ops; in the middle they equal Move', async () => {
        await start(four())
        const before = bytes()
        keyOn(eventRows()[0], 'ArrowUp', { altKey: true })
        keyOn(eventRows()[2], 'ArrowDown', { altKey: true })
        await settle()
        expect(bytes()).toBe(before)
        keyOn(eventRows()[1], 'ArrowUp', { altKey: true })
        await settle()
        expect(names()).toEqual(['E2', 'E1', 'E3'])
        keyOn(eventRows()[0], 'ArrowDown', { altKey: true })
        await settle()
        expect(names()).toEqual(['E1', 'E2', 'E3'])
        expect(steps(rig)).toBe(2)
    })
})

describe('T4: copy and paste', () => {
    test('Paste above is disabled while nothing is copied, then one step keeps the source key order', async () => {
        const source = { ...EVENT('K'), b: 1, a: 2 }
        await start([HEADER(), source, EVENT('E2')])
        expect(itemState(2)['paste-above']).toBe(false)
        await menuAction(1, 'copy')
        expect(steps(rig)).toBe(0)
        expect(itemState(2)['paste-above']).toBe(true)
        await menuAction(2, 'paste-above')
        expect(steps(rig)).toBe(1)
        expect(live().length).toBe(4)
        expect(JSON.stringify(live()[2])).toContain('"b":1,"a":2')
    })

    test('Ctrl+C and Ctrl+V do the same through the keys', async () => {
        await start(four())
        keyOn(eventRows()[0], 'c', { ctrlKey: true })
        keyOn(eventRows()[2], 'v', { ctrlKey: true })
        await settle()
        expect(steps(rig)).toBe(1)
        expect(live().length).toBe(5)
    })

    test('Ctrl+V pastes above the focused event, not below it', async () => {
        await start(four())
        keyOn(eventRows()[0], 'c', { ctrlKey: true })
        keyOn(eventRows()[1], 'v', { ctrlKey: true })
        await settle()
        expect(names()).toEqual(['E1', 'E1', 'E2', 'E3'])
    })

    test('a selection copy keeps list order, not check order', async () => {
        await start(four())
        click('studio-scripts-select-toggle')
        check(3)
        check(1)
        click('studio-scripts-selection-copy')
        await menuAction(2, 'paste-above')
        expect(names()).toEqual(['E1', 'E1', 'E3', 'E2', 'E3'])
    })
})

describe('T5: rename', () => {
    test('rename cascades to run-trigger targets from row 1 and leaves the header target alone', async () => {
        await start(HEADER_RUNTRIGGER())
        eventRows()[0].click()
        flushSync()
        rename('Renamed')
        await settle()
        expect(steps(rig)).toBe(1)
        expect(live()[1].comment).toBe('Renamed')
        expect(JSON.stringify(live()[2])).toContain('Renamed')
        expect(JSON.stringify(live()[0])).toContain('"target":"E1"')
    })

    test('Enter commits, an Enter during composition does not, an equal draft writes nothing', async () => {
        await start(four())
        eventRows()[0].click()
        flushSync()
        const input = nameInput()
        input.dispatchEvent(new Event('focus'))
        input.value = 'Typed'
        keyOn(input, 'Enter', { isComposing: true })
        expect(steps(rig)).toBe(0)
        keyOn(input, 'Enter')
        await settle()
        expect(steps(rig)).toBe(1)
        expect(live()[1].comment).toBe('Typed')
        rename('Typed')
        expect(steps(rig)).toBe(1)
    })

    test('two Enter commits in one focus both land, the second is not refused as changed elsewhere', async () => {
        await start(four())
        eventRows()[0].click()
        flushSync()
        const input = nameInput()
        input.dispatchEvent(new Event('focus'))
        input.value = 'First'
        keyOn(input, 'Enter')
        await settle()
        input.value = 'Second'
        keyOn(input, 'Enter')
        await settle()
        expect(notice()).toBe('')
        expect(steps(rig)).toBe(2)
        expect(live()[1].comment).toBe('Second')
    })
})

describe('T6: Trigger On', () => {
    test('picking a type writes it in one step; an unknown stored type is shown and kept until another is picked', async () => {
        await start([HEADER(), { ...EVENT('W'), type: 'weird' }, EVENT('E2')])
        eventRows()[0].click()
        flushSync()
        const select = part('studio-scripts-event-on') as HTMLSelectElement
        expect(select.selectedOptions[0].textContent).toBe(L.studioScriptsOtherType('weird'))
        expect(live()[1].type).toBe('weird')
        select.value = 'manual'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        expect(live()[1].type).toBe('manual')
        expect(steps(rig)).toBe(1)
    })
})

describe('T7: Delete key', () => {
    test('Delete on a focused event writes nothing; on an ordinary effect row it deletes', async () => {
        const effects = [{ type: 'v2SetVar', var: 'a', value: '1', valueType: 'value', operator: '=', indent: 0 }, { type: 'v2SetVar', var: 'b', value: '2', valueType: 'value', operator: '=', indent: 0 }]
        await start([HEADER(), EVENT('E1', effects), EVENT('E2')])
        const before = bytes()
        keyOn(eventRows()[0], 'Delete')
        expect(bytes()).toBe(before)
        eventRows()[0].click()
        flushSync()
        keyOn(parts('studio-scripts-effect-row')[0], 'Delete')
        await settle()
        expect((live()[1].effect as unknown[]).length).toBe(1)
        expect(steps(rig)).toBe(1)
    })
})

describe('T8: refs held across changes', () => {
    test('an open menu, a checked set and a name draft are refused after an outside change and write nothing', async () => {
        await start(four())
        menuOf(2).click()
        await settle()
        outside((rows) => buildEventMove(triggerRowRef(rows, 3)!, 1))
        const moved = bytes()
        document.querySelector<HTMLButtonElement>('[data-menu="event"] [data-action="delete"]')!.click()
        await settle()
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(bytes()).toBe(moved)
        expect(document.querySelector('[data-menu="event"]')).toBeNull()
    })

    test('an open effect menu is refused after an outside change of the effects and writes nothing', async () => {
        await start([HEADER(), EVENT('E1', [A_EFF(), B_EFF()]), EVENT('E2')])
        eventRows()[0].click()
        flushSync()
        document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-menu"][data-index="0"]')!.click()
        await settle()
        outside((rows) => buildEventEffects(triggerRowRef(rows, 1)!, [B_EFF() as never]))
        const changed = bytes()
        document.querySelector<HTMLButtonElement>('[data-menu="effect"] [data-action="delete"]')!.click()
        await settle()
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(bytes()).toBe(changed)
    })

    test('an effect action is an own step: it drops the checks and the next selection Delete lands', async () => {
        await start([HEADER(), EVENT('E1', [A_EFF(), B_EFF()]), EVENT('E2'), EVENT('E3')])
        click('studio-scripts-select-toggle')
        check(1)
        eventRows()[0].click()
        flushSync()
        keyOn(parts('studio-scripts-effect-row')[0], 'Delete')
        await settle()
        expect(steps(rig)).toBe(1)
        expect(countText()).toContain(fillLang(L.sidebarUi.nSelected, { count: 0 }))
        check(1)
        click('studio-scripts-selection-delete')
        await settle()
        expect(notice()).toBe('')
        expect(names()).toEqual(['E2', 'E3'])
    })

    test('a checked set is refused and cleared', async () => {
        await start(four())
        click('studio-scripts-select-toggle')
        check(2)
        outside((rows) => buildEventMove(triggerRowRef(rows, 3)!, 1))
        const moved = bytes()
        click('studio-scripts-selection-delete')
        await settle()
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(bytes()).toBe(moved)
        expect(countText()).toContain(fillLang(L.sidebarUi.nSelected, { count: 0 }))
    })

    test('a name draft is refused and the input returns to the live name', async () => {
        await start(four())
        eventRows()[0].click()
        flushSync()
        nameInput().dispatchEvent(new Event('focus'))
        outside((rows) => buildEventMove(triggerRowRef(rows, 1)!, 3))
        const moved = bytes()
        const liveName = String(live()[1].comment)
        nameInput().value = 'Draft'
        nameInput().dispatchEvent(new Event('blur'))
        await settle()
        expect(bytes()).toBe(moved)
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(nameInput().value).toBe(liveName)
    })

    test('own steps drop the checks and never refuse', async () => {
        const list = (): unknown[] => [HEADER(), EVENT('E1'), EVENT('E2', [{ type: 'v2RunTrigger', target: 'E3', indent: 0 }]), EVENT('E3'), EVENT('E4')]
        const cases: [string, () => Promise<void> | void][] = [
            ['rename', () => { eventRows()[2].click(); flushSync(); rename('E3x') }],
            ['move', async () => { await menuAction(4, 'move-top') }],
            ['add', () => { click('studio-scripts-event-add') }],
            ['trigger on', () => {
                eventRows()[1].click()
                flushSync()
                const select = part('studio-scripts-event-on') as HTMLSelectElement
                select.value = 'input'
                select.dispatchEvent(new Event('change', { bubbles: true }))
            }],
        ]
        for (const [label, act] of cases) {
            await unmountAll()
            dropRig()
            resetToastHostForTests()
            await start(list())
            click('studio-scripts-select-toggle')
            check(2)
            const before = steps(rig)
            await act()
            await settle()
            expect(steps(rig), label).toBe(before + 1)
            expect(notice(), label).toBe('')
            expect(countText(), label).toContain(fillLang(L.sidebarUi.nSelected, { count: 0 }))
            const total = live().length
            check(1)
            click('studio-scripts-selection-delete')
            await settle()
            expect(notice(), label).toBe('')
            expect(live().length, label).toBe(total - 1)
        }
    })

    test('an Undo of an editor step with checks held refuses the next selection Delete cleanly (accepted limitation)', async () => {
        await start([HEADER(), EVENT('E1'), EVENT('E2', [{ type: 'v2RunTrigger', target: 'E3', indent: 0 }]), EVENT('E3')])
        eventRows()[2].click()
        flushSync()
        rename('E3x')
        await settle()
        click('studio-scripts-select-toggle')
        check(2)
        rig.service.undo(A)
        await settle()
        const afterUndo = bytes()
        click('studio-scripts-selection-delete')
        await settle()
        expect(notice()).toBe(L.studioScriptsChangedElsewhere)
        expect(bytes()).toBe(afterUndo)
        expect(countText()).toContain(fillLang(L.sidebarUi.nSelected, { count: 0 }))
    })
})

describe('T9: the header row', () => {
    test('row 0 is never listed and a rename never touches its run-trigger target', async () => {
        await start(HEADER_RUNTRIGGER())
        expect(eventRows().length).toBe(2)
        expect(parts('studio-scripts-event-row').map((row) => row.dataset.index)).toEqual(['1', '2'])
        eventRows()[0].click()
        flushSync()
        rename('Changed')
        await settle()
        expect((live()[0].effect as Row[])[1].target).toBe('E1')
    })
})

describe('T10: rows the editor cannot read', () => {
    test('a string row and a row without effect are inert; the others stay editable', async () => {
        await start([HEADER(), EVENT('E1'), 'x', { comment: 'plain', type: 'start', conditions: [] }, EVENT('E4')])
        const before = bytes()
        expect(parts('studio-scripts-unreadable-row').length).toBe(2)
        expect(document.querySelector('[data-part="studio-scripts-event-menu"][data-index="2"]')).toBeNull()
        expect(document.querySelector('[data-part="studio-scripts-event-menu"][data-index="3"]')).toBeNull()
        expect(bytes()).toBe(before)
        await menuAction(1, 'copy')
        expect(itemState(4)['paste-above']).toBe(true)
    })

    test('each inert row has a Remove named by its event number; a landed repair drops the selection and the checks', async () => {
        await start([HEADER(), EVENT('E1'), 'x', EVENT('E3'), { comment: 'plain', type: 'start', conditions: [] }])
        const buttons = parts('studio-scripts-unreadable-remove')
        expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([L.studioScriptsUnreadableRemoveName(2), L.studioScriptsUnreadableRemoveName(4)])
        eventRows()[0].click()
        flushSync()
        click('studio-scripts-select-toggle')
        check(1)
        check(3)
        expect(document.querySelectorAll('input[type="checkbox"]:checked').length).toBe(2)
        buttons[0].click()
        await settle()
        expect(steps(rig)).toBe(1)
        expect(live().length).toBe(4)
        expect(document.querySelectorAll('input[type="checkbox"]:checked').length).toBe(0)
        expect(part('studio-scripts-event-name')).toBeNull()
        expect(toastHost.visible.map((toast) => toast.text)).toEqual([L.studioScriptsRowRemoved(L.sidebarUi.unnamedTrigger)])
    })
})

describe('T11: hostile card text', () => {
    test('names, values, types, code and indents reach the page as text with a clamped indent', async () => {
        const evil = ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '"><svg onload=alert(1)>']
        const effects = [
            { type: 'v2SetVar', var: evil[0], value: evil[1], valueType: 'value', operator: '=', indent: '1;background:url(x)' },
            { type: 'v2SetVar', var: 'a', value: evil[2], valueType: 'value', operator: '=', indent: 999999 },
            { type: 'madeUp' + evil[0] },
            { type: 'triggerlua', code: evil[1] },
        ]
        await start([HEADER(), EVENT(evil[0], effects), EVENT(evil[2])])
        eventRows()[0].click()
        flushSync()
        await vi.waitFor(() => expect(parts('studio-scripts-effect-row')[0].textContent).toContain('img src=x'))
        const scope = [...eventRows(), ...parts('studio-scripts-effect-row')]
        for (const element of scope) expect(element.querySelector('img,script,svg')).toBeNull()
        expect(document.querySelector('[data-part="studio-scripts-events"] img, [data-part="studio-scripts-effects"] img, [data-part="studio-scripts-effects"] script')).toBeNull()
        const rows = parts('studio-scripts-effect-row')
        expect(rows[0].getAttribute('style')).toBe('margin-inline-start: 0rem;')
        expect(rows[1].getAttribute('style')).toBe('margin-inline-start: 10rem;')
        expect(eventRows()[0].textContent).toContain(evil[0])
    })
})

describe('T11b: over-limit row text', () => {
    test('a name, a Trigger On value, an effect type and a Lua code are cut at the limit without half a surrogate pair', async () => {
        const limit = 2000
        const pair = '\u{1F600}'
        const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/
        // The pair straddles the cut: its high half is character 1999, so the cut keeps 1999 characters.
        const name = 'a'.repeat(limit - 1) + pair + 'NAMETAIL'
        const on = 'o'.repeat(limit + 500) + 'ONTAIL'
        const unknownType = 'u'.repeat(limit + 500) + 'TYPETAIL'
        const code = 'c'.repeat(limit - 1) + pair + 'CODETAIL'
        await start([HEADER(), { ...EVENT(name, [{ type: unknownType }, { type: 'triggerlua', code }]), type: on }])
        const row = eventRows()[0]
        const shownName = row.querySelector('.font-bold')!.textContent!
        expect(shownName).toBe('a'.repeat(limit - 1))
        expect(row.textContent).not.toContain('NAMETAIL')
        expect(row.textContent).toContain(`Other: ${'o'.repeat(limit)}`)
        expect(row.textContent).not.toContain('o'.repeat(limit + 1))
        expect(row.textContent).not.toContain('ONTAIL')
        expect(lone.test(row.textContent!)).toBe(false)
        row.click()
        flushSync()
        await vi.waitFor(() => expect(parts('studio-scripts-effect-row')).toHaveLength(2))
        const [unknownRow, luaRow] = parts('studio-scripts-effect-row')
        expect(unknownRow.textContent).toContain('u'.repeat(limit))
        expect(unknownRow.textContent).not.toContain('u'.repeat(limit + 1))
        expect(unknownRow.textContent).not.toContain('TYPETAIL')
        const shownCode = luaRow.querySelector('[data-part="studio-scripts-effect-lua"] .font-mono')!.textContent!
        expect(shownCode).toBe('c'.repeat(limit - 1))
        expect(luaRow.textContent).not.toContain('CODETAIL')
        expect(lone.test(luaRow.textContent!)).toBe(false)
    })
})

describe('T12: kinds, marker and header note', () => {
    test('the marker is shown exactly when the event runs on every trigger, with each kind named', async () => {
        const firsts: unknown[][] = [
            [{ type: 'triggerlua', code: 'x' }], [{ type: 'triggercode', code: 'x' }], [{ type: 'v2SetVar', var: 'a', value: '', valueType: 'value', operator: '=', indent: 0 }],
            [{ type: 'setvar', var: 'a', value: '', operator: '=' }], [{ type: 'madeUp' }], [],
        ]
        for (const effect of firsts) {
            await unmountAll()
            dropRig()
            const row = EVENT('E1', effect)
            await start([HEADER(), row])
            expect(part('studio-scripts-every-trigger') !== null, JSON.stringify(effect)).toBe(runsOnEveryTrigger(row))
            if (part('studio-scripts-every-trigger') !== null) expect(part('studio-scripts-every-trigger')!.textContent).not.toContain('Lua')
            eventRows()[0].click()
            flushSync()
            parts('studio-scripts-effect-row').forEach((el, index) => expect(el.dataset.kind).toBe(effectKindOf((effect[index] as Row).type)))
        }
    })

    test('each first-effect kind shows its own marker, kind and part, from literal expectations', async () => {
        const v2 = { type: 'v2SetVar', var: 'a', value: '', valueType: 'value', operator: '=', indent: 0 }
        const table: { first: Row | null; marker: boolean; kind: string | null; part: string | null; copy: string }[] = [
            { first: { type: 'triggerlua', code: 'x' }, marker: true, kind: 'lua', part: 'studio-scripts-effect-lua', copy: 'Lua script: it runs when this event runs' },
            { first: { type: 'triggercode', code: 'x' }, marker: true, kind: 'legacy', part: 'studio-scripts-effect-legacy', copy: "Old script type: this app doesn't run it" },
            { first: v2, marker: false, kind: 'v2', part: null, copy: '' },
            { first: { type: 'setvar', var: 'a', value: '', operator: '=' }, marker: false, kind: 'v1', part: 'studio-scripts-effect-other', copy: 'A V1 effect (setvar)' },
            { first: { type: 'madeUp' }, marker: false, kind: 'unknown', part: 'studio-scripts-effect-unknown', copy: `"madeUp" isn't an effect this app knows` },
            { first: null, marker: false, kind: null, part: null, copy: '' },
        ]
        const kindParts = ['studio-scripts-effect-lua', 'studio-scripts-effect-legacy', 'studio-scripts-effect-other', 'studio-scripts-effect-unknown']
        for (const entry of table) {
            await unmountAll()
            dropRig()
            const label = JSON.stringify(entry.first)
            await start([HEADER(), EVENT('E1', entry.first === null ? [] : [entry.first])])
            expect(part('studio-scripts-every-trigger') !== null, label).toBe(entry.marker)
            if (entry.marker) expect(part('studio-scripts-every-trigger')!.textContent, label).toContain('Starts with script code')
            eventRows()[0].click()
            flushSync()
            if (entry.kind === null) {
                expect(parts('studio-scripts-effect-row'), label).toHaveLength(0)
                continue
            }
            await vi.waitFor(() => expect(parts('studio-scripts-effect-row'), label).toHaveLength(1))
            const row = parts('studio-scripts-effect-row')[0]
            expect(row.dataset.kind, label).toBe(entry.kind)
            for (const name of kindParts) expect(row.querySelector(`[data-part="${name}"]`) !== null, `${label} ${name}`).toBe(name === entry.part)
            if (entry.part !== null) expect(row.querySelector(`[data-part="${entry.part}"]`)!.textContent, label).toContain(entry.copy)
        }
    })

    test('the header note shows exactly when row 0 holds effects after the header, with the Trigger On label', async () => {
        await start([HEADER(), EVENT('E1')])
        expect(part('studio-scripts-extra')).toBeNull()
        await unmountAll()
        dropRig()
        const header = { ...HEADER(), effect: [{ type: 'v2Header', code: '', indent: 0 }, { type: 'v2SetVar' }, { type: 'v2SetVar' }] }
        await start([header, EVENT('E1')])
        expect(part('studio-scripts-extra')!.textContent).toBe(L.studioScriptsHeaderEffects(2, String(L.triggerManual)))
        await unmountAll()
        dropRig()
        await start([{ ...header, type: 'odd' }, EVENT('E1')])
        expect(part('studio-scripts-extra')!.textContent).toBe(L.studioScriptsHeaderEffects(2, L.studioScriptsOtherType('odd')))
    })
})

describe('T13a/c: effect menus and keys through the form', () => {
    const items = (): string[] => [...document.querySelectorAll<HTMLElement>('[data-menu="effect"] [data-action]')].map((item) => item.dataset.action!)
    async function openEffectMenu(index: number): Promise<void> {
        document.querySelector<HTMLElement>(`[data-part="studio-scripts-effect-menu"][data-index="${index}"]`)!.click()
        await settle()
    }
    async function effectAction(index: number, action: string): Promise<void> {
        await openEffectMenu(index)
        document.querySelector<HTMLButtonElement>(`[data-menu="effect"] [data-action="${action}"]`)!.click()
        await settle()
    }
    const effectsNow = (): string => JSON.stringify(live()[1].effect)

    test('each action equals the block rule on the same array', async () => {
        await start([HEADER(), EVENT('E1', corpusArray('W2'))])
        eventRows()[0].click()
        flushSync()
        await effectAction(0, 'delete')
        expect(effectsNow()).toBe(JSON.stringify(deleteEffect(corpusArray('W2'), 0)))
        rig.service.undo(A)
        await settle()
        await effectAction(0, 'move-down')
        expect(effectsNow()).toBe(JSON.stringify(moveEffectDown(corpusArray('W2'), 0)))
        rig.service.undo(A)
        await settle()
        await effectAction(0, 'copy')
        expect(steps(rig)).toBe(0)
        await effectAction(3, 'paste-above')
        expect(effectsNow()).toBe(JSON.stringify(pasteEffects(corpusArray('W2'), 3, copyEffects(corpusArray('W2'), 0)!)))
        rig.service.undo(A)
        await settle()
        await effectAction(2, 'paste-above')
        expect(effectsNow()).toBe(JSON.stringify(pasteEffects(corpusArray('W2'), 2, copyEffects(corpusArray('W2'), 0)!)))
        rig.service.undo(A)
        await settle()
        document.querySelector<HTMLButtonElement>('[data-action="paste-end"]')!.click()
        await settle()
        expect(effectsNow()).toBe(JSON.stringify(pasteEffects(corpusArray('W2'), 4, copyEffects(corpusArray('W2'), 0)!)))
    })

    test('the items per kind are the static table and the disabled ones match the null plans', async () => {
        await start([HEADER(), EVENT('E1', corpusArray('W3'))])
        eventRows()[0].click()
        flushSync()
        await openEffectMenu(3)
        expect(items()).toEqual(['insert-above', 'paste-above', 'delete'])
        await openEffectMenu(3)
        await openEffectMenu(2)
        expect(items()).toEqual(['insert-above', 'paste-above'])
        await openEffectMenu(2)
        await openEffectMenu(0)
        for (const item of document.querySelectorAll<HTMLButtonElement>('[data-menu="effect"] [data-action]')) {
            const action = item.dataset.action as EffectAction
            // Insert above and Edit open the effect sheet, so they are enabled wherever the menu shows them.
            const expected = action === 'insert-above' || action === 'edit' ? true : effectPlan(corpusArray('W3'), 0, action, null) !== null
            expect(item.disabled, action).toBe(!expected)
        }
        expect(items()).toContain('edit')
    })

    test('keys are gated like the menus', async () => {
        await start([HEADER(), EVENT('E1', corpusArray('W3'))])
        eventRows()[0].click()
        flushSync()
        const row = (index: number): HTMLElement => parts('studio-scripts-effect-row')[index]
        const before = bytes()
        keyOn(row(2), 'Delete')
        keyOn(row(2), 'c', { ctrlKey: true })
        keyOn(row(2), 'ArrowUp', { altKey: true })
        keyOn(row(2), 'ArrowDown', { altKey: true })
        await settle()
        expect(bytes()).toBe(before)
        expect(document.querySelector('[data-action="paste-end"]')).toBeNull()
        keyOn(row(3), 'c', { ctrlKey: true })
        keyOn(row(3), 'ArrowUp', { altKey: true })
        keyOn(row(3), 'ArrowDown', { altKey: true })
        await settle()
        expect(bytes()).toBe(before)
        keyOn(row(3), 'Delete')
        await settle()
        expect(effectsNow()).toBe(JSON.stringify(deleteEffect(corpusArray('W3'), 3)))
        rig.service.undo(A)
        await settle()
        keyOn(row(0), 'c', { ctrlKey: true })
        keyOn(row(2), 'v', { ctrlKey: true })
        await settle()
        expect(effectsNow()).toBe(JSON.stringify(pasteEffects(corpusArray('W3'), 2, copyEffects(corpusArray('W3'), 0)!)))
    })
})

describe('T20: a module owner', () => {
    test('the toast Undo of a deleted event restores it, and a menu whose owner is gone writes nothing', async () => {
        h.width = 1200
        const trigger = [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', trigger }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        const list = (): Row[] => db.db.modules[0].trigger as Row[]
        const original = JSON.stringify(list())
        await menuAction(2, 'delete')
        expect(list().length).toBe(3)
        await toastHost.activate(toastHost.visible[0].id)
        await settle()
        expect(JSON.stringify(list())).toBe(original)
        menuOf(1).click()
        await settle()
        rig.open.module = null
        await settle()
        document.querySelector<HTMLButtonElement>('[data-menu="event"] [data-action="delete"]')?.click()
        await settle()
        expect(JSON.stringify(list())).toBe(original)
    })
})