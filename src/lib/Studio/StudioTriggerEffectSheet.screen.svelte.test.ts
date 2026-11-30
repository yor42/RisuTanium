// @vitest-environment jsdom
/**
 * S5-K: the effect sheet under the real StudioScreen. The screen's root key handler binds history and search keys and the
 * mouse back button; the sheet must keep Undo, Redo and search from firing underneath it, and the mouse back button closes
 * only the sheet.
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
vi.mock('src/ts/process/triggers', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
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
    const english = await import('src/lang/en')
    return { language: english.languageEnglish }
})

import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { resetOpenModuleIdForTests } from 'src/ts/studio/assets/openModuleForm.svelte'
import { EVENT, HEADER } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { buildEventEffects, triggerRowRef } from 'src/ts/studio/edit/triggerOps'
import { v2DefaultEffect } from 'src/ts/studio/edit/triggerV2Defaults'
import { makeCharacter, makeChat, makeInput, studioDbOf } from 'src/ts/studio/studioFixtures.test-helpers'
import { openStudio, resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { setStudioEnabled } from 'src/ts/studio/studioSwitch.svelte'
import { resetToastHostForTests } from 'src/ts/toast/toastHost.svelte'
import { allRowsGeometry, setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioScreen from './StudioScreen.svelte'

function fixtureDb() {
    const base = studioDbOf(makeInput({ character: makeCharacter({ chaId: 'A' }) }))
    const character = {
        ...base.characters[0],
        desc: 'd0',
        chats: [makeChat({ id: 'c1', name: 'First chat' })],
        triggerscript: [HEADER(), { ...EVENT('E1', [v2DefaultEffect('v2SetVar')]), type: 'start' }],
    }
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
    const service = createOwnerHistoryService({ store: createMemoryStudioStore({}), claim: createClaimDouble(), clock, pageSession: `k${++rigCount}`, registerLeaveFlush: () => () => {} })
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
const effectsOf = (): unknown[] => ((db.db.characters[0] as unknown as { triggerscript: { effect: unknown[] }[] }).triggerscript[1].effect)

const OUTSIDE = { type: 'v2SetVar', var: 'outside', operator: '=', valueType: 'value', value: '1', indent: 0 }

/** `step` records one real history step before the sheet opens, so an Undo that leaks through has something to replay. */
async function openSheet(step: boolean | 'undone' = false): Promise<void> {
    openStudio(scriptsTarget, null)
    mountScreen()
    await settle()
    await makeServiceReady()
    if (step) {
        const rows = db.db.characters[0] as unknown as { triggerscript: unknown[] }
        service.objEdit(A, buildEventEffects(triggerRowRef(rows.triggerscript as never, 1)!, [OUTSIDE] as never).build)
        await settle()
        // An undone step leaves something for a leaked Redo to replay.
        if (step === 'undone') {
            await service.undo(A)
            await settle()
        }
    }
    document.querySelector<HTMLElement>('[data-part="studio-scripts-event-row"]')!.click()
    flushSync()
    await settle()
    document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-menu"][data-index="0"]')!.click()
    await settle()
    document.querySelector<HTMLButtonElement>('[data-menu="effect"] [data-action="edit"]')!.click()
    await settle()
}

let service: OwnerHistoryService
async function makeServiceReady(): Promise<void> {
    await service.whenReady(A)
    await settle()
}

function key(target: Element, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    flushSync()
    return event
}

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
    service = makeRig()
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

describe('S5-K: keys and mouse under the real screen', () => {
    test('Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y inside the sheet replay nothing, and the step list is untouched', async () => {
        await openSheet(true)
        const sheetEl = part('studio-scripts-effect-sheet')!
        expect(sheetEl).not.toBeNull()
        expect(JSON.stringify(effectsOf())).toContain('outside')
        // The target is the sheet itself, not a text entry: the screen skips entries on its own, so only a non-entry target can leak.
        const first = sheetEl
        const before = JSON.stringify(effectsOf())
        const done = service.view(A).done.length
        const undone = service.view(A).undone.length
        const marks = h.marks
        for (const init of [{ key: 'z', ctrlKey: true }, { key: 'z', ctrlKey: true, shiftKey: true }, { key: 'y', ctrlKey: true }, { key: 'z', metaKey: true }]) {
            key(first, init)
            await settle()
            expect(JSON.stringify(effectsOf())).toBe(before)
            expect(service.view(A).done.length).toBe(done)
            expect(service.view(A).undone.length).toBe(undone)
            expect(h.marks).toBe(marks)
            expect(part('studio-scripts-effect-sheet')).not.toBeNull()
        }
    })

    test('Ctrl+Shift+Z and Ctrl+Y inside the sheet redo nothing when a step is waiting to be redone', async () => {
        await openSheet('undone')
        const sheetEl = part('studio-scripts-effect-sheet')!
        expect(sheetEl).not.toBeNull()
        const before = JSON.stringify(effectsOf())
        expect(before).not.toContain('outside')
        const done = service.view(A).done.length
        const undone = service.view(A).undone.length
        expect(undone).toBeGreaterThan(0)
        const marks = h.marks
        for (const init of [{ key: 'z', ctrlKey: true, shiftKey: true }, { key: 'y', ctrlKey: true }, { key: 'z', metaKey: true, shiftKey: true }]) {
            key(sheetEl, init)
            await settle()
            expect(JSON.stringify(effectsOf()), JSON.stringify(init)).toBe(before)
            expect(service.view(A).done.length, JSON.stringify(init)).toBe(done)
            expect(service.view(A).undone.length, JSON.stringify(init)).toBe(undone)
            expect(h.marks, JSON.stringify(init)).toBe(marks)
        }
    })

    test('Ctrl+Z typed in a text field of the sheet is not default-prevented, so the browser undoes the typing', async () => {
        await openSheet()
        const input = document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-sheet"] [data-part="studio-scripts-field"] input, [data-part="studio-scripts-effect-sheet"] [data-part="studio-scripts-field"] textarea')!
        input.focus()
        expect(key(input, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(false)
    })

    test('Ctrl+K inside the sheet is default-prevented and does not open the search', async () => {
        await openSheet()
        const sheetEl = part('studio-scripts-effect-sheet')!
        const event = key(sheetEl, { key: 'k', ctrlKey: true })
        await settle()
        expect(event.defaultPrevented).toBe(true)
        expect(studioScreen.searchOpen).toBe(false)
        expect(part('studio-search-input')).toBeNull()
    })

    test('the mouse back button closes the sheet only', async () => {
        await openSheet()
        const sheetEl = part('studio-scripts-effect-sheet')!
        sheetEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 3 }))
        flushSync()
        await settle()
        expect(part('studio-scripts-effect-sheet')).toBeNull()
        expect(studioScreen.open).toBe(true)
        expect(part('studio-scripts-form')).not.toBeNull()
    })
})
