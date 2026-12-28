// @vitest-environment jsdom

/**
 * When a scheduled run summarizes, what the summary reads and the guarded store of its result. REAL: `runSummary.ts`, the
 * prompt assembly and the conversation writer. MOCKED: the byte store, `DBState`, the save loop. The token count is the length
 * of the messages. Synthetic data only.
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
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { OpenAIChat } from '../../../index.svelte'
import { checklistJson } from '../../conversations/checklist'
import { readCompaction, type Conversation, type Turn } from '../../conversations/conversationModel'
import {
    appendUserTurn, getSavedConversation, settleAssistantTurn, writeRecordField,
} from '../../conversations/conversationStore'
import type { PresetCopy } from '../../utilityConversation.svelte'
import { runPromptMessages } from '../runNotes'
import { planRunSummary, storeRunSummary, summarySourceOf, SUMMARY_MIN_GAIN } from '../runSummary'
import { CONVERSATION_ID, NOW, setup } from './scheduledRunHarness'

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    vi.restoreAllMocks()
})

const WINDOW = 1_000
const lengthOf = async (messages: readonly OpenAIChat[]) => messages.reduce((sum, message) => sum + message.content.length, 0)

const copy = (instructions = ''): PresetCopy => ({
    id: 'p1', name: 'P', instructions, model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {},
})

/** A chat whose turns are alternately the person's and the reply, each `length` characters long. */
function chat(lengths: number[], record: Record<string, unknown> = {}): Conversation {
    const turns: Turn[] = lengths.map((length, index) => ({
        id: `t${index + 1}`, role: index % 2 === 0 ? 'user' : 'assistant', content: 'x'.repeat(length), at: NOW, ...(index % 2 === 0 ? {} : { state: 'done' }),
    }))
    return { id: 'c', record: { mode: 'utility', ...record } as unknown as Conversation['record'], turns }
}

const plan = (conversation: Conversation, instructions = '', window: number | undefined = WINDOW) =>
    planRunSummary(copy(instructions), conversation, 'go', window, lengthOf)

/** The instructions length that brings the whole prompt of `conversation` to `target`. */
async function padded(conversation: Conversation, target: number): Promise<string> {
    const base = await lengthOf(runPromptMessages(copy('i'), conversation, 'go'))
    return 'i'.repeat(target - base + 1)
}

describe('T13 planRunSummary', () => {
    test('the threshold is 80% of the window', async () => {
        const conversation = chat([150, 150])
        expect(await plan(conversation, await padded(conversation, 799))).toBe('send')
        expect(await plan(conversation, await padded(conversation, 800))).toBe('summarize')
    })

    test('an unknown window sends', async () => {
        expect(await planRunSummary(copy(), chat([5_000, 5_000]), 'go', undefined, lengthOf)).toBe('send')
    })

    test('a gain under 20% of the window is not worth a summary', async () => {
        const small = chat([99, 100])
        const enough = chat([100, 100])
        expect(SUMMARY_MIN_GAIN * WINDOW).toBe(200)
        expect(await plan(small, 'i'.repeat(700))).toBe('send')
        expect(await plan(enough, 'i'.repeat(700))).toBe('summarize')
    })

    test('a large summary counts in what stays', async () => {
        const record = { compaction: { summary: 's'.repeat(500), through: 't2', createdAt: 1, modelKey: 'm' } }
        const conversation = chat([10, 10, 75, 75], record)
        const instructions = 'i'.repeat(150)
        expect(await lengthOf(runPromptMessages(copy(instructions), conversation, 'go'))).toBeGreaterThanOrEqual(800)
        expect(await plan(conversation, instructions)).toBe('send')
        expect(await plan(chat([10, 10, 100, 100], record), instructions)).toBe('summarize')
    })

    test('a large checklist sends while it fits and skips at the window', async () => {
        const list = (items: number) => ({ checklist: checklistJson(Array.from({ length: items }, () => ({ text: 'x'.repeat(100), status: 'todo' as const })), {}) })
        expect(await plan(chat([10, 10], list(7)))).toBe('send')
        expect(await plan(chat([10, 10], list(10)))).toBe('too-long')
    })

    test('a summary request over the window is not made', async () => {
        expect(await plan(chat([1_500, 1_500]))).toBe('too-long')
    })

    test('nothing new to cover', async () => {
        const conversation = chat([300, 300], { compaction: { summary: 's', through: 't2', createdAt: 1, modelKey: 'm' } })
        expect(summarySourceOf(conversation)).toBeNull()
        expect(await plan(conversation, 'i'.repeat(900))).toBe('send')
        expect(await plan(conversation, 'i'.repeat(1_100))).toBe('too-long')
    })

    test('the source ends at the last stored turn and labels what it reads', () => {
        const source = summarySourceOf(chat([3, 3]))!
        expect(source.through).toBe('t2')
        expect(source.turns.map((turn) => turn.role)).toEqual(['user', 'assistant'])
    })

    /** `chat` whose last reply failed; with `capped` it offers Continue. */
    const failedLast = (lengths: number[], capped: boolean, state = 'failed'): Conversation => {
        const conversation = chat(lengths)
        Object.assign(conversation.turns[conversation.turns.length - 1], { state, ...(capped ? { capped: 'rounds' } : {}) })
        return conversation
    }

    test('the source ends before a last pair Continue would remove', () => {
        const source = summarySourceOf(failedLast([3, 3, 3, 3], true))!
        expect(source.through).toBe('t2')
        expect(source.turns).toHaveLength(2)
        expect(summarySourceOf(failedLast([3, 3], true))).toBeNull()
    })

    test.each(['failed', 'stopped'])('a %s last reply without Continue is covered', (state) => {
        expect(summarySourceOf(failedLast([3, 3, 3, 3], false, state))!.through).toBe('t4')
    })

    test('a large pair kept for Continue is no gain', async () => {
        const lengths = [50, 50, 150, 150]
        const done = chat(lengths)
        const capped = failedLast(lengths, true)
        const instructions = await padded(done, 850)
        expect(await plan(done, instructions)).toBe('summarize')
        expect(await plan(capped, instructions)).toBe('send')
    })
})

describe('T15 storeRunSummary', () => {
    const PREVIOUS = { summary: 'old', through: 't2', createdAt: 100, modelKey: 'm' }
    const NEW = { summary: 'new', through: 't4', createdAt: 200, modelKey: 'm' }

    async function seeded() {
        await setup()
        appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'three', at: NOW }, null)
        settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'four', at: NOW, state: 'done' }, 100_000)
        expect(writeRecordField(CONVERSATION_ID, { key: 'compaction', value: PREVIOUS }).ok).toBe(true)
        return summarySourceOf(getSavedConversation(CONVERSATION_ID)!)!
    }

    const stored = () => readCompaction(getSavedConversation(CONVERSATION_ID)!)
    const conversation = () => getSavedConversation(CONVERSATION_ID)!

    test('it stores over the summary it read', async () => {
        const source = await seeded()
        expect(storeRunSummary(CONVERSATION_ID, source, NEW)).toBe(true)
        expect(stored()).toEqual(NEW)
        expect(conversation().record.lastPrompt).toBeNull()
    })

    test('turns added after `through` do not matter', async () => {
        const source = await seeded()
        appendUserTurn(CONVERSATION_ID, { id: 't5', role: 'user', content: 'five', at: NOW }, null)
        expect(storeRunSummary(CONVERSATION_ID, source, NEW)).toBe(true)
    })

    test.each([
        ['newer', 500],
        ['older', 1],
    ])('a %s summary stored meanwhile is kept', async (_name, createdAt) => {
        const source = await seeded()
        const other = { summary: 'other', through: 't2', createdAt, modelKey: 'm' }
        writeRecordField(CONVERSATION_ID, { key: 'compaction', value: other })
        expect(storeRunSummary(CONVERSATION_ID, source, NEW)).toBe(false)
        expect(stored()).toEqual(other)
    })

    test('a summary with another text at the same time is kept', async () => {
        const source = await seeded()
        writeRecordField(CONVERSATION_ID, { key: 'compaction', value: { ...PREVIOUS, summary: 'edited' } })
        expect(storeRunSummary(CONVERSATION_ID, source, NEW)).toBe(false)
    })

    test.each([
        ['edited', (turns: Turn[]) => { turns[2].content = 'changed' }],
        ['removed', (turns: Turn[]) => { turns.splice(2, 1) }],
        ['given another state', (turns: Turn[]) => { turns[3].state = 'stopped' }],
    ])('a covered turn %s', async (_name, change) => {
        const source = await seeded()
        change(conversation().turns)
        expect(storeRunSummary(CONVERSATION_ID, source, NEW)).toBe(false)
        expect(stored()).toEqual(PREVIOUS)
    })

    test('a read-only chat and a missing one', async () => {
        const source = await seeded()
        expect(storeRunSummary('gone', source, NEW)).toBe(false)
        ;(conversation().record as Record<string, unknown>).mode = 'newer'
        expect(storeRunSummary(CONVERSATION_ID, source, NEW)).toBe(false)
    })
})
