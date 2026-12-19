// @vitest-environment jsdom

/**
 * The page runner of scheduled runs, the request side. REAL: the runner, the claim port over the state chain, the
 * conversation engine and writer, the run registry. MOCKED: the byte store (a memory store), the model request, `DBState`
 * (a plain object), the save loop (a fake) and the clock, zone and visibility (seams).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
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
vi.mock('../../../request/interceptorSuppression', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../../request/interceptorSuppression')>()
    return { ...actual, suppressInterceptorsFor: vi.fn(actual.suppressInterceptorsFor) }
})
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { suppressInterceptorsFor } from '../../../request/interceptorSuppression'
import { getSavedConversation, appendUserTurn } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { CONVERSATION_ID, setup, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    vi.mocked(suppressInterceptorsFor).mockClear()
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const turns = () => getSavedConversation(CONVERSATION_ID)!.turns
type Sent = { tools?: unknown[], forceStreaming?: boolean, blockPlugins?: boolean, usagePurpose?: string, formated?: Array<{ role: string, content: string }>, toolLoop?: { capped: boolean, rounds: number, maxRounds: number } }
const sent = (call = 0) => rig.request.mock.calls[call][0] as Sent

describe('T9: a scheduled request is tool-free', () => {
    test('asks through the main request only, with no tools, streaming forced and plugins blocked', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(rig.outer).not.toHaveBeenCalled()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(sent().tools).toEqual([])
        expect(sent().forceStreaming).toBe(true)
        expect(sent().blockPlugins).toBe(true)
        expect(sent().usagePurpose).toBe('utility')
        expect(sent().toolLoop?.rounds).toBeGreaterThanOrEqual(sent().toolLoop?.maxRounds ?? 0)
    })

    test('a tool request ends the reply: failed tools requested, no retry', async () => {
        h = await setup()
        rig.request.mockImplementation(async (arg: Sent) => {
            if (arg.toolLoop !== undefined) {
                arg.toolLoop.capped = true
            }
            return { type: 'fail', result: 'x', failByServerError: true }
        })
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'tools requested' })
    })
})

describe('T15: the prompt is the conversation as an attended send builds it', () => {
    test('instructions first, then the earlier turns and the scheduled text, in order', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        const messages = sent().formated ?? []
        expect(messages[0]).toMatchObject({ role: 'system' })
        expect(messages[0].content).toContain('Do it.')
        const rest = messages.slice(1).map((message) => message.content)
        expect(rest).toEqual(['earlier question', 'earlier answer', 'good morning'])
    })
})

describe('T21: the narrow retry', () => {
    const transient = { type: 'fail', result: 'x', failByServerError: true }

    test('a transient failure then success sleeps 20 s once and is done on attempt 2', async () => {
        h = await setup()
        rig.request.mockImplementationOnce(async () => transient).mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.sleeps).toEqual([20_000])
        expect(turns().filter((turn) => turn.role === 'user' && turn.sched !== undefined)).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 2 })
    })

    test('three transient failures stop at three requests with delays 20 s and 60 s', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => transient)
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(3)
        expect(h.sleeps).toEqual([20_000, 60_000])
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error', attempts: 3 })
    })

    test('a failure that is not transient is not retried', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => ({ type: 'fail', result: 'x' }))
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.sleeps).toEqual([])
    })

    test('a stream that breaks before any text is retried; one that breaks after text is not', async () => {
        h = await setup()
        rig.request.mockImplementationOnce(async () => streamOf([], new Error('cut'))).mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(2)
        expect(h.ledger()).toMatchObject({ state: 'done' })
        h.runner.stop()
        rig.request.mockReset()
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['part'], new Error('cut')))
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'request failed' })
    })

    test('a stop during the delay ends the run without another request', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => transient)
        h.seams.sleep = async () => { abortAllUtilityRuns() }
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'failed' })
    })

    test('a newer user turn during the delay ends the run without another request', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => transient)
        h.seams.sleep = async () => { appendUserTurn(CONVERSATION_ID, { id: 'u9', role: 'user', content: 'meanwhile', at: 1 }, null) }
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'failed', attempts: 1 })
    })
})

describe('T24: interceptors', () => {
    test('a Utility run does not suppress plugin interceptors', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(suppressInterceptorsFor).not.toHaveBeenCalled()
    })

    test('a Hybrid run suppresses them for its own signal', async () => {
        h = await setup({ conversationExtra: { mode: 'hybrid' } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(suppressInterceptorsFor).toHaveBeenCalledTimes(1)
    })
})