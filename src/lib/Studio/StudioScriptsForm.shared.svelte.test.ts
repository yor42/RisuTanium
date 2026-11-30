// @vitest-environment jsdom
/**
 * A later copy of a shared module id (read-only: its Lua text, its export, and no write of any kind), and the owner going
 * away or the view moving on while a question or the popup editor is open (nothing is written). The history service is the
 * real one on the memory doubles; the detail is the real StudioDetail.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    listerOver,
    makeCharacter,
    makeChat,
    makeInput,
    residentModule,
    studioDbOf,
    studioLanguageMock,
} from '../../ts/studio/studioFixtures.test-helpers'

const h = vi.hoisted(() => ({ count: 0, picked: { file: null as { name: string; data: Uint8Array } | null, gate: null as Promise<void> | null } }))
const db = $state({ db: {} }) as LiveDb
const selection = $state({ selId: 0 })
const ReloadGUIPointer = writable(0)
const MobileGUI = writable(false)
const settingsOpen = writable(false)
const CharConfigSubMenu = writable(0)
const SettingsMenuIndex = writable(-1)
const botMakerMode = writable(false)
const sideBarStore = writable(false)
const frozenSaveKeysStore = writable([])
const QuickSettings = $state({ open: true })
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('../../ts/stores.svelte', () => ({
    get DBState() { return db },
    get selIdState() { return selection },
    get ReloadGUIPointer() { return ReloadGUIPointer },
    get MobileGUI() { return MobileGUI },
    get settingsOpen() { return settingsOpen },
    get CharConfigSubMenu() { return CharConfigSubMenu },
    get SettingsMenuIndex() { return SettingsMenuIndex },
    get botMakerMode() { return botMakerMode },
    get sideBarStore() { return sideBarStore },
    get frozenSaveKeysStore() { return frozenSaveKeysStore },
    get QuickSettings() { return QuickSettings },
    get popUpEditorStore() { return popUpEditorStore },
}))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), openURL: vi.fn(), getSaveMarkCount: () => h.count, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/util', () => ({
    selectSingleFile: async () => {
        if (h.picked.gate) await h.picked.gate
        return h.picked.file
    },
}))
vi.mock('../../ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('./StudioModuleList.svelte', () => ({ default: () => {} }))
vi.mock('../../ts/process/moduleRefList', () => ({
    moduleListOf: (ids: string[]) => listerOver(db.db.modules as never)(ids),
    moduleRefIdsOf: () => db.db.modules.map((row) => row.id),
}))
vi.mock('../../ts/process/moduleLoader', () => ({ loadModuleStubsOf: async () => ({ kind: 'refused' }), loadModule: async () => null }))
vi.mock('../../ts/process/moduleLorebookRepair', () => ({ lorebookRepairNeed: () => 'none' }))
vi.mock('../../ts/alert', () => ({ alertMd: vi.fn(), alertError: vi.fn() }))
vi.mock('../../ts/process/moduleListOps', () => ({ giveModuleCopyOwnId: vi.fn() }))
vi.mock('../../lang', () => ({ language: studioLanguageMock() }))

import { downloadFile } from '../../ts/globalApi.svelte'
import { EVENT, HEADER, LUA_ROW } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { characterOwnerKey, moduleOwnerKey } from '../../ts/studio/history/ownerPhase'
import { openStudio, resetStudioScreenForTests, setStudioSelection, studioScreen } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import StudioDetail from './StudioDetail.svelte'
import { charWith, click, dropRig, makeRig, mountForm, part, settle, typeInto, unmountAll, type LiveDb, type Rig } from './StudioScriptsForm.test-helpers'

type Row = Record<string, unknown>
const lua = (code: string): Row[] => [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code }] }]
const v2 = (): Row[] => [HEADER(), EVENT('E1')]
const detailTarget = (type: 'character' | 'module', id: string) => ({ owner: { type, id }, kind: 'scripts', item: `${id}/scripts:0`, from: 'chat' }) as const
const moduleWith = (id: string, trigger: unknown) => residentModule(id, { trigger } as Partial<ReturnType<typeof residentModule>>)

let rig: Rig
let detail: { app: ReturnType<typeof mount>; host: HTMLElement } | null = null

beforeEach(() => {
    setStudioEnabled(true)
    popUpEditorStore.open = false
    popUpEditorStore.value = ''
    h.picked.file = null
    h.picked.gate = null
    vi.mocked(downloadFile).mockClear()
})

afterEach(async () => {
    if (detail !== null) {
        await unmount(detail.app)
        detail.host.remove()
        detail = null
    }
    await unmountAll()
    dropRig()
    resetStudioScreenForTests()
    setStudioEnabled(false)
})

describe('T-SHARED: a later copy of a shared module id', () => {
    const shared = async (first: Row[], second: Row[]): Promise<void> => {
        rig = makeRig(db, [charWith()], [{ id: 'm1', name: 'Mod', trigger: first }, { id: 'm1', name: 'Mod', trigger: second }], h)
        await mountForm(rig, { ownerType: 'module', selectionKey: 'module:m1#1', moduleId: 'm1', slotIndex: 1, readOnlyCopy: true })
    }

    test('the Lua text is shown read-only, typing writes nothing, and no step or mark lands', async () => {
        await shared(v2(), lua('copy-code'))
        const area = part('studio-scripts-lua') as HTMLTextAreaElement
        expect(area.value).toBe('copy-code')
        expect(area.readOnly).toBe(true)
        const before = JSON.stringify(db.db.modules)
        typeInto(area, 'changed')
        await settle()
        expect(JSON.stringify(db.db.modules)).toBe(before)
        expect((part('studio-scripts-lua-editor') as HTMLButtonElement).disabled).toBe(true)
        expect(rig.service.view(moduleOwnerKey('m1')).done).toHaveLength(0)
        expect(rig.marks.count).toBe(0)
    })

    test('the V2 copy exports the given slot, offers no Import, and a disabled chip writes nothing', async () => {
        await shared(lua('first'), v2())
        expect(part('studio-scripts-import')).toBeNull()
        click('studio-scripts-export')
        await settle()
        expect(downloadFile).toHaveBeenCalledTimes(1)
        const [name, text] = vi.mocked(downloadFile).mock.calls[0] as [string, string]
        expect(name).toMatch(/^triggers-\d+\.json$/)
        expect(text).toBe(JSON.stringify(v2().slice(1), null, 2))
        const before = JSON.stringify(db.db.modules)
        part('studio-scripts-mode-lua')?.click()
        flushSync()
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(JSON.stringify(db.db.modules)).toBe(before)
        expect(rig.service.view(moduleOwnerKey('m1')).done).toHaveLength(0)
        expect(rig.marks.count).toBe(0)
    })
})

describe('TS30-S: the owner goes away or the view moves on while something is open', () => {
    const CHA = 'cha-1'

    async function openCharacter(list: Row[], extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
        db.db = studioDbOf(makeInput({
            character: makeCharacter({ chats: [makeChat({ id: 'chat-1', name: 'First chat' })], triggerscript: list as never, ...extra }),
        })) as unknown as LiveDb['db']
        rig = makeRig(db, [], [], h, true)
        openStudio(detailTarget('character', CHA), null)
        mountDetail()
        await rig.service.whenReady(characterOwnerKey(CHA))
        await settle()
        return db.db.characters[0]
    }

    async function openModule(list: Row[]): Promise<Record<string, unknown>> {
        db.db = studioDbOf(makeInput({
            character: makeCharacter({ modules: ['res'], chats: [makeChat({ id: 'chat-1', name: 'First chat' })] }),
            modules: [moduleWith('res', list)],
        })) as unknown as LiveDb['db']
        rig = makeRig(db, [], [], h, true)
        rig.open.module = 'res'
        openStudio(detailTarget('module', 'res'), null)
        mountDetail()
        await rig.service.whenReady(moduleOwnerKey('res'))
        await settle()
        return db.db.modules[0]
    }

    function mountDetail(): void {
        const host = document.createElement('div')
        document.body.appendChild(host)
        detail = { app: mount(StudioDetail, { target: host }), host }
        flushSync()
    }

    const removeOwner = (kind: 'character' | 'module'): void => {
        if (kind === 'character') db.db.characters.splice(0, 1)
        else db.db.modules.splice(0, 1)
        flushSync()
    }

    const doneCount = (kind: 'character' | 'module'): number => rig.service.view(kind === 'character' ? characterOwnerKey(CHA) : moduleOwnerKey('res')).done.length

    test.each([['character'], ['module']] as const)('the mode question open, the %s removed: nothing is written', async (kind) => {
        const owner = kind === 'character' ? await openCharacter(v2()) : await openModule(v2())
        const snapshot = JSON.stringify(owner)
        click('studio-scripts-mode-lua')
        expect(part('studio-scripts-mode-confirm')).not.toBeNull()
        removeOwner(kind)
        await settle()
        expect(part('studio-scripts-mode-confirm')).toBeNull()
        expect(JSON.stringify(owner)).toBe(snapshot)
        expect(doneCount(kind)).toBe(0)
        expect(rig.marks.count).toBe(0)
    })

    test.each([['character'], ['module']] as const)('the import question open, the %s removed: nothing is written', async (kind) => {
        h.picked.file = { name: 'triggers.json', data: new TextEncoder().encode(JSON.stringify([EVENT('I1')], null, 2)) }
        const owner = kind === 'character' ? await openCharacter(v2(), { lowLevelAccess: true }) : await openModule(v2())
        if (kind === 'module') owner.lowLevelAccess = true
        const snapshot = JSON.stringify(owner)
        click('studio-scripts-import')
        // The picker module loads on first use, so the question appears after a real delay.
        for (let waited = 0; part('studio-scripts-import-confirm') === null && waited < 200; waited += 1) {
            await new Promise<void>((resolve) => setTimeout(resolve, 50))
            await settle()
        }
        expect(part('studio-scripts-import-confirm')).not.toBeNull()
        removeOwner(kind)
        await settle()
        expect(part('studio-scripts-import-confirm')).toBeNull()
        expect(JSON.stringify(owner)).toBe(snapshot)
        expect(doneCount(kind)).toBe(0)
        expect(rig.marks.count).toBe(0)
    })

    test.each([['character'], ['module']] as const)('the popup editor open, the %s removed, then closed with new text: nothing is written', async (kind) => {
        const owner = kind === 'character' ? await openCharacter(lua('c0')) : await openModule(lua('c0'))
        const snapshot = JSON.stringify(owner)
        click('studio-scripts-lua-editor')
        expect(popUpEditorStore.open).toBe(true)
        removeOwner(kind)
        await settle()
        popUpEditorStore.value = 'popup text'
        popUpEditorStore.open = false
        flushSync()
        await settle()
        expect(JSON.stringify(owner)).toBe(snapshot)
        expect(doneCount(kind)).toBe(0)
        expect(rig.marks.count).toBe(0)
    })

    test('TS19 (9) F3b: another kind of the same character selected while the picker is pending, flag off: no step and the bytes are unchanged', async () => {
        h.picked.file = { name: 'triggers.json', data: new TextEncoder().encode(JSON.stringify([EVENT('I1')], null, 2)) }
        let release!: () => void
        h.picked.gate = new Promise<void>((resolve) => { release = resolve })
        const owner = await openCharacter(v2())
        const snapshot = JSON.stringify(owner)
        click('studio-scripts-import')
        await settle()
        setStudioSelection(studioScreen.selectedOwnerKey ?? `character:${CHA}`, 'basic', null)
        await settle()
        expect(part('studio-scripts-form')).toBeNull()
        release()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        await settle()
        expect(JSON.stringify(owner)).toBe(snapshot)
        expect(doneCount('character')).toBe(0)
        expect(rig.marks.count).toBe(0)
    })

    test('another kind selected with the popup editor open, then closed with new text: nothing is written', async () => {
        const owner = await openCharacter(lua('c0'))
        const snapshot = JSON.stringify(owner)
        click('studio-scripts-lua-editor')
        expect(popUpEditorStore.open).toBe(true)
        setStudioSelection(studioScreen.selectedOwnerKey ?? `character:${CHA}`, 'basic', null)
        await settle()
        expect(part('studio-scripts-form')).toBeNull()
        popUpEditorStore.value = 'popup text'
        popUpEditorStore.open = false
        flushSync()
        await settle()
        expect(JSON.stringify(owner)).toBe(snapshot)
        expect(doneCount('character')).toBe(0)
        expect(rig.marks.count).toBe(0)
    })
})
