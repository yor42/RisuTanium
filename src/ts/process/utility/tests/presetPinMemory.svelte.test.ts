// @vitest-environment jsdom

/**
 * Every token count of a pinned Hybrid send is local (#2288 N1, MGR-R8, A25): the prompt estimates, the settle estimate and
 * the memory recall's count never reach the global tokenizer, which can post text to the global Google account. RR = regression
 * reproducer (the recall counts globally without the local flag), CG = compatibility guard. REAL: the conversation engine,
 * the assistant store, the memory reader and the recall with its ranker. MOCKED: the model request, the context window, the
 * tokenizer (two spies, one per path), `DBState` and the save request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    global: vi.fn(),
    local: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({
    tokenizeNum: async (text: string) => {
        h.global(text)
        return new Array<number>(text.length).fill(0)
    },
    encodeWithTokenizer: async (text: string, type: string) => {
        h.local(text, type)
        return new Array<number>(text.length).fill(0)
    },
}))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { createAssistant, setAssistantMemory } from '../assistants/assistantStore'
import {
    appendUserTurn, createConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn,
} from '../conversations/conversationStore'
import type { Turn } from '../conversations/conversationModel'
import { newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, utilityConversation, utilitySelection } from '../utilityConversation.svelte'

type Db = Record<string, unknown> & { connections: Array<Record<string, unknown>>, taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const FACT = 'zebra marmalade'
const SOURCE_USER = `Remember that I always want ${FACT} facts told in pirate speech.`
const QUERY = `tell me something about ${FACT}`
const BLOCK_MARK = '<assistant_memory>'
const conn1 = { id: 'conn-1', name: 'One', provider: 'reverse_proxy', key: 'sk-T-ONE', url: 'https://one.invalid/v1/chat/completions' }
const conn2 = { id: 'conn-2', name: 'Two', provider: 'reverse_proxy', key: 'sk-T-TWO', url: 'https://two.invalid/v1/chat/completions' }

function seedDb(preset: Record<string, unknown>): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        customProxyRequestModel: 'global-model',
        useInstructPrompt: false,
        maxContext: 200_000,
        connections: [conn1, conn2],
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'reverse_proxy', ...preset }],
        utilityWorkspaces: [],
        characters: [],
        utilityMemory: { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } },
    }
}

const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }

function seedChat(assistantId: string): void {
    const id = 'src-1'
    const base = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: SOURCE_USER, at: 1 })
    expect(createConversation({ id, record: { ...base, assistantId }, turns: [] }).ok).toBe(true)
    const user: Turn = { id: `${id}-u`, role: 'user', content: SOURCE_USER, at: 10 }
    expect(appendUserTurn(id, user, null).ok).toBe(true)
    const reply: Turn = { id: `${id}-a`, role: 'assistant', content: 'Understood, arr.', at: 11, state: 'done' }
    expect(settleAssistantTurn(id, reply, 1_000_000).ok).toBe(true)
}

function boundAssistant(): string {
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    expect(setAssistantMemory(id, true).ok).toBe(true)
    return id
}

async function bind(id: string): Promise<void> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'hybrid'
    expect(setUtilityAssistant(id)).toBe(true)
}

type Chat = { role: string, content: string }
const mainRequests = () => h.request.mock.calls.filter((call) => (call[0] as { formated: Chat[] }).formated[0]?.content.startsWith('Summarize the conversation') !== true)
const blockSent = () => mainRequests().some((call) => (call[0] as { formated: Chat[] }).formated.some((chat) => chat.content.includes(BLOCK_MARK)))

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.global.mockReset()
    h.local.mockReset()
    saveNow.mockReset()
    resetServerChatGrantsForTests()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

describe('T2.20c: the memory recall of a bound Hybrid send counts locally under a pin', () => {
    test('(CG) control: unpinned, the recall counts through the global tokenizer and carries the block', async () => {
        seedDb({})
        const id = boundAssistant()
        seedChat(id)
        await bind(id)

        expect((await sendUtility('p1', QUERY)).status).toBe('sent')

        expect(blockSent()).toBe(true)
        expect(h.global.mock.calls.length).toBeGreaterThanOrEqual(1)
        expect(h.local).not.toHaveBeenCalled()
    })

    test('(RR) pinned to conn-2: the block still reaches the request, with no global count and only tik counts', async () => {
        seedDb({ connectionId: 'conn-2', connectionLabel: 'Two' })
        const id = boundAssistant()
        seedChat(id)
        await bind(id)

        expect((await sendUtility('p1', QUERY)).status).toBe('sent')

        expect(blockSent()).toBe(true)
        expect(h.global).not.toHaveBeenCalled()
        expect(h.local.mock.calls.length).toBeGreaterThanOrEqual(1)
        expect(h.local.mock.calls.every((call) => call[1] === 'tik')).toBe(true)
    })

    test('(RR) the recall unit itself is counted by tik: some local count saw the recalled block text', async () => {
        seedDb({ connectionId: 'conn-2', connectionLabel: 'Two' })
        const id = boundAssistant()
        seedChat(id)
        await bind(id)

        await sendUtility('p1', QUERY)

        expect(h.local.mock.calls.some((call) => (call[0] as string).includes(BLOCK_MARK))).toBe(true)
    })
})

describe('T2.20c-i: the local flag belongs to the send, not to the live preset', () => {
    test('(RR) deleting the pinned connection while the automatic summary runs leaves every later count local', async () => {
        seedDb({ connectionId: 'conn-2', connectionLabel: 'Two' })
        const id = boundAssistant()
        seedChat(id)
        await bind(id)
        for (const text of [`one ${'x'.repeat(197)}`, `two ${'y'.repeat(197)}`]) {
            expect((await sendUtility('p1', text)).status).toBe('sent')
        }
        h.request.mockClear()
        h.global.mockClear()
        h.local.mockClear()
        h.limit.mockReturnValue(350)
        h.request.mockImplementation(async (arg: { formated: Chat[] }) => {
            if (arg.formated[0]?.content.startsWith('Summarize the conversation') === true) {
                // The live preset is blanked and the connection removed while the send is in flight, as the editor's delete does.
                db().connections = db().connections.filter((entry) => entry.id !== 'conn-2')
                db().taskPresets[0].connectionId = ''
                return { type: 'success', result: 'SUMMARY' }
            }
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', QUERY)

        expect(h.request.mock.calls.some((call) => (call[0] as { formated: Chat[] }).formated[0]?.content.startsWith('Summarize the conversation') === true)).toBe(true)
        expect(h.global).not.toHaveBeenCalled()
        expect(h.local.mock.calls.length).toBeGreaterThanOrEqual(1)
    })
})

describe('the unpinned send keeps the global tokenizer', () => {
    test('(CG) with no pin, no tik count is made at all', async () => {
        seedDb({})
        const id = boundAssistant()
        seedChat(id)
        await bind(id)

        await sendUtility('p1', QUERY)

        expect(h.local).not.toHaveBeenCalled()
        expect(h.global.mock.calls.length).toBeGreaterThanOrEqual(1)
    })
})
