// @vitest-environment jsdom
/**
 * CharacterJS inside the scripts form of the Studio screen: when the field shows, its step and undo, a stored non-text value,
 * the field that stays once shown, and the focus the header Undo leaves. The history service is the real one on the memory
 * doubles; the screen is the real StudioScreen.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({
    getSaveMarkCount: () => h.marks,
    readImage: vi.fn(async () => undefined),
    aiWatermarkingLawApplies: vi.fn(() => false),
    getFileSrc: vi.fn(async () => ''),
    AppendableBuffer: class {},
    LocalWriter: class {},
    VirtualWriter: class {},
    downloadFile: vi.fn(),
    openURL: vi.fn(),
    saveAsset: vi.fn(async () => ''),
}))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })),
}))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('src/ts/util', async () => {
    const real = await vi.importActual<typeof import('src/ts/util')>('src/ts/util')
    return {
        checkPersonaBinded: real.checkPersonaBinded,
        getUserName: real.getUserName,
        getPersonaPrompt: real.getPersonaPrompt,
        getUserIcon: real.getUserIcon,
        livePersona: real.livePersona,
        pickHashRand: real.pickHashRand,
        replaceAsync: real.replaceAsync,
        findCharacterbyId: () => ({ name: 'Unknown Character' }),
        parseKeyValue: () => [],
        sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
        selectSingleFile: vi.fn(),
        asBuffer: vi.fn(() => new Uint8Array()),
    }
})
vi.mock('src/ts/model/modellist', () => ({
    getModelInfo: vi.fn(() => ({ id: 'placeholder', name: 'Placeholder Model', shortName: 'Placeholder', internalID: 'placeholder', format: 0, provider: 0, tokenizer: 0 })),
}))
vi.mock('src/ts/media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('src/ts/rpack/rpack_js', () => ({ decodeRPack: vi.fn(async () => new Uint8Array()), encodeRPack: vi.fn(async () => new Uint8Array()) }))
vi.mock('src/ts/interchangeability', () => ({ convertCharacterToModule: vi.fn(), convertModuleToCharacter: vi.fn() }))
vi.mock('src/ts/characterCards', () => ({ exportCharacterCard: vi.fn(), importCharacterProcess: vi.fn() }))
vi.mock('src/ts/process/lorebook.svelte', () => ({ convertExternalLorebook: vi.fn((v: unknown) => v) }))
vi.mock('katex', async () => await vi.importActual<typeof import('katex')>('katex'))

const db = $state({ db: fixtureDb() })
const selection = $state({ selId: 0 })
const quickSettings = $state({ open: true })

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const stores = {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
        selectedCharID: writable(0),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
        CurrentTriggerIdStore: writable(null),
    }
    return {
        ...stores,
        get DBState() { return db },
        get selIdState() { return selection },
        get QuickSettings() { return quickSettings },
        get popUpEditorStore() { return { open: false, value: '', mode: 'default', language: 'markdown' } },
    }
})
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('src/ts/alert', async () => {
    const { writable } = await import('svelte/store')
    return {
        alertError: vi.fn(),
        alertInput: vi.fn(async () => ''),
        alertNormal: vi.fn(),
        alertSelect: vi.fn(async () => ''),
        alertConfirm: vi.fn(async () => true),
        alertClear: vi.fn(),
        alertModuleSelect: vi.fn(async () => -1),
        alertStore: writable({ type: '', msg: '' }),
        alertWait: vi.fn(),
    }
})
vi.mock('src/ts/process/moduleRefList', () => ({ moduleListOf: () => [], moduleRefIdsOf: () => [] }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { resetOpenModuleIdForTests } from 'src/ts/studio/assets/openModuleForm.svelte'
import { makeCharacter, makeChat, makeInput, studioDbOf } from 'src/ts/studio/studioFixtures.test-helpers'
import { openStudio, resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { setStudioEnabled } from 'src/ts/studio/studioSwitch.svelte'
import { resetToastHostForTests } from 'src/ts/toast/toastHost.svelte'
import { allRowsGeometry, setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioScreen from './StudioScreen.svelte'

// The character is the shared studio fixture: its `virtualscript` is synthetic, because a decoded card carries ''.
function fixtureDb(patch: Record<string, unknown> = {}) {
    const base = studioDbOf(makeInput({ character: makeCharacter({ chaId: 'A' }) }))
    const character = { ...base.characters[0], desc: 'd0', chats: [makeChat({ id: 'c1', name: 'First chat' })], triggerscript: [], ...patch }
    return { ...base, characters: [character] }
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const scriptsTarget = { owner: { type: 'character', id: 'A' }, kind: 'scripts', from: 'chat' } as const

function makeAck(clock: FakeClock): SaveAck {
    const deps: SaveAckDeps = {
        getMarkCount: () => h.marks,
        getCommittedMarkCount: () => 0,
        afterNextCommit: () => {},
        requestSaveNow: () => {},
        getPeerSaveCount: () => 0,
        onStopped: () => () => {},
        isStopped: () => false,
        subscribeFailure: () => () => {},
        currentFailure: () => null,
        frozenKeys: () => new Set<string>(),
        isCharacterUnsavable: () => false,
        onPassStart: () => () => {},
        visible: () => true,
        onVisibilityChange: () => () => {},
        clock,
    }
    return createSaveAck(deps)
}

let rigCount = 0
function makeRig(): OwnerHistoryService {
    const clock = createFakeClock()
    const service = createOwnerHistoryService({ store: createMemoryStudioStore({}), claim: createClaimDouble(), clock, pageSession: `j${++rigCount}`, registerLeaveFlush: () => () => {} })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(makeAck(clock))
    return service
}

const mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function mountScreen(): void {
    const host = document.createElement('div')
    host.style.position = 'relative'
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioScreen, { target: host }), host })
    flushSync()
}

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
}

class ResizeObserverStub {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(): void {
        this.callback([{ contentRect: { width: 1200 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve(): void {}
    disconnect(): void {}
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const field = () => document.querySelector<HTMLTextAreaElement>('[data-part="studio-scripts-form"] [data-part="studio-scripts-charjs"]')
const live = () => db.db.characters[0] as unknown as Record<string, unknown>

function typeInto(element: HTMLTextAreaElement, text: string): void {
    element.value = text
    element.dispatchEvent(new InputEvent('input', { bubbles: true }))
    flushSync()
}

async function press(name: string): Promise<HTMLElement> {
    const button = part(name) as HTMLButtonElement
    button.focus()
    button.click()
    flushSync()
    await settle()
    await settle()
    return button
}

async function open(patch: Record<string, unknown> = {}, settingOn = false): Promise<OwnerHistoryService> {
    db.db = fixtureDb(patch)
    if (settingOn) (db.db as unknown as Record<string, unknown>).showUnrecommended = true
    const service = makeRig()
    openStudio(scriptsTarget, null)
    mountScreen()
    await settle()
    await service.whenReady(A)
    await settle()
    return service
}

const settingValue = () => (db.db as unknown as Record<string, unknown>).showUnrecommended

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetBackHandlersForTests()
    resetStudioScreenForTests()
    db.db = fixtureDb()
    selection.selId = 0
    setStudioEnabled(true)
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    setWindowGeometryForTests(allRowsGeometry())
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    resetStudioHistoryAccessorForTests()
    resetOpenModuleIdForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetBackHandlersForTests()
    resetToastHostForTests()
    setStudioEnabled(false)
    setWindowGeometryForTests(undefined)
    vi.unstubAllGlobals()
})

describe('TS6: when CharacterJS shows', () => {
    test('an empty text and an absent value stay hidden while the setting is off, and the setting is not written', async () => {
        await open({ virtualscript: '' })
        expect(part('studio-scripts-form')).not.toBeNull()
        expect(field()).toBeNull()
        expect(settingValue() === undefined || settingValue() === false).toBe(true)
        const before = settingValue()
        await settle()
        expect(settingValue()).toBe(before)
        await unmount(mounted.pop()!.app)
        const absent = fixtureDb()
        delete (absent.characters[0] as Record<string, unknown>).virtualscript
        db.db = absent
        mountScreen()
        await settle()
        expect(field()).toBeNull()
        expect(settingValue() === undefined || settingValue() === false).toBe(true)
    })

    test.each([['a text', 'x'], ['a foreign number', 5], ['a foreign object', {}]])('%s shows the field', async (_name, value) => {
        await open({ virtualscript: value })
        expect(field()).not.toBeNull()
    })

    test('an empty text shows the field when the setting is on', async () => {
        await open({ virtualscript: '' }, true)
        expect(field()).not.toBeNull()
    })
})

describe('TS6: typing and undo', () => {
    test('an edit is one step with a mark per landed write, and undo restores the text', async () => {
        const service = await open({ virtualscript: 'x' })
        typeInto(field()!, 'xy')
        typeInto(field()!, 'xyz')
        expect(live().virtualscript).toBe('xyz')
        expect(service.view(A).done).toHaveLength(1)
        expect(h.marks).toBe(2)
        service.closeOpenStep(A)
        expect(service.undo(A).ok).toBe(true)
        flushSync()
        expect(live().virtualscript).toBe('x')
        expect(field()!.value).toBe('x')
    })

    test('a foreign 5 shows its note, the first edit writes a string, and undo writes 5 back', async () => {
        const service = await open({ virtualscript: 5 })
        expect(part('studio-field-note')).not.toBeNull()
        expect(part('studio-field-note')?.textContent).toContain('5')
        typeInto(field()!, 'abc')
        expect(live().virtualscript).toBe('abc')
        service.closeOpenStep(A)
        expect(service.undo(A).ok).toBe(true)
        flushSync()
        expect(live().virtualscript).toBe(5)
    })

    test('clearing the text with the setting off keeps the field and does not write the setting', async () => {
        await open({ virtualscript: 'x' })
        typeInto(field()!, '')
        await settle()
        expect(live().virtualscript).toBe('')
        expect(field()).not.toBeNull()
        expect(settingValue() === undefined || settingValue() === false).toBe(true)
    })
})

describe('TS6: the header Undo', () => {
    test('restores the text and leaves focus on the CharacterJS field of the form', async () => {
        const service = await open({ virtualscript: 'j0' })
        ;(part('studio-history-toggle') as HTMLElement).click()
        await settle()
        expect(service.editText(A, 'virtualscript', 'j1', 'single').ok).toBe(true)
        service.closeOpenStep(A)
        flushSync()
        expect(field()!.value).toBe('j1')
        await press('studio-history-undo')
        expect(live().virtualscript).toBe('j0')
        expect(field()!.value).toBe('j0')
        expect(document.activeElement).toBe(field())
    })
})
