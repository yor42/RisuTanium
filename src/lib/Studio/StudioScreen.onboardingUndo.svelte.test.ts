// @vitest-environment jsdom
/**
 * Ctrl+Z in an onboarding text field of the real Studio screen: the browser keeps the key while the field differs from
 * the value it had when focused, and at that value Studio history undoes the step.
 * Labels: N = new behaviour (its scratch mutant is the evidence).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

const db = $state({ db: fixtureDb() })
const selection = $state({ selId: 0 })
const quickSettings = $state({ open: true })
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })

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
    }
    return {
        ...stores,
        get DBState() { return db },
        get selIdState() { return selection },
        get QuickSettings() { return quickSettings },
        get popUpEditorStore() { return popUpEditorStore },
    }
})
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks, downloadFile: vi.fn(), openURL: vi.fn(), getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('./StudioModuleList.svelte', () => ({ default: () => {} }))
vi.mock('../Others/Help.svelte', () => ({ default: () => ({}) }))
vi.mock('src/ts/process/moduleRefList', () => ({ moduleListOf: () => [], moduleRefIdsOf: () => [] }))
vi.mock('src/ts/process/moduleLoader', () => ({ loadModuleStubsOf: async () => ({ kind: 'refused' }), loadModule: async () => null }))
vi.mock('src/ts/process/moduleLorebookRepair', () => ({ lorebookRepairNeed: () => 'none' }))
vi.mock('src/ts/process/moduleListOps', () => ({ giveModuleCopyOwnId: vi.fn() }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertMd: vi.fn() }))
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { makeCharacter, makeChat, makeInput, studioDbOf } from 'src/ts/studio/studioFixtures.test-helpers'
import { openStudio, resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { setStudioEnabled } from 'src/ts/studio/studioSwitch.svelte'
import { resetToastHostForTests } from 'src/ts/toast/toastHost.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import { allRowsGeometry, setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import StudioScreen from './StudioScreen.svelte'

function fixtureDb() {
    return studioDbOf(makeInput({
        character: makeCharacter({
            chaId: 'A',
            chats: [makeChat({ id: 'c1', name: 'First chat' })],
            triggerscript: [],
            onboarding: { enabled: true, mode: 'form', title: 'old', description: '', questions: [] },
        } as never),
    }))
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const scriptsTarget = { owner: { type: 'character', id: 'A' }, kind: 'scripts', item: 'A/scripts:0', from: 'chat' } as const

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

function makeService(): OwnerHistoryService {
    const clock = createFakeClock()
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({}),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
    })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(makeAck(clock))
    return service
}

let app: ReturnType<typeof mount> | undefined
let host: HTMLElement | undefined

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

const onboarding = () => (db.db.characters[0] as unknown as { onboarding: { title: string } }).onboarding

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
    if (app) await unmount(app)
    app = undefined
    host?.remove()
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetBackHandlersForTests()
    resetToastHostForTests()
    setStudioEnabled(false)
    setWindowGeometryForTests(undefined)
    vi.unstubAllGlobals()
})

describe('T18 N: Ctrl+Z in the onboarding title', () => {
    test('the browser keeps the key while the field is edited; at its focus value history undoes', async () => {
        const service = makeService()
        openStudio(scriptsTarget, null)
        host = document.createElement('div')
        document.body.appendChild(host)
        app = mount(StudioScreen, { target: host })
        flushSync()
        await settle()
        await settle()
        // The onboarding form loads on demand.
        await vi.dynamicImportSettled()
        await settle()
        expect(document.querySelector('[data-part="studio-onboarding-title"]')).not.toBeNull()
        const title = () => document.querySelector<HTMLInputElement>('[data-part="studio-onboarding-title"]')!
        const ctrlZ = async (): Promise<boolean> => {
            const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, key: 'z' })
            title().dispatchEvent(event)
            flushSync()
            await settle()
            return event.defaultPrevented
        }

        title().focus()
        title().value = 'new'
        title().dispatchEvent(new InputEvent('input', { bubbles: true }))
        await settle()
        expect(await ctrlZ()).toBe(false)
        expect(onboarding().title).toBe('new')
        expect(service.view(A).done).toHaveLength(1)

        title().blur()
        title().focus()
        expect(await ctrlZ()).toBe(true)
        await settle()
        expect(onboarding().title).toBe('old')
        expect(title().value).toBe('old')
    })
})
