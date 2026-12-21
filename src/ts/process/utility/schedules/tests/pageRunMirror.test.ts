// @vitest-environment jsdom

/**
 * The registry of the scheduled runs the page writes itself, and its source in the runner. REAL: the registry, the runner of the
 * harness, the claim port over a memory byte store, the commands (`stopRun`) and the conversation store. MOCKED: the model request,
 * the save loop, the byte store's module, and the conversation store's `appendUserTurn` (a switch that refuses it). The probe is the
 * page's own with no channel behind it, so a revocation passes without a call. The mutants "`runClaimed` never registers", "the
 * entry is not released in the `finally`" and "registered before the append check" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const append = vi.hoisted(() => ({ refuse: false }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
    transportKind: () => 'desktop',
}))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../conversations/conversationStore', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../conversations/conversationStore')>()
    return {
        ...real,
        appendUserTurn: (...args: Parameters<typeof real.appendUserTurn>) => append.refuse ? { ok: false as const, reason: 'full' as const } : real.appendUserTurn(...args),
    }
})

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { resetInFlightForTest } from '../../../inFlightWork'
import { getSavedConversation } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { notePageRun, pageRunIdsFor, resetPageRunMirrorForTests } from '../pageRunMirror.svelte'
import { stopRun } from '../runCommands'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { resetScheduleRevokeForTests } from '../scheduleRevoke'
import { resetScheduleStateForTests } from '../scheduleState'
import { CONVERSATION_ID, ITEM_ID, setup, streamOf, until, type Harness } from './scheduledRunHarness'

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    resetScheduleRevokeForTests()
    resetPageRunMirrorForTests()
    append.refuse = false
})

afterEach(() => {
    abortAllUtilityRuns()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetPageRunMirrorForTests()
    vi.restoreAllMocks()
})

describe('the registry', () => {
    test('an entry is listed for its conversation only, once per schedule id, and a release is idempotent', () => {
        const first = notePageRun('c1', 's1')
        const again = notePageRun('c1', 's1')
        notePageRun('c2', 's2')
        expect(pageRunIdsFor('c1')).toEqual(['s1'])
        expect(pageRunIdsFor('c2')).toEqual(['s2'])
        first()
        first()
        expect(pageRunIdsFor('c1')).toEqual(['s1'])
        again()
        expect(pageRunIdsFor('c1')).toEqual([])
        expect(pageRunIdsFor('c2')).toEqual(['s2'])
    })
})

describe('the runner registers the page run it appended a turn for', () => {
    let h: Harness
    let release: () => void

    async function holdARun(): Promise<{ running: Promise<void> }> {
        h = await setup()
        const held = new Promise<void>((resolve) => { release = resolve })
        rig.request.mockImplementation(async () => {
            await held
            return streamOf(['reply'])
        })
        const running = h.runner.trigger()
        await until(() => rig.request.mock.calls.length > 0)
        return { running }
    }

    test('T14: the entry is listed while the run writes; the real Stop settles it failed stopped with the user turn and no reply, and the entry goes', async () => {
        const { running } = await holdARun()
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([ITEM_ID])

        expect(await stopRun(ITEM_ID)).toEqual({ ok: true })
        release()
        await running

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
        const turns = getSavedConversation(CONVERSATION_ID)?.turns ?? []
        expect(turns.at(-1)).toMatchObject({ role: 'user', content: 'good morning' })
        expect(turns.filter((turn) => turn.role === 'assistant').map((turn) => turn.content)).toEqual(['earlier answer'])
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([])
    })

    test('T16: a run that finishes releases its entry', async () => {
        const { running } = await holdARun()
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([ITEM_ID])
        release()
        await running
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([])
    })

    test('T16: a run whose request fails releases its entry', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => {
            expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([ITEM_ID])
            throw new Error('network down')
        })
        await h.runner.trigger()
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([])
    })

    test('T16: a refused append (the conversation is full) registers nothing', async () => {
        h = await setup()
        append.refuse = true
        rig.request.mockImplementation(async () => streamOf(['reply']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-full' })
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([])
        expect(rig.request).not.toHaveBeenCalled()
    })
})
