// @vitest-environment jsdom
/**
 * The Remove of an inert trigger row in the scripts form over the real history service and the real toast host: the four
 * places (whole-list body, interim V1 body, V2 event list, Lua and legacy bodies), the one removal toast per repair and
 * its action, the row numbers in the accessible names, the disabled state and the focus after a landed repair. Lists come
 * from the shared fixtures, which the card decoder keeps as written.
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
import { buildV1RowAdd } from '../../ts/studio/edit/triggerOps'
import { retireAssetToasts } from '../../ts/studio/edit/studioToasts'
import {
    DAMAGED_THEN_LUA,
    DAMAGED_TWICE,
    EFFECT_STRING,
    EVENT,
    HEADER,
    LEGACY_NONHEAD,
    LUA_NONHEAD,
    LUA_ROW,
    NON_OBJECT_X,
    ONE_DAMAGED,
    V1,
    V1_DAMAGED,
    V1_ROW0_DAMAGED,
    X_LUA_DAMAGED,
} from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { resetToastHostForTests, toastHost } from '../../ts/toast/toastHost.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { setStudioHistoryServiceForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { A, charWith, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const L = languageEnglish
const REMOVE = 'studio-scripts-unreadable-remove'
let rig: Rig
const live = (): Row[] => db.db.characters[0].triggerscript as Row[]
const bytes = (): string => listBytes(db)
const removes = (): HTMLButtonElement[] => parts(REMOVE) as HTMLButtonElement[]
const toastTexts = (): string[] => toastHost.visible.map((toast) => toast.text)
const deleted = (): number => rig.service.view(A).deleted.length

async function start(list: unknown[]): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list })], [], h, false, retireAssetToasts)
    await mountForm(rig)
}

async function press(button: HTMLElement): Promise<void> {
    button.click()
    await settle()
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

// The toast's one action, run: its outcome text says which action it was (Restore says the trigger is restored).
async function runToast(): Promise<string> {
    expect(toastHost.visible).toHaveLength(1)
    await toastHost.activate(toastHost.visible[0].id)
    await settle()
    return toastTexts()[0]
}

describe('RA1/RA9/RA16: the Remove button', () => {
    test('(b) the interim V1 body: one button on the damaged row only, named with its number', async () => {
        await start(NON_OBJECT_X())
        const [button] = removes()
        expect(removes()).toHaveLength(1)
        expect(button.textContent).toBe(L.studioScriptsUnreadableRemove)
        expect(button.getAttribute('aria-label')).toBe(L.studioScriptsUnreadableRemoveName(2))
        expect(button.className).toContain('min-h-11')
        expect(button.disabled).toBe(false)
        expect(button.getAttribute('aria-disabled')).toBe('false')
    })

    test('an editor-readable row has no button in the V1 body, the V2 list or the Lua body', async () => {
        for (const list of [[V1('R0'), V1('R1')], [HEADER(), EVENT('E1')], [LUA_ROW(), V1('R1')]]) {
            await unmountAll()
            await start(list)
            expect(removes()).toHaveLength(0)
        }
    })

    test('(b) Remove lands one step with no item and one Undo toast; the toast Undo restores the bytes', async () => {
        await start(NON_OBJECT_X())
        const original = bytes()
        await press(removes()[0])
        expect(steps(rig)).toBe(1)
        expect(deleted()).toBe(0)
        expect(live()).toEqual([V1('R0')])
        expect(toastTexts()).toEqual([L.studioScriptsRowRemoved(L.sidebarUi.unnamedTrigger)])
        expect(await runToast()).toBe(L.studioAssetUndone)
        expect(bytes()).toBe(original)
    })

    test('(a) the whole-list body is shown for a non-object row 0 and offers Remove on it', async () => {
        await start(['x', V1('R1')])
        expect(part('studio-scripts-unreadable')).not.toBeNull()
        expect(removes()).toHaveLength(1)
        expect(removes()[0].getAttribute('aria-label')).toBe(L.studioScriptsUnreadableRemoveName(1))
        await press(removes()[0])
        expect(live()).toEqual([V1('R1')])
        expect(part('studio-scripts-unreadable')).toBeNull()
    })

    test('a list that is not an array has no Remove', async () => {
        await start({ a: 1 } as unknown as unknown[])
        expect(part('studio-scripts-unreadable')).not.toBeNull()
        expect(removes()).toHaveLength(0)
    })

    test('(c) the V2 list: an inert event has a Remove named by its event number; a readable one has none', async () => {
        await start(EFFECT_STRING())
        expect(removes()).toHaveLength(1)
        expect(removes()[0].getAttribute('aria-label')).toBe(L.studioScriptsUnreadableRemoveName(2))
    })

    test('(c) selection mode still shows the Remove of an inert event', async () => {
        await start(EFFECT_STRING())
        ;(part('studio-scripts-select-toggle') as HTMLElement).click()
        flushSync()
        expect(removes()).toHaveLength(1)
        expect(removes()[0].disabled).toBe(false)
    })

    test('(d) the Lua body lists only the damaged non-head rows, each with Remove; the count note stays', async () => {
        await start(LUA_NONHEAD())
        const rows = parts('studio-scripts-unreadable-row')
        expect(rows).toHaveLength(2)
        // The readable extra row is not listed: the block holds exactly the two inert rows.
        expect(part('studio-scripts-form')?.querySelectorAll('li')).toHaveLength(2)
        expect(removes().map((button) => button.getAttribute('aria-label'))).toEqual([L.studioScriptsUnreadableRemoveName(3), L.studioScriptsUnreadableRemoveName(4)])
        expect(part('studio-scripts-extra')?.textContent).toContain(L.studioScriptsExtraRows(3))
    })

    test('(d) the legacy body lists its damaged non-head row with Remove', async () => {
        await start(LEGACY_NONHEAD())
        expect(parts('studio-scripts-unreadable-row')).toHaveLength(1)
        expect(removes()).toHaveLength(1)
        await press(removes()[0])
        expect(live()).toHaveLength(1)
        expect(toastTexts()).toEqual([L.studioScriptsRowRemoved(L.sidebarUi.unnamedTrigger)])
    })

    test('(d) a Lua list with only readable extra rows shows no inert block', async () => {
        await start([LUA_ROW(), V1('R1')])
        expect(parts('studio-scripts-unreadable-row')).toHaveLength(0)
        expect(part('studio-scripts-form')?.querySelectorAll('li')).toHaveLength(0)
    })

    test('(c) a read-only copy disables the Remove of an inert V2 event with aria-disabled', async () => {
        rig = makeRig(db, [charWith({ triggerscript: EFFECT_STRING() })], [], h)
        await mountForm(rig, { readOnlyCopy: true })
        const [button] = removes()
        expect(button.disabled).toBe(true)
        expect(button.getAttribute('aria-disabled')).toBe('true')
        const before = bytes()
        button.click()
        await settle()
        expect(bytes()).toBe(before)
        expect(steps(rig)).toBe(0)
    })

    test('a read-only copy disables the Remove of the interim V1 body with aria-disabled and writes nothing', async () => {
        rig = makeRig(db, [charWith({ triggerscript: NON_OBJECT_X() })], [], h)
        await mountForm(rig, { readOnlyCopy: true })
        const [button] = removes()
        expect(button.disabled).toBe(true)
        expect(button.getAttribute('aria-disabled')).toBe('true')
        const before = bytes()
        button.click()
        await settle()
        expect(bytes()).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(toastHost.visible).toHaveLength(0)
    })

    test('(d) a Remove while another step changed the row is refused with the changed-elsewhere line and no toast', async () => {
        await start(LUA_NONHEAD())
        const button = removes()[0]
        // An outside insert above the row lands before the page repaints: the button's index is stale.
        live().splice(1, 0, V1('outside'))
        const before = bytes()
        await press(button)
        expect(bytes()).toBe(before)
        expect(part('studio-form-refusal')?.textContent).toBe(L.studioScriptsChangedElsewhere)
        expect(toastHost.visible).toHaveLength(0)
        expect(steps(rig)).toBe(0)
    })
})

describe('RA15: one toast per repair, and its action', () => {
    // Restore rows: the action restores the deleted item at its index.
    test.each([
        ['(b) a damaged V1 row', V1_DAMAGED, 1],
        ['(c) a damaged V2 event', EFFECT_STRING, 2],
        ['(a) row 0, tagged v1, with a readable V1 row 1', V1_ROW0_DAMAGED, 0],
        ['(a) row 0, tagged v1, on a one-row list', ONE_DAMAGED, 0],
    ] as [string, () => unknown[], number][])('Restore: %s', async (_name, make, index) => {
        await start(make())
        const original = bytes()
        await press(removes().find((button) => button.dataset.index === String(index))!)
        expect(toastHost.visible).toHaveLength(1)
        expect(deleted()).toBe(1)
        expect(await runToast()).toBe(L.studioScriptsRowRestored)
        expect(bytes()).toBe(original)
    })

    test('an Undo that throws shows the trigger text, not the first-message text (#1197)', async () => {
        await start(V1_DAMAGED())
        await press(removes().find((button) => button.dataset.index === '1')!)
        setStudioHistoryServiceForTests(new Proxy(rig.service, {
            get: (target, property) => (property === 'restoreDeleted' ? () => { throw new Error('boom') } : Reflect.get(target, property)),
        }))
        expect(await runToast()).toBe(L.studioScriptsRowRestoreFailed)
    })

    // Undo rows: the action undoes the step while it is on top.
    test.each([
        ['untagged, (a) a non-object row 0', () => ['x', V1('R1')], 0],
        ['untagged, (b) a non-object row', NON_OBJECT_X, 1],
        ['untagged, (c) a non-object event', () => [HEADER(), EVENT('E1'), 7], 2],
        ['untagged, (d) a Lua non-head row', LUA_NONHEAD, 2],
        ['(a) index 2 tagged v1 while row 0 stays damaged', DAMAGED_TWICE, 2],
        ['(a) row 0 tagged v1 with a Lua row 1', DAMAGED_THEN_LUA, 0],
    ] as [string, () => unknown[], number][])('Undo: %s', async (_name, make, index) => {
        await start(make())
        const original = bytes()
        await press(removes().find((button) => button.dataset.index === String(index))!)
        expect(toastHost.visible).toHaveLength(1)
        expect(await runToast()).toBe(L.studioAssetUndone)
        expect(bytes()).toBe(original)
    })

    test('(a) row 0 tagged v1 whose new row 0 is a V2 header: an Undo toast, the item restore is refused, Undo puts the bytes back', async () => {
        await start([{ comment: 'd', effect: [{ type: 'x' }] }, HEADER(), EVENT('E1')])
        const original = bytes()
        await press(removes().find((button) => button.dataset.index === '0')!)
        expect(deleted()).toBe(1)
        expect(toastHost.visible).toHaveLength(1)
        const id = rig.service.view(A).deleted[0].id
        expect(rig.service.restoreDeleted(A, id)).toMatchObject({ ok: false })
        expect(await runToast()).toBe(L.studioAssetUndone)
        expect(bytes()).toBe(original)
    })

    test('(a) row 0 tagged v1 whose new row 0 is damaged: an Undo toast puts the bytes back', async () => {
        await start([{ comment: 'd', effect: [{ type: 'x' }] }, { comment: 'd1' }, V1('R2')])
        const original = bytes()
        await press(removes().find((button) => button.dataset.index === '0')!)
        expect(deleted()).toBe(1)
        expect(await runToast()).toBe(L.studioAssetUndone)
        expect(bytes()).toBe(original)
    })

    test('the toast text names the row by its comment', async () => {
        await start([V1('R0'), { comment: 'gone' }])
        await press(removes()[0])
        expect(toastTexts()).toEqual([L.studioScriptsRowRemoved('gone')])
    })

    test('another landed step retires the Undo toast of an untagged repair', async () => {
        await start(NON_OBJECT_X())
        await press(removes()[0])
        expect(toastHost.visible).toHaveLength(1)
        rig.clock.tick(10_000)
        rig.service.objEdit(A, buildV1RowAdd().build)
        await settle()
        expect(toastHost.visible).toHaveLength(0)
    })

    test('a refused repair posts no toast', async () => {
        await start(V1_DAMAGED())
        // The row changes between render and press.
        const button = removes()[0]
        live().unshift(V1('outside'))
        await press(button)
        expect(toastHost.visible).toHaveLength(0)
        expect(steps(rig)).toBe(0)
    })

    test('the F7 control: an inert object at index 2 of ["x", Lua row, damaged] is listed in Recently deleted', async () => {
        await start(X_LUA_DAMAGED())
        await press(removes().find((button) => button.dataset.index === '2')!)
        expect(deleted()).toBe(1)
    })
})

describe('focus after a landed repair', () => {
    test('(a) it goes to the next Remove of the view; at the end to the previous one; with none, to the mode group', async () => {
        await start(['x', V1('R1'), 'y', 'z'])
        expect(removes().map((button) => button.dataset.index)).toEqual(['0', '2', '3'])
        await press(removes()[1])
        await settle()
        expect(removes().map((button) => button.dataset.index)).toEqual(['0', '2'])
        expect(document.activeElement).toBe(removes()[1])
        await press(removes()[1])
        await settle()
        expect(removes().map((button) => button.dataset.index)).toEqual(['0'])
        expect(document.activeElement).toBe(removes()[0])
        await press(removes()[0])
        await settle()
        expect(removes()).toHaveLength(0)
        expect(document.activeElement).toBe(part('studio-scripts-mode'))
    })

    test('(d) a Lua body returns focus to the next inert row, else the mode group', async () => {
        await start(LUA_NONHEAD())
        await press(removes()[0])
        await settle()
        expect(document.activeElement).toBe(removes()[0])
        await press(removes()[0])
        await settle()
        expect(document.activeElement).toBe(part('studio-scripts-mode'))
    })

    test('(c) a V2 repair drops the selection (the event rows take focus through the windowed list, as a delete does)', async () => {
        await start([HEADER(), EVENT('E1'), { ...EVENT('S'), effect: 'oops' }, EVENT('E3')])
        ;(parts('studio-scripts-event-row')[0]).click()
        await settle()
        expect(part('studio-scripts-event-name')).not.toBeNull()
        await press(removes()[0])
        await settle()
        expect(part('studio-scripts-event-name')).toBeNull()
    })

    test('(a) a row-0 repair that changes the body moves focus to the mode group', async () => {
        await start(['x', V1('R1')])
        await press(removes()[0])
        await settle()
        expect(document.activeElement).toBe(part('studio-scripts-mode'))
    })
})

describe('RA11: selection state after a repair lands', () => {
    test('the V2 list drops its selection and checks after a landed repair', async () => {
        await start([HEADER(), EVENT('E1'), { ...EVENT('S'), effect: 'oops' }, EVENT('E3')])
        ;(part('studio-scripts-select-toggle') as HTMLElement).click()
        flushSync()
        const box = document.querySelector<HTMLInputElement>('input[type="checkbox"][data-index="1"]')!
        box.checked = true
        box.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(document.body.textContent).toContain('1')
        await press(removes()[0])
        expect(document.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(0)
    })
})
