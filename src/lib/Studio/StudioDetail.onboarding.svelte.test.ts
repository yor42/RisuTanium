// @vitest-environment jsdom
/**
 * The onboarding form in the scripts kind of the Studio detail: a loaded character gets it after the scripts form, for
 * the character the detail names; a private character and a group get none (the scripts kind mounts neither form). The
 * history service is a stand-in, as in `StudioDetail.scripts.svelte.test.ts`.
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence), G = guard.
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

// The onboarding form loads on demand: an assertion about its presence or absence waits for that load.
async function formSettled(): Promise<void> {
    await vi.dynamicImportSettled()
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

describe('ST1a the onboarding form in the scripts kind', () => {
    test('R: a loaded character shows its own form after the scripts form, with no undo note', async () => {
        setChar(LUA, { onboarding: { enabled: false, mode: 'form', questions: [] } })
        openStudio(target('character', 'cha-1'), null)
        show()
        await formSettled()
        expect(part('studio-scripts-form')).not.toBeNull()
        const section = part('studio-char-onboarding-form')
        expect(section).not.toBeNull()
        expect(part('studio-char-onboarding-note')).toBeNull()
        const enable = part('studio-onboarding-enable') as HTMLInputElement
        expect(enable.checked).toBe(false)
        ;(live().onboarding as { enabled: boolean }).enabled = true
        flushSync()
        expect(enable.checked).toBe(true)
        expect(part('studio-scripts-form')!.compareDocumentPosition(section!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('R: an empty script list shows the form too', async () => {
        setChar([])
        openStudio(target('character', 'cha-1'), null)
        show()
        await formSettled()
        expect(part('studio-char-onboarding-form')).not.toBeNull()
    })

    test('G: a private character shows no onboarding form (passes before and after)', async () => {
        setChar(LUA, { license: 'private' })
        openStudio(target('character', 'cha-1'), null)
        show()
        await formSettled()
        expect(part('studio-char-onboarding-form')).toBeNull()
    })

    test('G: a group and a module scripts kind show none (passes before and after)', async () => {
        setChar(LUA)
        live().type = 'group'
        openStudio(target('character', 'cha-1'), null)
        show()
        await formSettled()
        expect(part('studio-char-onboarding-form')).toBeNull()
    })

    test('G: a module owner shows none', async () => {
        await remount()
        setModules([moduleWith('res', LUA)])
        openStudio(target('module', 'res'), null)
        show()
        await formSettled()
        expect(part('studio-scripts-form')).not.toBeNull()
        expect(part('studio-char-onboarding-form')).toBeNull()
    })

    test('R: a form that fails to load leaves the scripts form and says so', async () => {
        vi.doMock('./StudioOnboardingForm.svelte', () => { throw new Error('chunk load failed') })
        try {
            setChar(LUA)
            openStudio(target('character', 'cha-1'), null)
            show()
            await vi.waitFor(() => expect(part('studio-onboarding-load-failed')).not.toBeNull())
            expect(part('studio-onboarding-load-failed')!.getAttribute('role')).toBe('alert')
            expect(part('studio-scripts-form')).not.toBeNull()
            expect(part('studio-char-onboarding-form')).toBeNull()
        } finally {
            vi.doUnmock('./StudioOnboardingForm.svelte')
        }
    })
})
