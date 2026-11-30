// @vitest-environment jsdom
/**
 * Import and export of the V2 trigger rows through the scripts form: the file picker is a controllable stand-in, and every
 * cell that changes the world while the picker or the question stands is checked for "nothing written".
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

interface PickedFile { name: string; data: Uint8Array }
const h = vi.hoisted(() => ({
    count: 0,
    toast: vi.fn(),
    picker: { file: null as PickedFile | null, gate: null as Promise<void> | null, calls: 0, fail: false },
}))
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
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), openURL: vi.fn(), getSaveMarkCount: () => h.count, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/util', () => ({
    selectSingleFile: async () => {
        h.picker.calls += 1
        if (h.picker.fail) throw new Error('picker failed')
        if (h.picker.gate) await h.picker.gate
        return h.picker.file
    },
}))
vi.mock('../../ts/toast/toastHost.svelte', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), postToast: h.toast }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { downloadFile } from '../../ts/globalApi.svelte'
import { EVENT, HEADER, LUA_ROW, V1 } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, listBytes, makeRig, mountForm, part, settle, steps, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const base = (): Row[] => [HEADER(), EVENT('E1')]
const incoming = (): Row[] => [EVENT('I1'), EVENT('I2')]
const fileOf = (text: string): PickedFile => ({ name: 'triggers.json', data: new TextEncoder().encode(text) })
// The bytes classic's export writes for a V2 list: every row but the header.
const classicExport = (list: Row[]): PickedFile => fileOf(JSON.stringify(list.slice(1), null, 2))
const notice = (): string | null => part('studio-form-refusal')?.textContent ?? null
const live = (): Row => db.db.characters[0]
const rows = (): Row[] => live().triggerscript as Row[]

let rig: Rig

async function tick(): Promise<void> {
    await settle()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    await settle()
}

/** Holds the picker open until the returned function is called. */
function hold(): () => void {
    let release!: () => void
    h.picker.gate = new Promise<void>((resolve) => { release = resolve })
    return release
}

async function start(over: Row = {}, list: Row[] = base()): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list, ...over })], [], h)
    await mountForm(rig)
}

async function pressImport(): Promise<void> {
    click('studio-scripts-import')
    await tick()
}

beforeEach(() => {
    setStudioEnabled(true)
    h.picker.file = classicExport([HEADER(), ...incoming()])
    h.picker.gate = null
    h.picker.calls = 0
    h.picker.fail = false
    h.toast.mockClear()
    vi.mocked(downloadFile).mockClear()
})

afterEach(async () => {
    await unmountAll()
    dropRig()
    setStudioEnabled(false)
    vi.restoreAllMocks()
})

describe('TS19 (1): the flag on asks first', () => {
    test('the sheet names the owner and the count; Cancel writes nothing; Confirm is one import step with a toast', async () => {
        await start({ lowLevelAccess: true })
        const before = listBytes(db)
        await pressImport()
        const sheet = part('studio-scripts-import-confirm')
        expect(sheet).not.toBeNull()
        expect(part('studio-scripts-import-confirm-body')?.textContent).toContain('Alice')
        expect(part('studio-scripts-import-confirm-body')?.textContent).toContain('2')
        expect(steps(rig)).toBe(0)
        click('studio-scripts-import-confirm-cancel')
        expect(part('studio-scripts-import-confirm')).toBeNull()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        await pressImport()
        click('studio-scripts-import-confirm-ok')
        expect(steps(rig)).toBe(1)
        expect(rows().map((row) => row.comment)).toEqual([HEADER().comment, 'E1', 'I1', 'I2'])
        const step = rig.service.view(A).done[0] as { label?: { kind?: string; action?: string } }
        expect(JSON.stringify(step.label)).toContain('import')
        expect(h.toast).toHaveBeenCalledWith({ kind: 'success', text: 'studioScriptsImported(2)' })
        rig.service.undo(A)
        flushSync()
        expect(listBytes(db)).toBe(before)
    })
})

describe('TS19 (2)(3)(4): when the sheet is asked', () => {
    test('the flag off: no sheet and one step', async () => {
        await start()
        await pressImport()
        expect(part('studio-scripts-import-confirm')).toBeNull()
        expect(steps(rig)).toBe(1)
        expect(rows()).toHaveLength(4)
    })

    test.each([[1], ['true'], ['false']])('the character flag %j asks', async (flag) => {
        await start({ lowLevelAccess: flag })
        await pressImport()
        expect(part('studio-scripts-import-confirm')).not.toBeNull()
        expect(steps(rig)).toBe(0)
    })

    test('the flag turned on while the picker is pending asks', async () => {
        await start()
        const release = hold()
        await pressImport()
        live().lowLevelAccess = true
        flushSync()
        release()
        await tick()
        expect(part('studio-scripts-import-confirm')).not.toBeNull()
        expect(steps(rig)).toBe(0)
    })
})

describe('TS19 (5)(6): the list changed under the question', () => {
    test('row 0 changed during the picker, the mode still V2: nothing is written and the line says so', async () => {
        await start()
        const release = hold()
        await pressImport()
        ;(rows()[0] as Row).comment = 'edited elsewhere'
        flushSync()
        const before = listBytes(db)
        release()
        await tick()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
    })

    test('row 0 changed during the picker with the flag on: no sheet, nothing is written and the line says so', async () => {
        await start({ lowLevelAccess: true })
        const release = hold()
        await pressImport()
        ;(rows()[0] as Row).comment = 'edited elsewhere'
        flushSync()
        const before = listBytes(db)
        release()
        await tick()
        expect(part('studio-scripts-import-confirm')).toBeNull()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
    })

    test.each([['switched to Lua', () => [{ ...LUA_ROW() }]], ['emptied', () => []]] as const)('the list %s during the picker: nothing is written', async (_name, next) => {
        await start()
        const release = hold()
        await pressImport()
        live().triggerscript = next()
        flushSync()
        const before = listBytes(db)
        release()
        await tick()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice() === 'studioScriptsChangedElsewhere' || notice() === null).toBe(true)
    })

    test.each([['switched to Lua', () => [{ ...LUA_ROW() }]], ['emptied', () => []], ['row 0 edited', null]] as const)('the list %s while the sheet stands: Confirm writes nothing and shows ChangedElsewhere', async (_name, next) => {
        await start({ lowLevelAccess: true })
        await pressImport()
        expect(part('studio-scripts-import-confirm')).not.toBeNull()
        if (next === null) (rows()[0] as Row).comment = 'edited elsewhere'
        else live().triggerscript = next()
        flushSync()
        const before = listBytes(db)
        click('studio-scripts-import-confirm-ok')
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsChangedElsewhere')
    })
})

describe('TS19 (7): a file that is not a trigger list', () => {
    test.each([
        ['an element without conditions', JSON.stringify([EVENT('ok'), { comment: 'x' }])],
        ['a non-array', JSON.stringify({ comment: 'x', type: 'start', conditions: [], effect: [] })],
        ['bad JSON', '{not json'],
        ['an empty array', '[]'],
    ])('%s imports nothing', async (_name, text) => {
        await start()
        h.picker.file = fileOf(text)
        const before = listBytes(db)
        await pressImport()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(notice()).toBe('studioScriptsImportNone')
        expect(part('studio-scripts-import-confirm')).toBeNull()
    })
})

describe('TS19 (8) F3a: the owner is gone while the picker is pending', () => {
    test.each([[false], [true]])('character deleted, flag %j: no sheet, no step, the removed object is unchanged', async (flag) => {
        await start({ lowLevelAccess: flag })
        const removed = db.db.characters[0]
        const snapshot = JSON.stringify(removed)
        const release = hold()
        await pressImport()
        db.db.characters.splice(0, 1)
        flushSync()
        release()
        await tick()
        expect(part('studio-scripts-import-confirm')).toBeNull()
        expect(steps(rig)).toBe(0)
        expect(JSON.stringify(removed)).toBe(snapshot)
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('the form unmounted during the picker: nothing is written', async () => {
        await start()
        const release = hold()
        await pressImport()
        const before = listBytes(db)
        await unmountAll()
        release()
        await tick()
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(0)
        expect(h.toast).not.toHaveBeenCalled()
    })
})

describe('TS19 (10): one picker at a time and the guard resets', () => {
    test('a double tap opens one picker', async () => {
        await start()
        const release = hold()
        click('studio-scripts-import')
        click('studio-scripts-import')
        await tick()
        expect(h.picker.calls).toBe(1)
        release()
        await tick()
        expect(steps(rig)).toBe(1)
    })

    test('after Cancel in the picker, a refusal and an error, the next tap opens a picker again', async () => {
        await start()
        h.picker.file = null
        await pressImport()
        expect(h.picker.calls).toBe(1)
        h.picker.file = fileOf('[]')
        await pressImport()
        expect(h.picker.calls).toBe(2)
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        h.picker.fail = true
        await pressImport()
        expect(h.picker.calls).toBe(3)
        expect(logged).toHaveBeenCalled()
        expect(h.toast).toHaveBeenCalledWith({ kind: 'error', text: 'error' })
        h.picker.fail = false
        h.picker.file = classicExport([HEADER(), ...incoming()])
        await pressImport()
        expect(h.picker.calls).toBe(4)
        expect(steps(rig)).toBe(1)
    })
})

describe('TS19 (11): where Import is offered', () => {
    test.each([
        ['Lua', () => [{ ...LUA_ROW() }]],
        ['V1', () => [V1('R0')]],
        ['empty', () => []],
    ] as const)('the %s body has no Import', async (_name, list) => {
        await start({}, list())
        expect(part('studio-scripts-import')).toBeNull()
        expect(part('studio-scripts-export')).toBeNull()
    })

    test('a read-only copy has Export but no Import', async () => {
        rig = makeRig(db, [charWith({ triggerscript: base() })], [{ id: 'm1', name: 'Mod', trigger: base() }, { id: 'm1', name: 'Mod', trigger: base() }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1', moduleId: 'm1', slotIndex: 1, readOnlyCopy: true })
        expect(part('studio-scripts-import')).toBeNull()
        expect(part('studio-scripts-export')).not.toBeNull()
    })
})

describe('T-EXP: export', () => {
    test('downloads every row but the header, under a timestamped name, and lands no step', async () => {
        const list = [HEADER(), EVENT('E1'), EVENT('E2')]
        await start({}, list)
        click('studio-scripts-export')
        await settle()
        expect(downloadFile).toHaveBeenCalledTimes(1)
        const [name, text] = vi.mocked(downloadFile).mock.calls[0] as [string, string]
        expect(name).toMatch(/^triggers-\d+\.json$/)
        expect(text).toBe(JSON.stringify(list.slice(1), null, 2))
        expect(steps(rig)).toBe(0)
        expect(rig.marks.count).toBe(0)
    })
})
