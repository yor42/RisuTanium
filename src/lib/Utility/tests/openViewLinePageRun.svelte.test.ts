// @vitest-environment jsdom

/**
 * #2553: the open conversation follows a scheduled run the page itself is writing. T12 (reproducer for the missing line: on a
 * screen without it the text is not found), T13 and T15 (guards).
 *
 * REAL: the scheduled runner of the harness (held on its model request), the page-run registry the runner fills, `stopRun` with the
 * claim registry behind it (the probe answers unavailable, so the revocation passes without a call), the conversation engine and
 * the screen. MOCKED: the model request, the save loop, the byte store's module, and the screen fixture's stores and dialogs as in
 * runNowLeave.svelte.test.ts. `stopRun` and `abortConversationRuns` are spied around their real bodies.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from 'src/ts/process/utility/schedules/tests/scheduledRunRig'

const h = vi.hoisted(() => ({
    stopRun: vi.fn(),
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
    h.stopRun.mockImplementation(actual.stopRun)
    return { ...actual, stopRun: (id: string) => h.stopRun(id) }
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
import { resetNativeRunWatchForTests } from 'src/ts/process/utility/schedules/scheduleNativeRunWatch.svelte'
import { ITEM_ID, CONVERSATION_ID, setup, streamOf, until, type Harness } from 'src/ts/process/utility/schedules/tests/scheduledRunHarness'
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
let release: () => void

/** The harness runner, held on its model request, with the screen open on its conversation and the own send idle. */
async function holdARunOnOpenScreen(): Promise<{ root: HTMLElement, running: Promise<void> }> {
    harness = await setup()
    Object.assign(DBState.db, { hideRealm: true, realmDirectOpen: false, hideAllImages: false })
    setPageStorageMode({ kind: 'store2' })
    utilitySelection.presetId = 'p1'
    expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
    flushSync()
    const root = open()
    const held = new Promise<void>((resolve) => { release = resolve })
    rig.request.mockImplementation(async () => {
        await held
        return streamOf(['reply'])
    })
    const running = harness.runner.trigger()
    await until(() => rig.request.mock.calls.length > 0)
    return { root, running }
}

beforeEach(() => {
    resetInFlightForTest()
    resetScheduleRevokeForTests()
    resetPageRunMirrorForTests()
    resetNativeRunWatchForTests()
    resetPageStorageModeForTests()
    h.stopRun.mockClear()
    h.abortConversationRuns.mockClear()
})

afterEach(async () => {
    release?.()
    abortAllUtilityRuns()
    stopUtility()
    resetPageRunMirrorForTests()
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('the open conversation follows a scheduled run the page writes (#2553)', () => {
    test('T12 a page run on the shown conversation, own send idle, shows the line with Stop', async () => {
        const { root, running } = await holdARunOnOpenScreen()
        flushSync()
        expect(utilityConversation.runId).toBeNull()
        expect(has(root, 'utility-scheduled-writing')).toBe(true)
        expect(byId(root, 'utility-scheduled-writing').textContent).toBe(LINE)
        release()
        await running
    })

    test('T13 (G) the line Stop calls stopRun with exactly the schedule id and aborts no conversation run', async () => {
        const { root, running } = await holdARunOnOpenScreen()
        byId(root, 'utility-scheduled-writing').parentElement?.querySelector('button')?.click()
        flushSync()
        await vi.waitFor(() => expect(h.stopRun).toHaveBeenCalled())
        expect(h.stopRun.mock.calls).toEqual([[ITEM_ID]])
        expect(h.abortConversationRuns).not.toHaveBeenCalled()
        release()
        await running
        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('T15 (G) while the own send runs the entry shows no line, and stopRun leaves the own run alone', async () => {
        harness = await setup()
        Object.assign(DBState.db, { hideRealm: true, realmDirectOpen: false, hideAllImages: false })
        setPageStorageMode({ kind: 'store2' })
        utilitySelection.presetId = 'p1'
        expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
        const root = open()
        rig.request.mockImplementation(() => new Promise(() => {}))
        const input = byId<HTMLTextAreaElement>(root, 'utility-input')
        input.value = 'go'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.send)?.click()
        flushSync()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        const runId = utilityConversation.runId

        const releaseEntry = notePageRun(CONVERSATION_ID, ITEM_ID)
        flushSync()
        expect(has(root, 'utility-scheduled-writing')).toBe(false)

        expect(await (await import('src/ts/process/utility/schedules/runCommands')).stopRun(ITEM_ID)).toEqual({ ok: true })
        expect(utilityConversation.runId).toBe(runId)
        expect(liveUtilityConversationIds()).toContain(CONVERSATION_ID)
        releaseEntry()
    })
})
