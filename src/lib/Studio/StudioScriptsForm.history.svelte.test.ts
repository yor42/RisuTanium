// @vitest-environment jsdom
/**
 * The scripts form over the real history service: the restore sheet's scripts line, the journal count after many steps, a
 * merge that changed trigger text, the History panel's step texts, and the guarantee that no script runs from the form.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    count: 0,
    runTrigger: vi.fn(),
    runScripted: vi.fn(),
    luaFactory: vi.fn(),
    picked: { file: null as { name: string; data: Uint8Array } | null },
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
vi.mock('../../ts/util', () => ({ selectSingleFile: async () => h.picked.file }))
vi.mock('../../ts/studio/studioBack.svelte', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), registerStudioBackLayer: () => {} }))
vi.mock('../../ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('../../ts/process/moduleRefList', () => ({ moduleListOf: () => [], moduleRefIdsOf: () => [] }))
vi.mock('../../ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('../../ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('../../ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('../../ts/alert', () => ({ alertError: vi.fn() }))
// The script runners and the Lua engine are spies: a call from the form would be a defect.
vi.mock('../../ts/process/triggers', () => ({ runTrigger: h.runTrigger }))
vi.mock('../../ts/process/scriptings', () => ({ runScripted: h.runScripted }))
vi.mock('wasmoon', () => ({ LuaFactory: class { constructor() { h.luaFactory() } } }))
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { languageEnglish } from '../../lang/en'
import type { MergePreview } from '../../ts/studio/assets/mergePreview'
import type { SurvivorDeps } from '../../ts/studio/edit/assetSetters'
import { objListChanged, objRefusalText } from '../../ts/studio/edit/objListCopy'
import { EVENT, HEADER, LUA_ROW } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { buildLuaEdit, triggerLuaKey } from '../../ts/studio/edit/triggerOps'
import { COALESCE_MS } from '../../ts/studio/history/historyModel'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setStudioHistoryOpen, setStudioRestoreSheetOpen, setStudioSelection, studioScreen } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import { A, charWith, click, dropRig, listBytes, makeRig, mountForm, part, parts, settle, steps, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'
import StudioHistoryPanel from './StudioHistoryPanel.svelte'
import StudioRestoreSheet from './StudioRestoreSheet.svelte'

type Row = Record<string, unknown>
const lua = (code: string): Row[] => [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code }] }]
const live = (): Row => db.db.characters[0]
const area = (): HTMLTextAreaElement => part('studio-scripts-lua') as HTMLTextAreaElement
const BIG = '-- line\n'.repeat(3125)

let rig: Rig
const extra: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

async function start(list: unknown, over: Row = {}): Promise<void> {
    rig = makeRig(db, [charWith({ triggerscript: list, ...over })], [], h)
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    setStudioSelection(A, null, null)
    await mountForm(rig)
}

async function mountAside(component: typeof StudioRestoreSheet | typeof StudioHistoryPanel): Promise<void> {
    const host = document.createElement('div')
    document.body.appendChild(host)
    extra.push({ app: mount(component as typeof StudioRestoreSheet, { target: host, props: {} }), host })
    flushSync()
    await settle()
}

async function openSheet(): Promise<void> {
    setStudioHistoryOpen(true)
    setStudioRestoreSheetOpen(true)
    await mountAside(StudioRestoreSheet)
}

async function confirmSheet(): Promise<void> {
    click('studio-restore-confirm')
    await settle()
}

beforeEach(() => {
    setStudioEnabled(true)
    popUpEditorStore.open = false
    h.runTrigger.mockClear()
    h.runScripted.mockClear()
    h.luaFactory.mockClear()
    h.picked.file = null
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} })
})

afterEach(async () => {
    for (const item of extra.splice(0)) {
        await unmount(item.app)
        item.host.remove()
    }
    await unmountAll()
    resetToastHostForTests()
    dropRig()
    setStudioEnabled(false)
    vi.unstubAllGlobals()
})

describe('TS23-F: the restore sheet reverts the scripts line', () => {
    test('two Lua edits more than the window apart are two steps but one journal entry: the line counts entries, and confirming returns the visit-start bytes', async () => {
        await start(lua(BIG))
        expect(BIG.length).toBe(25000)
        const original = listBytes(db)
        area().focus()
        typeInto(area(), `${BIG}a`)
        rig.clock.tick(COALESCE_MS + 1)
        typeInto(area(), `${BIG}ab`)
        expect(steps(rig)).toBe(2)
        await openSheet()
        const lines = parts('studio-restore-line')
        expect(lines).toHaveLength(1)
        expect(lines[0].dataset.list).toBe('trigger')
        expect(lines[0].textContent).toBe(languageEnglish.studioScriptRestoreLine(1))
        await confirmSheet()
        expect(listBytes(db)).toBe(original)
        expect(studioScreen.restoreSheetOpen).toBe(false)
    })

    test('a switch and a Lua edit are two journal entries: the line reads for 2 and confirming returns the visit-start bytes', async () => {
        await start([HEADER(), EVENT('E1')])
        const original = listBytes(db)
        click('studio-scripts-mode-lua')
        click('studio-scripts-mode-confirm-ok')
        await settle()
        rig.clock.tick(COALESCE_MS + 1)
        area().focus()
        typeInto(area(), 'print(1)')
        expect(steps(rig)).toBe(2)
        await openSheet()
        expect(parts('studio-restore-line').map((line) => line.textContent)).toEqual([languageEnglish.studioScriptRestoreLine(2)])
        await confirmSheet()
        expect(listBytes(db)).toBe(original)
    })

    test('an outside change to the list refuses only the scripts line: the fields apply and the notice says why', async () => {
        await start(lua('c0'))
        expect(rig.service.editText(A, 'desc', 'edited').ok).toBe(true)
        area().focus()
        typeInto(area(), 'c0a')
        ;((live().triggerscript as Row[])[0] as Row).comment = 'changed outside'
        flushSync()
        await openSheet()
        expect(parts('studio-restore-line')).toHaveLength(1)
        await confirmSheet()
        expect(live().desc).toBe('')
        const list = live().triggerscript as Row[]
        expect(((list[0].effect as Row[])[0]).code).toBe('c0a')
        expect(list[0].comment).toBe('changed outside')
        expect(studioScreen.restoreSheetOpen).toBe(false)
        expect(studioScreen.notice).toBe(objListChanged('trigger'))
    })
})

describe('TS23-J: the journal after many steps', () => {
    test('500 Lua edits more than the coalesce window apart leave one trigger journal entry', async () => {
        await start(lua(BIG))
        const key = triggerLuaKey('journal')
        for (let i = 1; i <= 500; i += 1) {
            rig.clock.tick(COALESCE_MS + 1)
            expect(rig.service.objEdit(A, buildLuaEdit(`${BIG}${i}`, key).build).ok).toBe(true)
        }
        const journal = rig.service.journalForTests(A)
        expect(journal.get('trigger')).toHaveLength(1)
    })
})

describe('TS24-F: a merge that changed trigger text, then a Lua step through the form', () => {
    const SMILE = ['smile', 'assets/s.png', 'png']
    const SMILE2 = ['smile2', 'assets/s.png', 'png']
    const survivors: SurvivorDeps = { hashOf: () => undefined }
    const mergeModel = (): MergePreview => ({
        ownerKind: 'character',
        kind: 'asset',
        keptName: 'smile',
        removedNames: ['smile2'],
        array: 'additionalAssets',
        rowOps: [{ kind: 'assetRowRemove', array: 'additionalAssets', index: 1, tuple: [...SMILE2], count: 1 }],
        keptRows: [[...SMILE]],
        missingRows: [],
        folderOps: [],
        textEdits: [{ target: 'trigger/0/effect/1/value', offset: 9, from: 'smile2', to: 'smile' }],
        preWrite: [],
        alreadyShows: [],
        notRewritten: [],
        closeNames: [],
        nameLists: [],
        modulesHolding: [],
        folderOutcome: { state: 'absent', kept: null, from: 'none', dropped: [] },
        partialNames: [],
        matchedExactly: false,
    }) as MergePreview

    test('reverting from the merge is refused as mixed and writes nothing', async () => {
        const list = [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'c0' }, { type: 'setvar', var: 'p', value: '{{image::smile2}}', operator: '=' }] }]
        await start(list, { additionalAssets: [[...SMILE], [...SMILE2]] })
        // A revert to a step undoes the steps above it, so the anchor is a Lua step typed before the merge.
        area().focus()
        typeInto(area(), 'c0x')
        const anchor = rig.service.view(A).done[0].id
        rig.clock.tick(COALESCE_MS + 1)
        expect(rig.service.assetMerge(A, mergeModel(), survivors).ok).toBe(true)
        expect((((live().triggerscript as Row[])[0].effect as Row[])[1]).value).toBe('{{image::smile}}')
        rig.clock.tick(COALESCE_MS + 1)
        typeInto(area(), 'c0xa')
        expect(steps(rig)).toBe(3)
        const before = listBytes(db)
        const result = rig.service.revertTo(A, anchor)
        expect(result).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'mixed' } })
        expect(objRefusalText(result.ok === false ? result : {})).toBe(languageEnglish.studioScriptRevertMixed)
        expect(listBytes(db)).toBe(before)
        expect(steps(rig)).toBe(3)
    })
})

describe('T-PANEL: the History panel lists the script steps', () => {
    test('typing lists the Lua step and a switch lists Replace with the new type', async () => {
        await start([HEADER(), EVENT('E1')])
        click('studio-scripts-mode-lua')
        click('studio-scripts-mode-confirm-ok')
        await settle()
        area().focus()
        typeInto(area(), 'print(1)')
        await mountAside(StudioHistoryPanel)
        const texts = parts('studio-history-step').map((row) => row.querySelector('span')?.textContent?.trim())
        expect(texts).toEqual([languageEnglish.studioScriptStep.Lua(), languageEnglish.studioScriptStep.Replace(languageEnglish.studioScriptLua)])
    })
})

describe('TS26: no script runs from the form (a guard: it passes before and after)', () => {
    test('mount, typing, the popup, a switch, an import and an export, and CharacterJS call no runner and no Lua engine', async () => {
        await start([HEADER(), EVENT('E1')], { virtualscript: 'js' })
        // Export on the V2 body.
        click('studio-scripts-export')
        await settle()
        // Import: the picker answers with classic's export bytes.
        h.picked.file = { name: 'triggers.json', data: new TextEncoder().encode(JSON.stringify([EVENT('I1')], null, 2)) }
        click('studio-scripts-import')
        await settle()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        await settle()
        expect(((live().triggerscript as Row[])).length).toBe(3)
        // Switch to Lua, type, open the popup and close it changed.
        click('studio-scripts-mode-lua')
        click('studio-scripts-mode-confirm-ok')
        await settle()
        typeInto(area(), 'print(1)')
        click('studio-scripts-lua-editor')
        popUpEditorStore.value = 'print(2)'
        popUpEditorStore.open = false
        flushSync()
        typeInto(part('studio-scripts-charjs') as HTMLTextAreaElement, 'js2')
        expect(live().virtualscript).toBe('js2')
        expect(h.runTrigger).not.toHaveBeenCalled()
        expect(h.runScripted).not.toHaveBeenCalled()
        expect(h.luaFactory).not.toHaveBeenCalled()
    })
})
