// @vitest-environment jsdom

/**
 * The digest a summary record carries, the source it resolves to, the plan's `sent` argument and the scope that keeps an
 * unanswered last turn out of a summary. REAL: `summaryRecord.ts`, `runSummary.ts`, the prompt assembly and the conversation
 * writer. MOCKED: the byte store, `DBState`, the save loop. The token count is the length of the messages. Synthetic data only.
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
import type { Conversation, Turn } from '../../conversations/conversationModel'
import {
    appendUserTurn, continueCapped, getSavedConversation, settleAssistantTurn, writeRecordField,
} from '../../conversations/conversationStore'
import type { PresetCopy } from '../../utilityConversation.svelte'
import { runPromptMessages } from '../runNotes'
import { planRunSummary, storeRunSummary, summarySourceOf, summaryStored } from '../runSummary'
import { basisOf, isSummaryItem, readSummaryItem, resolveSource, summaryHeader, type SummaryBlob } from '../summaryRecord'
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

function chat(lengths: number[], record: Record<string, unknown> = {}): Conversation {
    const turns: Turn[] = lengths.map((length, index) => ({
        id: `t${index + 1}`, role: index % 2 === 0 ? 'user' : 'assistant', content: 'x'.repeat(length), at: NOW, ...(index % 2 === 0 ? {} : { state: 'done' }),
    }))
    return { id: 'c', record: { mode: 'utility', ...record } as unknown as Conversation['record'], turns }
}

const EARLIER = { summary: 'earlier', through: 't2', createdAt: 100, modelKey: 'm' }

describe('B1 the digest of what a summary read', () => {
    const conversation = (): Conversation => chat([3, 3, 3, 3], { compaction: EARLIER })

    async function blobOf(saved: Conversation): Promise<SummaryBlob> {
        const source = summarySourceOf(saved)!
        return { conversationId: saved.id, through: source.through, basis: await basisOf(source), createdAt: 200, modelKey: 'm', usage: null }
    }

    test('an unchanged chat resolves to the source, with turns added after `through` too', async () => {
        const saved = conversation()
        const blob = await blobOf(saved)
        expect(blob.basis).toMatch(/^[0-9a-f]{64}$/)
        saved.turns.push({ id: 't5', role: 'user', content: 'later', at: NOW })
        const source = await resolveSource(saved, blob)
        expect(source).toMatchObject({ through: 't4', previous: EARLIER })
        expect(source!.covered.map((turn) => turn.id)).toEqual(['t3', 't4'])
    })

    test.each([
        ['a covered turn id', (saved: Conversation) => { saved.turns[2].id = 'other' }],
        ['a covered role', (saved: Conversation) => { saved.turns[2].role = 'assistant' }],
        ['a covered content', (saved: Conversation) => { saved.turns[2].content = 'changed' }],
        ['a covered state', (saved: Conversation) => { saved.turns[3].state = 'stopped' }],
        ['a covered error', (saved: Conversation) => { saved.turns[3].error = 'boom' }],
        ['the order of covered turns', (saved: Conversation) => { [saved.turns[2], saved.turns[3]] = [saved.turns[3], saved.turns[2]] }],
        ['the earlier through', (saved: Conversation) => { saved.record.compaction = { ...EARLIER, through: 't1' } }],
        ['the earlier time', (saved: Conversation) => { saved.record.compaction = { ...EARLIER, createdAt: 101 } }],
        ['the earlier text', (saved: Conversation) => { saved.record.compaction = { ...EARLIER, summary: 'changed' } }],
        ['the earlier summary being gone', (saved: Conversation) => { delete saved.record.compaction }],
        ['`through` being gone', (saved: Conversation) => { saved.turns.pop() }],
    ])('a change of %s resolves to nothing', async (_name, change) => {
        const saved = conversation()
        const blob = await blobOf(saved)
        change(saved)
        expect(await resolveSource(saved, blob)).toBeNull()
    })

    test('the header line has a fixed order and reads back', async () => {
        const blob: SummaryBlob = { conversationId: 'c1', through: 't4', basis: 'a'.repeat(64), createdAt: 7, modelKey: 'm', usage: null }
        const line = summaryHeader({ key: 'k', restoreGen: 2, at: 9, bodyBytes: 3, blob })
        expect(line).toBe('{"v":1,"kind":"summary","key":"k","restoreGen":2,"at":9,"needs":["summary"],"bodyBytes":3,"blob":{"kind":"sched-summary","v":1,"conversationId":"c1","through":"t4","basis":"'
            + 'a'.repeat(64) + '","createdAt":7,"modelKey":"m","usage":null}}')
        const item = { key: 'k', class: 'deliver', header: JSON.parse(line) as Record<string, unknown> }
        expect(isSummaryItem(item)).toBe(true)
        expect(readSummaryItem(item)).toEqual({ key: 'k', bodyBytes: 3, blob })
        expect(readSummaryItem({ ...item, class: 'dropped' })).toBeNull()
        expect(readSummaryItem({ ...item, header: { ...item.header, needs: ['summary', 'x'] } })).toBeNull()
        expect(readSummaryItem({ ...item, header: { ...item.header, bodyBytes: 0 } })).toBeNull()
        expect(readSummaryItem({ ...item, header: { ...item.header, blob: { ...(item.header.blob as object), usage: { input: 1 } } } })).toBeNull()
        expect(readSummaryItem({ ...item, header: { ...item.header, blob: { ...(item.header.blob as object), usage: undefined } } })).toBeNull()
    })
})

describe('planRunSummary with what is sent', () => {
    /** The instructions length that brings the whole prompt of `conversation` to `target`. */
    async function padded(conversation: Conversation, target: number): Promise<string> {
        const base = await lengthOf(runPromptMessages(copy('i'), conversation, 'go'))
        return 'i'.repeat(target - base + 1)
    }

    test('the 80% test reads what is sent; a summary is judged on the saved chat alone', async () => {
        const saved = chat([150, 150])
        const sent = chat([150, 150, 100, 100])
        const instructions = await padded(saved, 650)
        expect(await planRunSummary(copy(instructions), saved, 'go', WINDOW, lengthOf)).toBe('send')
        expect(await planRunSummary(copy(instructions), saved, 'go', WINDOW, lengthOf, sent)).toBe('summarize')
    })

    test('the summary request is measured over the saved turns, not the sent ones', async () => {
        const saved = chat([3_000, 3_000])
        const sent = chat([3_000, 3_000, 8_000, 8_000])
        expect(await planRunSummary(copy(), saved, 'go', 10_000, lengthOf, sent)).toBe('summarize')
    })

    test('a sent chat over the window with a saved one that fits and has little to gain sends', async () => {
        const saved = chat([10, 10])
        const sent = chat([10, 10, 900, 900])
        expect(await planRunSummary(copy(), saved, 'go', WINDOW, lengthOf, sent)).toBe('send')
    })

    test('a saved chat over the window that a summary cannot help is too long', async () => {
        const saved = chat([1_500, 1_500])
        expect(await planRunSummary(copy(), saved, 'go', WINDOW, lengthOf, saved)).toBe('too-long')
    })
})

describe('R13 an unanswered last turn stays out of a summary where the scope keeps it', () => {
    const unanswered = (): Conversation => chat([300, 300, 300])

    test('without the scope a page covers it, with the scope the summary ends before it', () => {
        expect(summarySourceOf(unanswered())!.through).toBe('t3')
        expect(summarySourceOf(unanswered(), { keepUnanswered: true })!.through).toBe('t2')
        expect(summarySourceOf(chat([3, 3]), { keepUnanswered: true })!.through).toBe('t2')
        expect(summarySourceOf(chat([3]), { keepUnanswered: true })).toBeNull()
    })

    test('the kept turn counts as not gained', async () => {
        const saved = chat([600, 600, 7_000])
        expect(await planRunSummary(copy('i'.repeat(1_500)), saved, 'go', 10_000, lengthOf)).toBe('summarize')
        expect(await planRunSummary(copy('i'.repeat(1_500)), saved, 'go', 10_000, lengthOf, saved, { keepUnanswered: true })).toBe('send')
    })

    test('the summary stays usable after a capped reply is added and continued', async () => {
        await setup()
        appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'three', at: NOW }, null)
        const saved = () => getSavedConversation(CONVERSATION_ID)!
        const source = summarySourceOf(saved(), { keepUnanswered: true })!
        expect(source.through).not.toBe('t3')
        const compaction = { summary: 'new', through: source.through, createdAt: 200, modelKey: 'm' }
        const blob = { ...compaction, conversationId: CONVERSATION_ID, basis: await basisOf(source), usage: null }
        expect(storeRunSummary(CONVERSATION_ID, source, compaction)).toBe(true)
        expect(summaryStored(saved(), compaction)).toBe(true)
        settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'cut', at: NOW, state: 'failed', capped: 'rounds' }, 100_000)
        expect(continueCapped(CONVERSATION_ID, 't3', 't4', { id: 't5', role: 'user', content: 'three', at: NOW }).ok).toBe(true)
        expect(summaryStored(saved(), compaction)).toBe(true)
        expect(writeRecordField(CONVERSATION_ID, { key: 'compaction', value: null }).ok).toBe(true)
        expect(await resolveSource(saved(), blob)).not.toBeNull()
    })
})
