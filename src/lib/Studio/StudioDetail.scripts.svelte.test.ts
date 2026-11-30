// @vitest-environment jsdom
/**
 * T-MOUNT: what the Studio detail mounts for the scripts kind. The form replaces the read-only text view of a loaded
 * character and of a loaded module; a later copy of a shared module id gets the read-only form without a chip; a private
 * character, a stub and a group get none. The history service is a stand-in here, as in `StudioDetail.svelte.test.ts`: the
 * form's own behaviour has its own suites over the real service.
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
    stubModule,
    studioDbOf,
    studioLanguageMock,
} from '../../ts/studio/studioFixtures.test-helpers'

const db = $state({ db: {} as ReturnType<typeof studioDbOf> })
const selection = $state({ selId: 0 })
const ReloadGUIPointer = writable(0)
const MobileGUI = writable(false)
const settingsOpen = writable(false)
const CharConfigSubMenu = writable(0)
const SettingsMenuIndex = writable(-1)
const botMakerMode = writable(false)
const sideBarStore = writable(false)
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
    get QuickSettings() { return QuickSettings },
    get popUpEditorStore() { return popUpEditorStore },
}))
// The scripts form reaches the download and open-link helpers of the app API, whose module needs the real stores; this suite has none.
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => 0, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('./StudioModuleList.svelte', () => ({ default: () => {} }))
vi.mock('../../ts/process/moduleRefList', () => ({
    moduleListOf: (ids: string[]) => listerOver(db.db.modules)(ids),
    moduleRefIdsOf: () => db.db.modules.map((row) => row.id),
}))
vi.mock('../../ts/process/moduleLoader', () => ({ loadModuleStubsOf: async () => ({ kind: 'refused' }), loadModule: async () => null }))
vi.mock('../../ts/process/moduleLorebookRepair', () => ({ lorebookRepairNeed: () => 'none' }))
vi.mock('../../ts/alert', () => ({ alertMd: vi.fn() }))
vi.mock('../../ts/process/moduleListOps', () => ({ giveModuleCopyOwnId: vi.fn() }))
vi.mock('../../lang', () => ({ language: studioLanguageMock() }))

import type { SaveAck } from '../../ts/studio/edit/saveAck.svelte'
import { modeTemplate } from '../../ts/studio/edit/triggerTemplates'
import type { OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import {
    resetStudioHistoryAccessorForTests,
    setStudioHistoryServiceForTests,
    setStudioVisitAckForTests,
} from '../../ts/studio/history/studioHistoryService.svelte'
import { openStudio, resetStudioScreenForTests } from '../../ts/studio/studioScreen.svelte'
import { setStudioEnabled } from '../../ts/studio/studioSwitch.svelte'
import StudioDetail from './StudioDetail.svelte'

let app: ReturnType<typeof mount> | undefined
let host: HTMLElement | undefined

const stubAck = { display: 'saved', canRetry: () => false, retry: () => false, noteEdit: () => {}, dispose: () => {} } as unknown as SaveAck

function installHistoryStub(): void {
    setStudioHistoryServiceForTests({
        useOwner: () => {},
        setAck: () => {},
        closeOpenStep: () => {},
        view: (owner: string) => ({
            ownerKey: owner, phase: 'ready', banner: null, restricted: false, editable: true, persisted: true,
            done: [], undone: [], deleted: [], restore: null,
        }),
    } as unknown as OwnerHistoryService)
    setStudioVisitAckForTests(stubAck)
}

function show(): void {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = mount(StudioDetail, { target: host })
    flushSync()
}

async function remount(): Promise<void> {
    if (app) await unmount(app)
    app = undefined
    host?.remove()
    host = undefined
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const target = (type: 'character' | 'module', id: string) => ({ owner: { type, id }, kind: 'scripts', item: `${id}/scripts:0`, from: 'chat' }) as const
const live = (): Record<string, unknown> => db.db.characters[0] as unknown as Record<string, unknown>
const LUA = [{ comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'print("lua-body")' }] }]
const moduleWith = (id: string, trigger: unknown) => residentModule(id, { trigger } as Partial<ReturnType<typeof residentModule>>)

function setChar(triggerscript: unknown, extra: Record<string, unknown> = {}): void {
    db.db = studioDbOf(makeInput({
        character: makeCharacter({ chats: [makeChat({ id: 'chat-1', name: 'First chat' })], triggerscript: triggerscript as never, ...extra }),
    }))
}

function setModules(modules: ReturnType<typeof residentModule>[]): void {
    db.db = studioDbOf(makeInput({
        character: makeCharacter({ modules: ['res'], chats: [makeChat({ id: 'chat-1', name: 'First chat' })] }),
        modules,
    }))
}

beforeEach(() => {
    localStorage.clear()
    resetStudioScreenForTests()
    settingsOpen.set(false)
    MobileGUI.set(false)
    CharConfigSubMenu.set(0)
    SettingsMenuIndex.set(-1)
    selection.selId = 0
    setStudioEnabled(true)
    installHistoryStub()
})

afterEach(async () => {
    await remount()
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    setStudioEnabled(false)
    localStorage.clear()
})

function expectFormInPlaceOfText(): void {
    expect(part('studio-scripts-form')).not.toBeNull()
    expect(part('studio-detail-text')).toBeNull()
    expect(part('studio-detail-readonly')).toBeNull()
    expect(part('studio-detail-kind')).not.toBeNull()
}

describe('T-MOUNT: the scripts form of a loaded character', () => {
    test('a Lua list mounts the form, the status chip and the classic link, and no text view', () => {
        setChar(LUA)
        openStudio(target('character', 'cha-1'), null)
        show()
        expectFormInPlaceOfText()
        expect(part('studio-detail-classic')).not.toBeNull()
        expect(part('studio-chip')).not.toBeNull()
        expect(part('studio-scripts-lua')).not.toBeNull()
    })

    test('an empty list mounts the form too, with no empty-kind line', () => {
        setChar([])
        openStudio(target('character', 'cha-1'), null)
        show()
        expectFormInPlaceOfText()
        expect(part('studio-detail-classic')).not.toBeNull()
        expect(part('studio-chip')).not.toBeNull()
        expect(document.body.textContent).not.toContain('studioEmptyKind')
    })

    test('a V2 list mounts the form with its rows', () => {
        setChar(modeTemplate('v2'))
        openStudio(target('character', 'cha-1'), null)
        show()
        expectFormInPlaceOfText()
        expect(part('studio-scripts-import')).not.toBeNull()
        expect(part('studio-scripts-export')).not.toBeNull()
    })

    test('opening a character with a CharacterJS text shows its field', () => {
        setChar(LUA)
        live().virtualscript = 'x'
        openStudio(target('character', 'cha-1'), null)
        show()
        expect(part('studio-scripts-charjs')).not.toBeNull()
    })
})

describe('T-MOUNT: the scripts form of a module', () => {
    test('a loaded module mounts the form with its code and the module chip, and no CharacterJS', () => {
        setModules([moduleWith('res', LUA)])
        ;(db.db as unknown as Record<string, unknown>).showUnrecommended = true
        openStudio(target('module', 'res'), null)
        show()
        expectFormInPlaceOfText()
        expect((part('studio-scripts-lua') as HTMLTextAreaElement).value).toBe('print("lua-body")')
        expect(part('studio-chip')).not.toBeNull()
        expect(part('studio-scripts-charjs')).toBeNull()
    })

    test('a module with no trigger list mounts the form, empty', () => {
        setModules([residentModule('res')])
        openStudio(target('module', 'res'), null)
        show()
        expectFormInPlaceOfText()
        expect(part('studio-scripts-lua')).toBeNull()
    })
})

describe('T-MOUNT: a later copy of a shared module id', () => {
    test('shows the read-only form without a chip, acting chips, Import or CharacterJS', () => {
        setModules([moduleWith('res', LUA), moduleWith('res', modeTemplate('v2'))])
        ;(db.db as unknown as Record<string, unknown>).showUnrecommended = true
        openStudio(target('module', 'res#1'), null)
        show()
        expect(part('studio-scripts-form')).not.toBeNull()
        expect(part('studio-detail-text')).toBeNull()
        expect(part('studio-chip')).toBeNull()
        expect(part('studio-scripts-import')).toBeNull()
        expect(part('studio-scripts-charjs')).toBeNull()
        expect(part('studio-scripts-export')).not.toBeNull()
        for (const name of ['studio-scripts-mode-lua', 'studio-scripts-mode-v2', 'studio-scripts-mode-v1']) {
            const chip = part(name) as HTMLButtonElement | null
            if (chip !== null) expect(chip.disabled, name).toBe(true)
        }
    })

    test('the Lua text of a copy is read-only', () => {
        setModules([moduleWith('res', modeTemplate('v2')), moduleWith('res', LUA)])
        openStudio(target('module', 'res#1'), null)
        show()
        const field = part('studio-scripts-lua') as HTMLTextAreaElement
        expect(field.value).toBe('print("lua-body")')
        expect(field.readOnly).toBe(true)
    })

    test('the first holder of the shared id is the editable form with its chip', () => {
        setModules([moduleWith('res', LUA), moduleWith('res', LUA)])
        openStudio(target('module', 'res'), null)
        show()
        expect(part('studio-scripts-form')).not.toBeNull()
        expect(part('studio-chip')).not.toBeNull()
        expect((part('studio-scripts-lua') as HTMLTextAreaElement).readOnly).toBe(false)
    })
})

describe('T-MOUNT: no form', () => {
    test('a private character', () => {
        setChar(LUA, { license: 'private' })
        openStudio(target('character', 'cha-1'), null)
        show()
        expect(part('studio-scripts-form')).toBeNull()
        expect(part('studio-scripts-lua')).toBeNull()
    })

    test('a stub module', () => {
        db.db = studioDbOf(makeInput({ modules: [stubModule('stub')] }))
        openStudio(target('module', 'stub'), null)
        show()
        expect(part('studio-scripts-form')).toBeNull()
    })

    test('a group', () => {
        setChar(LUA)
        live().type = 'group'
        openStudio(target('character', 'cha-1'), null)
        show()
        expect(part('studio-scripts-form')).toBeNull()
    })
})
