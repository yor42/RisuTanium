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
    return { ...actual, limitInterceptorsFor: vi.fn(actual.limitInterceptorsFor) }
})
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { DBState } from '../../../../stores.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { limitInterceptorsFor } from '../../../request/interceptorSuppression'
import { getSavedConversation, appendUserTurn } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { buildRemindItem, remindSlotKey } from '../remindRule'
import { CONVERSATION_ID, NOW, SLOT_AT, setup, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    vi.mocked(limitInterceptorsFor).mockClear()
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const turns = () => getSavedConversation(CONVERSATION_ID)!.turns
type Sent = { tools?: unknown[], maxTokens?: number, forceStreaming?: boolean, blockPlugins?: boolean, usagePurpose?: string, formated?: Array<{ role: string, content: string }>, toolLoop?: { capped: boolean, rounds: number, maxRounds: number } }
const sent = (call = 0) => rig.request.mock.calls[call][0] as Sent

describe('T9: a scheduled request is tool-free', () => {
    test('S1 asks through the main request only, with no tools, streaming forced and plugin models not blocked', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(rig.outer).not.toHaveBeenCalled()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(sent().tools).toEqual([])
        expect(sent().forceStreaming).toBe(true)
        expect(sent().blockPlugins).toBeUndefined()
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

describe('the reply length a run asks for', () => {
    test.each([[0, undefined], [1000, 1000], [50_000, 50_000]])('a limit of %s with no length in the preset asks for %s', async (cap, expected) => {
        h = await setup({ seed: { caps: { replyTokens: cap } } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(sent().maxTokens).toBe(expected)
    })

    test('with every limit off the run ends done', async () => {
        h = await setup({ seed: { caps: { replyTokens: 0, minutes: 0, runsPerDay: 0, tokensPerDay: 0, maxSchedules: 0, lateMinutes: 15 } } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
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

describe('a bound Hybrid conversation runs as its attended send does', () => {
    const bind = (persona: string): void => {
        const db = DBState.db
        ;(db.taskPresets as unknown[]).push({ id: 'p2', name: 'Bound', instructions: 'Bound instructions.', model: 'gpt4o', persona: 'PRESET-VOICE' })
        ;(db.utilityAssistants as unknown[]).push({ v: 1, id: 'a1', name: 'A', presetId: 'p2', persona })
    }

    test('the bound assistant is the persona and the preset of the request', async () => {
        h = await setup({ conversationExtra: { mode: 'hybrid', assistantId: 'a1' } })
        bind('ASSISTANT-VOICE')
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        const text = (sent().formated ?? []).map((message) => message.content).join('\n')
        expect(text).toContain('Bound instructions.')
        expect(text).toContain('ASSISTANT-VOICE')
        expect(text).not.toContain('PRESET-VOICE')
    })

    test('an assistant without a persona of its own sends the preset persona', async () => {
        h = await setup({ conversationExtra: { mode: 'hybrid', assistantId: 'a1' } })
        bind('')
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        const text = (sent().formated ?? []).map((message) => message.content).join('\n')
        expect(text).toContain('PRESET-VOICE')
    })
})

describe('a bound Utility conversation runs as its attended send does', () => {
    const bindUtility = (): void => {
        ;(DBState.db.taskPresets as unknown[]).push({ id: 'p2', name: 'Bound', instructions: 'Bound instructions.', model: 'gpt4o' })
        ;(DBState.db.utilityAssistants as unknown[]).push({ v: 1, id: 'a1', name: 'A', presetId: 'p2' })
    }

    test('it runs on the assistant\'s preset and limits plugin interceptors', async () => {
        h = await setup({ conversationExtra: { assistantId: 'a1' } })
        bindUtility()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        const text = (sent().formated ?? []).map((message) => message.content).join('\n')
        expect(text).toContain('Bound instructions.')
        expect(text).not.toContain('Do it.')
        expect(limitInterceptorsFor).toHaveBeenCalledTimes(1)
    })

    test('a gone assistant sends nothing', async () => {
        h = await setup({ conversationExtra: { assistantId: 'gone' } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(limitInterceptorsFor).not.toHaveBeenCalled()
    })
})

describe('a reminder entry in the same state file stays opaque to a run', () => {
    test('a due run settles done and leaves the reminder item, its ledger entry and its unknown members as they were', async () => {
        h = await setup()
        const remind = buildRemindItem({ id: 'rem1', conversationId: CONVERSATION_ID, date: '2026-12-19', h: 11, m: 55, zone: 'UTC', text: 'Call', now: NOW - 86_400_000 })
        ;(DBState.db.utilitySchedules as unknown[]).push(remind)
        const ledgerEntry = { slot: remindSlotKey('2026-12-19', 11, 55), slotAt: SLOT_AT, state: 'notified', at: NOW - 60_000, rev: remind.updatedAt }
        const file = h.file()
        h.put({ ...file, ledger: { rem1: ledgerEntry }, remind: { notify: false, extra: 1 } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(h.file().ledger).toMatchObject({ rem1: ledgerEntry })
        expect(h.file().remind).toEqual({ notify: false, extra: 1 })
        expect((DBState.db.utilitySchedules as Array<{ id: string }>).find((item) => item.id === 'rem1')).toEqual(remind)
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
    test('a Utility run does not limit plugin interceptors', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(limitInterceptorsFor).not.toHaveBeenCalled()
    })

    test('a Hybrid run limits them for its own signal', async () => {
        h = await setup({ conversationExtra: { mode: 'hybrid' } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(limitInterceptorsFor).toHaveBeenCalledTimes(1)
    })
})