// @vitest-environment jsdom

/**
 * A run of the Node runner with memory: the request carries the notes, the record says nothing about them, and a waiting reply
 * is part of the earlier messages of the query, never a source for other chats. REAL: the runner, the claim port, the
 * conversation engine, the memory store and the recall. FAKE: the model request, the outbox, the clock. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ window: undefined as number | undefined }))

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
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => hoisted.window,
}))
vi.mock('../../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import * as recall from '../../memory/memoryRecall'
import { writeChecklist } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createScheduledRunner, type NodeRunnerSeams } from '../scheduledRun'
import type { WaitingReply } from '../waitingReplies'
import { ASSISTANT_ID, CONVERSATION_ID, MEMORY_MARK, NOTE_TEXT, NOW, seedMemory, setup, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness

beforeEach(() => {
    hoisted.window = undefined
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const waitingReply: WaitingReply = {
    key: 'waiting-key', slotAt: NOW - 3_600_000, usage: null,
    pair: {
        user: { id: 'waiting-key/u', role: 'user', content: 'morning question still waiting', at: NOW - 3_600_000 },
        assistant: { id: 'waiting-key/a', role: 'assistant', content: 'morning reply still waiting', at: NOW - 3_600_000, state: 'done' },
    },
}

async function nodeRun(memory: boolean, waiting: WaitingReply[] = [], checklist: number = 0): Promise<{ headers: string[], messages: Array<{ content: string }> }> {
    h = await setup({ conversationExtra: { assistantId: ASSISTANT_ID } })
    await seedMemory({ memory })
    if (checklist > 0) {
        expect(writeChecklist(CONVERSATION_ID, Array.from({ length: checklist }, () => ({ text: 'x'.repeat(150), status: 'todo' as const }))).ok).toBe(true)
    }
    if (hoisted.window !== undefined) {
        h.seams.estimate = async (messages) => messages.reduce((sum, message) => sum + message.content.length, 0)
    }
    const headers: string[] = []
    const node: NodeRunnerSeams = {
        append: async (headerLine) => { headers.push(headerLine); return { status: 200, code: null } },
        outboxFull: async () => false,
        restoreGen: async () => 0,
        plugins: async () => 'go',
        baselineStamp: () => ({ known: true, stamp: 'stamp-1' }),
        waitingReplies: async () => waiting,
    }
    rig.request.mockReset()
    rig.request.mockImplementation(async (arg: { previewBody?: boolean }) =>
        arg.previewBody === true ? { type: 'success', result: '{"url":"https://x","headers":{},"body":{}}' } : streamOf(['ok']))
    const runner = createScheduledRunner({ ...h.seams, nodeRunner: node, storeKind: async () => 'node' })
    await runner.trigger()
    runner.stop()
    const last = rig.request.mock.calls.at(-1)![0] as { formated: Array<{ content: string }> }
    return { headers, messages: last.formated }
}

const textOf = (messages: Array<{ content: string }>): string => messages.map((message) => message.content).join('\n')

describe('a run of the Node runner', () => {
    test('the request carries the note and the record has no new member', async () => {
        const withNotes = await nodeRun(true)
        expect(textOf(withNotes.messages)).toContain(NOTE_TEXT)
        const without = await nodeRun(false)
        expect(textOf(without.messages)).not.toContain(MEMORY_MARK)
        const keys = (line: string): string[] => [...Object.keys(JSON.parse(line) as object), ...Object.keys((JSON.parse(line) as { blob: object }).blob)]
        expect(withNotes.headers).toHaveLength(1)
        expect(keys(withNotes.headers[0])).toEqual(keys(without.headers[0]))
        expect(withNotes.headers[0]).not.toContain('usedMemory')
    })

    test('a waiting reply that is sent counts as an earlier message of the query', async () => {
        const spy = vi.spyOn(recall, 'recallMemory')
        const { messages } = await nodeRun(true, [waitingReply])
        expect(textOf(messages)).toContain('morning question still waiting')
        expect(spy.mock.calls.at(-1)![0].query).toEqual({ newest: 'good morning', earlier: ['earlier question', 'morning question still waiting'] })
    })

    test('the checklist counts when choosing the waiting replies, the notes do not', async () => {
        const long: WaitingReply = { ...waitingReply, pair: { ...waitingReply.pair!, user: { ...waitingReply.pair!.user, content: `morning ${'w'.repeat(400)}` } } }
        hoisted.window = 1_000
        const withNotes = await nodeRun(true, [long])
        expect(textOf(withNotes.messages)).toContain('w'.repeat(400))
        expect(textOf(withNotes.messages)).toContain(MEMORY_MARK)
        const listed = await nodeRun(false, [long], 2)
        expect(textOf(listed.messages)).not.toContain('w'.repeat(400))
    })
})
