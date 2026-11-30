// @vitest-environment jsdom
/**
 * The header of the scripts form: the Low Level Access status line and its Change button, an undo over a flag-on module,
 * and the form while the owner's history is still loading.
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ count: 0 }))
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
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { EVENT, HEADER, LUA_ROW } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { buildEventDelete, buildLuaEdit, triggerLuaKey, triggerRowRef } from '../../ts/studio/edit/triggerOps'
import { studioScreen } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, listBytes, makeRig, moduleKey, mountForm, part, steps, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const statusOn = (): boolean => part('studio-scripts-lowlevel')?.textContent?.includes('studioScriptsLowLevelOn') === true
const statusOff = (): boolean => part('studio-scripts-lowlevel')?.textContent?.includes('studioScriptsLowLevelOff') === true

let rig: Rig

beforeEach(() => {
    setStudioEnabled(true)
})

afterEach(async () => {
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
})

describe('TS17-S: the Low Level Access status reads the stored value by truthiness', () => {
    test.each([[true], [1], ['true'], ['false']])('character value %j reads on', async (flag) => {
        rig = makeRig(db, [charWith({ lowLevelAccess: flag })], [], h)
        await mountForm(rig)
        expect(statusOn()).toBe(true)
        expect(statusOff()).toBe(false)
    })

    test.each([[false], [0], [undefined]])('character value %j reads off', async (flag) => {
        const character = charWith({ lowLevelAccess: flag })
        if (flag === undefined) delete character.lowLevelAccess
        rig = makeRig(db, [character], [], h)
        await mountForm(rig)
        expect(statusOff()).toBe(true)
        expect(statusOn()).toBe(false)
    })

    test('a module with the flag 1 reads on, and with the flag absent reads off', async () => {
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', lowLevelAccess: 1 }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        expect(statusOn()).toBe(true)
        await unmountAll()
        dropRig()
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod' }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        expect(statusOff()).toBe(true)
    })

    test.each([[true], [false]])('Change selects the Advanced kind of the owner and writes nothing (flag %j)', async (flag) => {
        rig = makeRig(db, [charWith({ lowLevelAccess: flag })], [], h)
        await mountForm(rig)
        const before = JSON.stringify(db.db.characters)
        click('studio-scripts-lowlevel-change')
        expect(studioScreen.selectedOwnerKey).toBe('character:A')
        expect(studioScreen.selectedKind).toBe('advanced')
        expect(studioScreen.selectedItemId).toBeNull()
        expect(JSON.stringify(db.db.characters)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(rig.marks.count).toBe(0)
        expect(db.db.characters[0].lowLevelAccess).toBe(flag)
    })
})

describe('TS20: an undo over a flag-on module asks nothing', () => {
    const noSheet = (): void => {
        expect(document.querySelector('[role="alertdialog"]')).toBeNull()
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(part('studio-scripts-import-confirm')).toBeNull()
    }

    test('an event delete and its undo land with no sheet', async () => {
        const list = [HEADER(), EVENT('E1'), EVENT('E2')]
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', lowLevelAccess: 1, trigger: list }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        const owner = moduleKey('m1')
        const original = JSON.stringify(db.db.modules[0].trigger)
        const ref = triggerRowRef(db.db.modules[0].trigger as Row[], 1)
        expect(ref).not.toBeNull()
        const result = rig.service.objEdit(owner, buildEventDelete([ref!]).build)
        flushSync()
        expect(result.ok).toBe(true)
        expect((db.db.modules[0].trigger as Row[]).length).toBe(2)
        noSheet()
        rig.service.undo(owner)
        flushSync()
        expect(JSON.stringify(db.db.modules[0].trigger)).toBe(original)
        noSheet()
    })

    test('a Lua edit and its undo ask nothing', async () => {
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', lowLevelAccess: 1, trigger: [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'a' }] }] }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 0 })
        const owner = moduleKey('m1')
        const result = rig.service.objEdit(owner, buildLuaEdit('ab', triggerLuaKey('t')).build)
        flushSync()
        expect(result.ok).toBe(true)
        noSheet()
        rig.service.undo(owner)
        flushSync()
        expect(((db.db.modules[0].trigger as Row[])[0].effect as Row[])[0].code).toBe('a')
        noSheet()
    })
})

describe('T-BUSY: the owner history is still loading', () => {
    test('the form is aria-busy, the chips and Import are disabled, the Lua field is read-only, and a tap writes nothing', async () => {
        rig = makeRig(db, [charWith({ triggerscript: [HEADER(), EVENT('E1')] })], [], h)
        await mountForm(rig, {}, false)
        const form = part('studio-scripts-form') as HTMLElement
        expect(form.getAttribute('aria-busy')).toBe('true')
        for (const name of ['studio-scripts-mode-lua', 'studio-scripts-mode-v2', 'studio-scripts-import']) {
            expect((part(name) as HTMLButtonElement).disabled).toBe(true)
        }
        const before = listBytes(db)
        part('studio-scripts-mode-lua')?.click()
        flushSync()
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(listBytes(db)).toBe(before)
        expect(rig.marks.count).toBe(0)
    })

    test('a Lua list shows a read-only field that ignores input while loading', async () => {
        rig = makeRig(db, [charWith({ triggerscript: [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'x' }] }] })], [], h)
        await mountForm(rig, {}, false)
        const area = part('studio-scripts-lua') as HTMLTextAreaElement
        expect(area.readOnly || area.disabled).toBe(true)
        const before = listBytes(db)
        typeInto(area, 'xy')
        expect(listBytes(db)).toBe(before)
        expect(rig.marks.count).toBe(0)
        expect((part('studio-scripts-lua-editor') as HTMLButtonElement).disabled).toBe(true)
    })

    test('once the history is ready the form is no longer busy and the chips act', async () => {
        rig = makeRig(db, [charWith({ triggerscript: [HEADER(), EVENT('E1')] })], [], h)
        await mountForm(rig)
        expect((part('studio-scripts-form') as HTMLElement).getAttribute('aria-busy')).toBeNull()
        expect((part('studio-scripts-mode-lua') as HTMLButtonElement).disabled).toBe(false)
        expect(rig.service.view(A).done.length).toBe(0)
    })
})

describe('chips', () => {
    test('the pressed chip follows the live list and V1 stays hidden until the setting is on', async () => {
        rig = makeRig(db, [charWith({ triggerscript: [HEADER(), EVENT('E1')] })], [], h)
        await mountForm(rig)
        expect(part('studio-scripts-mode-v2')?.getAttribute('aria-pressed')).toBe('true')
        expect(part('studio-scripts-mode-lua')?.getAttribute('aria-pressed')).toBe('false')
        expect(part('studio-scripts-mode-v1')).toBeNull()
        db.db.showDeprecatedTriggerV1 = true
        flushSync()
        expect(part('studio-scripts-mode-v1')).not.toBeNull()
    })
})
