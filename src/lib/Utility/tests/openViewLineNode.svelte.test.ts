// @vitest-environment jsdom

/**
 * T4-36: the open conversation shows a run the server's runner holds, as the Node page reads it (nodeHeldRuns), with the same
 * line and Stop as a run the page writes itself; the screen follows the shown saved conversation.
 *
 * REAL: the screen, the conversation engine and the scheduled-run harness's saved conversation. MOCKED: the held-runs view (a
 * plain state object the test sets, standing for what the revision read found), `stopRun` (a spy), the model request, the save
 * loop and the byte store's module, as in openViewLinePageRun.svelte.test.ts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from 'src/ts/process/utility/schedules/tests/scheduledRunRig'

const h = vi.hoisted(() => ({
    stopRun: vi.fn(),
    follow: vi.fn(),
    abortConversationRuns: vi.fn(),
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
    transportKind: () => 'desktop',
}))
// A plain object, as the harness's own tests use: the arm hash covers the stored run item, which a rune proxy would change.
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: {} },
    selIdState: { selId: -1 },
    OpenRealmStore: writable(false),
    RealmInitialOpenChar: writable(null),
    alertStore: writable({ type: 'none', msg: '' }),
}))
vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(async () => ({ ok: true, cards: [], additionalHTML: '' })),
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock('../../UI/Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../../UI/ModelList.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock('src/ts/globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/globalApi.svelte')>()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('src/ts/storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('src/ts/model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
vi.mock('src/ts/studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('src/ts/process/utility/schedules/runCommands', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/utility/schedules/runCommands')>()
    return { ...actual, stopRun: (id: string) => h.stopRun(id) }
})
vi.mock('src/ts/process/utility/schedules/nodeHeldRuns.svelte', () => {
    const state = $state({ shownIds: [] as string[] })
    return { nodeHeldRuns: state, followNodeHeldRuns: (id: string | null) => h.follow(id) }
})
vi.mock('src/ts/process/utility/utilityRuns.svelte', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/utility/utilityRuns.svelte')>()
    h.abortConversationRuns.mockImplementation(actual.abortConversationRuns)
    return { ...actual, abortConversationRuns: (id: string) => h.abortConversationRuns(id) }
})

import { language } from 'src/lang'
import { resetInFlightForTest } from 'src/ts/process/inFlightWork'
import { notePageRun, resetPageRunMirrorForTests } from 'src/ts/process/utility/schedules/pageRunMirror.svelte'
import { resetScheduleRevokeForTests } from 'src/ts/process/utility/schedules/scheduleRevoke'
import { nodeHeldRuns } from 'src/ts/process/utility/schedules/nodeHeldRuns.svelte'
import { resetNativeRunWatchForTests } from 'src/ts/process/utility/schedules/scheduleNativeRunWatch.svelte'
import { ITEM_ID, CONVERSATION_ID, setup, type Harness } from 'src/ts/process/utility/schedules/tests/scheduledRunHarness'
import { abortAllUtilityRuns, liveUtilityConversationIds } from 'src/ts/process/utility/utilityRuns.svelte'
import { openUtilityConversation, stopUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const LINE = 'Scheduled reply being written'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function has(root: HTMLElement, testId: string): boolean {
    return root.querySelector(`[data-testid="${testId}"]`) !== null
}

let harness: Harness

beforeEach(() => {
    resetInFlightForTest()
    resetScheduleRevokeForTests()
    resetPageRunMirrorForTests()
    resetNativeRunWatchForTests()
    resetPageStorageModeForTests()
    h.stopRun.mockReset()
    h.stopRun.mockResolvedValue({ ok: true })
    h.follow.mockReset()
    h.abortConversationRuns.mockClear()
    nodeHeldRuns.shownIds = []
})

afterEach(async () => {
    abortAllUtilityRuns()
    stopUtility()
    resetPageRunMirrorForTests()
    nodeHeldRuns.shownIds = []
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

async function openIdleScreen(): Promise<HTMLElement> {
    harness = await setup()
    Object.assign(DBState.db, { hideRealm: true, realmDirectOpen: false, hideAllImages: false })
    setPageStorageMode({ kind: 'store2' })
    utilitySelection.presetId = 'p1'
    expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
    flushSync()
    return open()
}

describe('T4-36 the open conversation follows a run the server holds', () => {
    test('the screen follows the shown saved conversation and drops it when the screen goes', async () => {
        const root = await openIdleScreen()
        expect(h.follow).toHaveBeenCalledWith(CONVERSATION_ID)
        expect(has(root, 'utility-scheduled-writing')).toBe(false)
        for (const { instance, target } of mounted.splice(0)) {
            await unmount(instance as never)
            target.remove()
        }
        expect(h.follow).toHaveBeenLastCalledWith(null)
    })

    test('a held run shows the line with Stop, and Stop calls stopRun with exactly that id', async () => {
        const root = await openIdleScreen()
        nodeHeldRuns.shownIds = [ITEM_ID]
        flushSync()
        expect(has(root, 'utility-scheduled-writing')).toBe(true)
        expect(byId(root, 'utility-scheduled-writing').textContent).toBe(LINE)
        byId(root, 'utility-scheduled-writing').parentElement?.querySelector('button')?.click()
        flushSync()
        await vi.waitFor(() => expect(h.stopRun).toHaveBeenCalledTimes(1))
        expect(h.stopRun.mock.calls).toEqual([[ITEM_ID]])
        expect(h.abortConversationRuns).not.toHaveBeenCalled()
    })

    test('when the held run is gone from the view the line goes', async () => {
        const root = await openIdleScreen()
        nodeHeldRuns.shownIds = [ITEM_ID]
        flushSync()
        expect(has(root, 'utility-scheduled-writing')).toBe(true)
        nodeHeldRuns.shownIds = []
        flushSync()
        expect(has(root, 'utility-scheduled-writing')).toBe(false)
    })
})
