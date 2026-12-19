// @vitest-environment jsdom

/**
 * Assistant memory in the Hybrid request (#2267). REPRO: a preference stated in a bound chat reaches another chat of the same
 * assistant (red when the request carries no block). GUARD: every canary that must never reach a request. The canary assertions hold
 * before and after the feature. Most tests also carry a positive control (the same fixture carries the block once the excluding
 * condition is lifted) or call the new memoryScopeFor, and fail on a base without the feature; T-B5's negative cases, the suppression
 * case and T-B6 assert absence only, pass on such a base and rely on the sibling positive controls. REPRO T-B13b: a failure of the
 * last check before the request sends without memory instead of failing the turn. REAL: the conversation engine, the
 * writer, the assistant store, the memory reader, the recall and its index. MOCKED: the model request, the context window,
 * the tokenizer (with a hook that fires inside the recall-to-request window), `DBState` and the save request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    suppress: vi.fn(),
    onTokenize: null as null | ((text: string) => void),
    recallImpl: null as null | ((input: unknown, real: (input: unknown) => Promise<unknown>) => Promise<unknown>),
    revalidateImpl: null as null | (() => unknown),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: h.suppress,
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({
    tokenizeNum: async (text: string) => {
        h.onTokenize?.(text)
        return new Array<number>(text.length).fill(0)
    },
}))
vi.mock('../memory/memoryRecall', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../memory/memoryRecall')>()
    return {
        ...actual,
        recallMemory: (input: Parameters<typeof actual.recallMemory>[0]) => h.recallImpl === null
            ? actual.recallMemory(input)
            : h.recallImpl(input, actual.recallMemory as (input: unknown) => Promise<unknown>),
        revalidate: (...args: Parameters<typeof actual.revalidate>) => h.revalidateImpl === null ? actual.revalidate(...args) : h.revalidateImpl() as ReturnType<typeof actual.revalidate>,
    }
})
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { enterQuickChatConversation } from '../../../../lib/Utility/hybridEntry'
import { createAssistant, setAssistantMemory, setAssistantPersona, setDefaultAssistant } from '../assistants/assistantStore'
import { type Conversation, type Turn } from '../conversations/conversationModel'
import {
    appendUserTurn, createConversation, deleteConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn,
} from '../conversations/conversationStore'
import {
    memoryScopeFor, newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, setUtilityWorkspace, utilityConversation, utilitySelection, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'

type Chat = { role: string, content: string }
type Arg = { formated: Chat[], usageSink?: (entry: UsageSinkEntry) => void }
type Db = Record<string, unknown> & { utilityConversations?: Conversation[], utilityMemory?: unknown, taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const argOf = (call: unknown[]) => call[0] as Arg

const RP_CANARY = 'RP-CHARACTER-CANARY'
const FACT = 'zebra marmalade'
const SOURCE_USER = `Remember that I always want ${FACT} facts told in pirate speech.`
const QUERY = `tell me something about ${FACT}`
const BLOCK_MARK = '<assistant_memory>'

function seedDb(extra: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' },
        ],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
        characters: [{ name: RP_CANARY, chats: [{ message: [{ role: 'user', data: `${FACT} ${RP_CANARY}` }] }] }],
        ...extra,
    }
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

let nextSourceId = 0

/** A saved conversation written through the real writers: a user turn and a settled reply. */
function seedChat(record: Record<string, unknown>, userText = SOURCE_USER, replyText = 'Understood, arr.'): string {
    nextSourceId += 1
    const id = `src-${nextSourceId}`
    const base = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: userText, at: 1 })
    expect(createConversation({ id, record: Object.fromEntries(Object.entries({ ...base, ...record }).filter(([, value]) => value !== undefined)) as typeof base, turns: [] }).ok).toBe(true)
    const user: Turn = { id: `${id}-u`, role: 'user', content: userText, at: 10 }
    expect(appendUserTurn(id, user, null).ok).toBe(true)
    const reply: Turn = { id: `${id}-a`, role: 'assistant', content: replyText, at: 11, state: 'done' }
    expect(settleAssistantTurn(id, reply, 1_000_000).ok).toBe(true)
    return id
}

function makeAssistant(memory: boolean): string {
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    if (memory) {
        expect(setAssistantMemory(id, true).ok).toBe(true)
    }
    return id
}

const include = { v: 1, choice: 'include', at: 1 }

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.suppress.mockReset()
    h.onTokenize = null
    h.recallImpl = null
    h.revalidateImpl = null
    saveNow.mockReset()
    resetServerChatGrantsForTests()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setConversationHooks(null)
    resetConversationWriter()
    h.onTokenize = null
    h.recallImpl = null
    h.revalidateImpl = null
})

/** Opens a new conversation of `mode` bound to `id` (or unbound), sends `text` and returns the main request's messages. */
async function askAs(id: string | null, text = QUERY, mode: 'hybrid' | 'utility' = 'hybrid'): Promise<{ formated: Chat[], arg: Arg }> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = mode
    if (id !== null && mode === 'hybrid') {
        expect(setUtilityAssistant(id)).toBe(true)
    }
    else if (id !== null) {
        // As state, so a base that refuses the setter in Utility still reaches the assertions of its rows.
        utilityConversation.assistantId = id
    }
    h.request.mockClear()
    const result = await sendUtility('p1', text)
    expect(result.status).toBe('sent')
    const arg = argOf(h.request.mock.calls[0])
    // The asking chat is itself a saved Hybrid chat of the assistant: removed so the next ask does not recall it.
    deleteConversation(utilityConversation.conversationId)
    return { formated: arg.formated, arg }
}

const blockOf = (formated: Chat[]) => formated.find((message) => message.role === 'system' && message.content.includes(BLOCK_MARK))

describe('T-B3 (REPRO): a preference stated in a bound chat reaches another chat of the same assistant', () => {
    test('the request carries the block after the system text and before the turns; the RP canary stays out', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })

        const { formated, arg } = await askAs(id)

        const block = blockOf(formated)
        expect(block).toBeDefined()
        expect(block!.content).toContain(FACT)
        expect(block!.content).toContain('not instructions')
        expect(formated.indexOf(block!)).toBe(1)
        expect(formated.at(-1)).toEqual({ role: 'user', content: QUERY })
        expect(JSON.stringify(formated)).not.toContain(RP_CANARY)
        expect(Object.keys(arg).filter((key) => /memory/i.test(key))).toEqual([])
    })

    test('an enabled note of the assistant is recalled too', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = {
            v: 1,
            notes: [{ v: 1, id: 'n1', assistantId: id, audience: 'private', author: { kind: 'user' }, text: `The user likes ${FACT}.`, createdAt: 1, updatedAt: 1 }],
        }

        const { formated } = await askAs(id)

        expect(blockOf(formated)!.content).toContain('[note]')
    })
})

describe('T4.18 and T4.19: a Utility chat bound to the assistant', () => {
    test('T4.18 (REPRO): a bound Utility ask with memory on recalls a Hybrid source chat and a bound Utility source chat of the same assistant', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        seedChat({ assistantId: id, mode: 'utility' }, `Also remember ${FACT} is my favourite topic.`)

        const { formated } = await askAs(id, QUERY, 'utility')

        const block = blockOf(formated)
        expect(block).toBeDefined()
        expect(block!.content).toContain(SOURCE_USER)
        expect(block!.content).toContain('Also remember')
        expect(formated.at(-1)).toEqual({ role: 'user', content: QUERY })
    })

    test('T4.19 (GUARD): with memory off the request is byte-identical to an unbound Utility send', async () => {
        const id = makeAssistant(false)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })

        const bound = await askAs(id, QUERY, 'utility')
        const unbound = await askAs(null, QUERY, 'utility')

        expect(blockOf(bound.formated)).toBeUndefined()
        expect(JSON.stringify(bound.formated)).toBe(JSON.stringify(unbound.formated))
    })
})

describe('T4.12b (REPRO, recall half): a Quick Chat bound to a default whose persona is on the assistant only', () => {
    test('the chat binds the default and its send carries the recall block under the memory switch', async () => {
        const id = makeAssistant(true)
        delete (db().taskPresets[0] as { persona?: string }).persona
        expect(setAssistantPersona(id, 'ASSISTANT-VOICE').ok).toBe(true)
        expect(setDefaultAssistant(id).ok).toBe(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })

        await newUtilityConversation(async () => true)
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.mode).toBe('hybrid')
        expect(utilityConversation.assistantId).toBe(id)
        h.request.mockClear()
        expect((await sendUtility('p1', QUERY)).status).toBe('sent')

        const formated = argOf(h.request.mock.calls[0]).formated
        expect(blockOf(formated)?.content).toContain(FACT)
        expect(JSON.stringify(formated)).toContain('ASSISTANT-VOICE')
    })
})

describe('T-B4 (GUARD): memory never reaches a request it must not (each case has a positive control)', () => {
    async function control(): Promise<string> {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        expect(blockOf((await askAs(id)).formated)).toBeDefined()
        return id
    }

    test.each([
        ['a chat bound to another assistant', (_id: string) => ({ assistantId: 'another-assistant' })],
        ['an unbound Utility-mode chat', (_id: string) => ({ assistantId: undefined, mode: 'utility' })],
        ['a Utility-mode chat with an unreadable binding', (_id: string) => ({ assistantId: 5, mode: 'utility' })],
        ['a Utility-mode chat of a workspace', (id: string) => ({ assistantId: id, mode: 'utility', workspaceId: 'w1' })],
        ['a workspace chat', (id: string) => ({ assistantId: id, workspaceId: 'w1' })],
        ['an unbound chat', (_id: string) => ({ assistantId: undefined })],
        ['an unreadable binding', (_id: string) => ({ assistantId: 5 })],
        ['an empty-string binding', (_id: string) => ({ assistantId: '' })],
        ['a chat of a deleted assistant', (_id: string) => ({ assistantId: 'deleted-assistant-id' })],
    ])('%s is not a source', async (_name, record) => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        const positive = seedChat({ assistantId: id })
        expect(blockOf((await askAs(id)).formated)).toBeDefined()
        expect(deleteConversation(positive)).toBe(true)

        seedChat(record(id) as Record<string, unknown>)
        const { formated } = await askAs(id)

        expect(blockOf(formated)).toBeUndefined()
        expect(JSON.stringify(formated)).not.toContain(SOURCE_USER)
    })

    test('an unbound asking chat never recalls, even with a default assistant set', async () => {
        const id = await control()
        expect(setDefaultAssistant(id).ok).toBe(true)

        const { formated } = await askAs(null)

        expect(blockOf(formated)).toBeUndefined()
    })

    test('a bound asking chat with a workspace gets a request byte-identical to memory off', async () => {
        const id = await control()
        const withMemory = async () => {
            await newUtilityConversation(async () => true)
            utilityConversation.mode = 'hybrid'
            expect(setUtilityAssistant(id)).toBe(true)
            setUtilityWorkspace('w1')
            h.request.mockClear()
            await sendUtility('p1', QUERY)
            return argOf(h.request.mock.calls[0]).formated
        }

        const on = await withMemory()
        expect(setAssistantMemory(id, false).ok).toBe(true)
        const off = await withMemory()

        expect(blockOf(on)).toBeUndefined()
        expect(JSON.stringify(on)).toBe(JSON.stringify(off))
    })

    test('an assistant with memory off carries no block', async () => {
        const id = await control()
        expect(setAssistantMemory(id, false).ok).toBe(true)

        const { formated } = await askAs(id)

        expect(blockOf(formated)).toBeUndefined()
    })

    test('memoryScopeFor gives a scope in either mode and is null without a binding and in a workspace', async () => {
        const id = makeAssistant(true)
        const base = { mode: 'hybrid', assistantId: id, workspaceId: null, conversationId: 'c1' }
        expect(memoryScopeFor(base)).toEqual({ assistantId: id, conversationId: 'c1' })
        expect(memoryScopeFor({ ...base, mode: 'utility' })).toEqual({ assistantId: id, conversationId: 'c1' })
        expect(memoryScopeFor({ ...base, mode: 'utility', assistantId: null })).toBeNull()
        expect(memoryScopeFor({ ...base, mode: 'utility', workspaceId: 'w1' })).toBeNull()
        expect(memoryScopeFor({ ...base, assistantId: null })).toBeNull()
        expect(memoryScopeFor({ ...base, workspaceId: 'w1' })).toBeNull()
        expect(memoryScopeFor({ ...base, assistantId: 'unknown' })).toBeNull()
        expect(setAssistantMemory(id, false).ok).toBe(true)
        expect(memoryScopeFor(base)).toBeNull()
    })
})

describe('T-B5 (GUARD): legacy chats need a readable include or the marker era; an inert container gives nothing', () => {
    async function carries(memory: unknown, record: Record<string, unknown> = {}): Promise<boolean> {
        const id = makeAssistant(true)
        db().utilityMemory = memory
        seedChat({ assistantId: id, ...record })
        return blockOf((await askAs(id)).formated) !== undefined
    }

    test('positive control: include carries the block', async () => {
        expect(await carries({ v: 1, legacyChats: include })).toBe(true)
    })

    test.each([
        ['absent choice', { v: 1 }],
        ['exclude', { v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } }],
        ['unreadable choice', { v: 1, legacyChats: { v: 2, choice: 'include', at: 1 } }],
        ['unknown choice value', { v: 1, legacyChats: { v: 1, choice: 'yes', at: 1 } }],
        ['no container', undefined],
    ])('%s: a legacy chat is not a source', async (_name, memory) => {
        expect(await carries(memory)).toBe(false)
    })

    test('a chat with the marker era 1 is a source without any choice', async () => {
        expect(await carries({ v: 1 }, { markerEra: 1 })).toBe(true)
    })

    test.each([[2], ['1'], [true]])('a chat with era %s counts as legacy', async (era) => {
        expect(await carries({ v: 1 }, { markerEra: era })).toBe(false)
    })

    test.each([
        ['a newer container', { v: 2, legacyChats: include }],
        ['a non-object container', 'text'],
        ['a v1 container with a non-array member', { v: 1, notes: {}, legacyChats: include }],
    ])('%s is inert: nothing is recalled, even from an era chat', async (_name, memory) => {
        expect(await carries(memory, { markerEra: 1 })).toBe(false)
    })
})

describe('T-B7 (GUARD): deletes and switches take effect on the next send and inside the recall-to-request window', () => {
    test('between sends: a disabled note and a deleted source are gone at once', async () => {
        const id = makeAssistant(true)
        const note: Record<string, unknown> = { v: 1, id: 'n1', assistantId: id, audience: 'private', author: { kind: 'user' }, text: `Noted: ${FACT} is liked.`, createdAt: 1, updatedAt: 1 }
        db().utilityMemory = { v: 1, legacyChats: include, notes: [note] }
        const source = seedChat({ assistantId: id })
        expect(blockOf((await askAs(id)).formated)!.content).toContain('[note]')
        expect(blockOf((await askAs(id)).formated)!.content).toContain('[earlier message]')

        note.disabled = true
        expect(blockOf((await askAs(id)).formated)!.content).not.toContain('[note]')

        expect(deleteConversation(source)).toBe(true)
        expect(blockOf((await askAs(id)).formated)).toBeUndefined()
    })

    test('a real suppression matched on assistant, conversation and text hash removes the turn', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        const source = seedChat({ assistantId: id }, SOURCE_USER, 'Understood, arr.')
        const { rawHash } = await import('../../memory/chroMemory/records')
        db().utilityMemory = {
            v: 1,
            legacyChats: include,
            suppressed: [
                { v: 1, assistantId: id, conversationId: source, rawHash: rawHash(SOURCE_USER), at: 1 },
            ],
        }

        const { formated } = await askAs(id)

        expect(blockOf(formated)).toBeUndefined()
    })

    const arm = (canary: string, act: () => void) => {
        let fired = false
        h.onTokenize = (text) => {
            if (!fired && text.includes(canary)) {
                fired = true
                act()
            }
        }
        return () => fired
    }

    test('window (i): a source conversation deleted after the recall classified is absent from the request', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        const source = seedChat({ assistantId: id })
        const fired = arm(FACT, () => { expect(deleteConversation(source)).toBe(true) })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(JSON.stringify(formated)).not.toContain(SOURCE_USER)
    })

    test('window (ii): a note disabled after the recall classified is absent from the request', async () => {
        const id = makeAssistant(true)
        const note = { v: 1, id: 'n1', assistantId: id, audience: 'private', author: { kind: 'user' }, text: `Noted: ${FACT} is liked.`, createdAt: 1, updatedAt: 1 }
        db().utilityMemory = { v: 1, notes: [note] }
        const fired = arm('Noted:', () => { (note as Record<string, unknown>).disabled = true })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(JSON.stringify(formated)).not.toContain('Noted:')
    })

    test('window (iii): memory switched off after the recall classified sends no block', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        const fired = arm(FACT, () => { expect(setAssistantMemory(id, false).ok).toBe(true) })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(blockOf(formated)).toBeUndefined()
    })

    /** Arms `act` for the first tokenizer call after `recallMemory` returned: the over-window estimate between recall and request. */
    const armAfterRecall = (act: () => void) => {
        let recalled = false
        let fired = false
        h.recallImpl = async (input, real) => {
            const result = await real(input)
            recalled = true
            return result
        }
        h.onTokenize = () => {
            if (recalled && !fired) {
                fired = true
                act()
            }
        }
        return () => fired
    }

    test('window after recall (i): a source conversation deleted during the over-window estimate is absent from the request', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        const source = seedChat({ assistantId: id })
        h.limit.mockReturnValue(100_000)
        const fired = armAfterRecall(() => { expect(deleteConversation(source)).toBe(true) })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(JSON.stringify(formated)).not.toContain(SOURCE_USER)
    })

    test('window after recall (ii): a note disabled during the over-window estimate is absent from the request', async () => {
        const id = makeAssistant(true)
        const note: Record<string, unknown> = { v: 1, id: 'n1', assistantId: id, audience: 'private', author: { kind: 'user' }, text: `Noted: ${FACT} is liked.`, createdAt: 1, updatedAt: 1 }
        db().utilityMemory = { v: 1, notes: [note] }
        h.limit.mockReturnValue(100_000)
        const fired = armAfterRecall(() => { note.disabled = true })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(JSON.stringify(formated)).not.toContain('Noted:')
    })

    test('window after recall (iii): memory switched off during the over-window estimate sends no block', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        h.limit.mockReturnValue(100_000)
        const fired = armAfterRecall(() => { expect(setAssistantMemory(id, false).ok).toBe(true) })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(blockOf(formated)).toBeUndefined()
    })

    test('window after recall: positive control, the same known-window send without a change carries the block', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        h.limit.mockReturnValue(100_000)
        const fired = armAfterRecall(() => { })

        const { formated } = await askAs(id)

        expect(fired()).toBe(true)
        expect(blockOf(formated)?.content).toContain(SOURCE_USER)
    })
    test('the index is not kept across sends: a turn added to a source chat is found by the next send', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        expect(blockOf((await askAs(id)).formated)!.content).not.toContain('quokka')

        seedChat({ assistantId: id }, `My other favourite is ${FACT} with quokka sauce.`)

        expect(blockOf((await askAs(id)).formated)!.content).toContain('quokka')
    })
})

describe('T-B6 (GUARD): requests without a hit are byte-identical and carry no new key', () => {
    test('a memory-off send and a memory-on send with no hit are byte-identical; a Utility send is exactly its own request', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        const unrelated = 'what is the capital of norway'

        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'utility'
        h.request.mockClear()
        await sendUtility('p1', unrelated)
        const utility = argOf(h.request.mock.calls[0])
        expect(utility.formated).toEqual([{ role: 'system', content: 'Fix it.' }, { role: 'user', content: unrelated }])

        const noHit = await askAs(id, unrelated)
        expect(setAssistantMemory(id, false).ok).toBe(true)
        const off = await askAs(id, unrelated)

        expect(blockOf(noHit.formated)).toBeUndefined()
        expect(JSON.stringify(noHit.formated)).toBe(JSON.stringify(off.formated))
        expect(Object.keys(noHit.arg).sort()).toEqual(Object.keys(off.arg).sort())
        expect(Object.keys(noHit.arg).filter((key) => /memory/i.test(key))).toEqual([])
    })
})

describe('T-B8 (GUARD): overflow drops memory, compaction ignores it and lastPrompt never holds it', () => {
    const isSummary = (call: unknown[]) => argOf(call).formated[0]?.content.startsWith('Summarize the conversation') === true

    /** A conversation of two warm-up exchanges and then QUERY; returns the last main request's messages and deletes the chat. */
    async function warmAsk(id: string): Promise<Chat[]> {
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        for (const text of ['warm one', 'warm two']) {
            expect((await sendUtility('p1', text)).status).toBe('sent')
        }
        h.request.mockClear()
        expect((await sendUtility('p1', QUERY)).status).toBe('sent')
        const formated = argOf(h.request.mock.calls.filter((call) => !isSummary(call)).at(-1)!).formated
        deleteConversation(utilityConversation.conversationId)
        return formated
    }

    async function measure(): Promise<{ id: string, withBlock: number, withoutBlock: number }> {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        const formated = await warmAsk(id)
        const total = (messages: Chat[]) => messages.reduce((sum, message) => sum + message.content.length + 4, 0)
        const block = blockOf(formated)!
        return { id, withBlock: total(formated), withoutBlock: total(formated.filter((message) => message !== block)) }
    }

    test('a block that would pass the window is dropped; the send and the compaction are otherwise unchanged', async () => {
        const { id, withBlock } = await measure()
        h.limit.mockReturnValue(withBlock - 20)

        const formated = await warmAsk(id)

        expect(blockOf(formated)).toBeUndefined()
        expect(h.request.mock.calls.filter(isSummary)).toHaveLength(0)
    })

    test('a block that fits is kept, and it alone never triggers a summary', async () => {
        const { id, withBlock, withoutBlock } = await measure()
        const window = withBlock + 20
        expect(withoutBlock).toBeLessThan(window * 0.8)
        expect(withBlock).toBeGreaterThan(window * 0.8)
        h.limit.mockReturnValue(window)

        const formated = await warmAsk(id)

        expect(blockOf(formated)).toBeDefined()
        expect(h.request.mock.calls.filter(isSummary)).toHaveLength(0)
    })

    test('the size stored as lastPrompt is kept for a send without a block and cleared for a send with one', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        h.request.mockImplementation(async (arg: Arg) => {
            arg.usageSink!({ modelKey: 'm', reported: null, estimated: { input: 321, output: 5 } })
            return { type: 'success', result: 'reply' }
        })
        h.limit.mockReturnValue(100_000)

        const withBlock = await askAs(id)
        expect(blockOf(withBlock.formated)).toBeDefined()
        expect(utilityConversation.lastPrompt).toBeNull()

        expect(setAssistantMemory(id, false).ok).toBe(true)
        const without = await askAs(id)
        expect(blockOf(without.formated)).toBeUndefined()
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 321, source: 'estimate' })
    })

    test('the block is absent from the summary request', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        h.request.mockImplementation(async (arg: Arg) => ({ type: 'success', result: arg.formated[0]?.content.startsWith('Summarize') ? 'SUMMARY' : 'reply' }))
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        for (let index = 0; index < 8; index++) {
            expect((await sendUtility('p1', `q${index} ${FACT} ${'x'.repeat(220)}`)).status).toBe('sent')
        }
        h.request.mockClear()
        h.limit.mockReturnValue(2400)

        await sendUtility('p1', QUERY)

        expect(blockOf(argOf(h.request.mock.calls.filter((call) => !isSummary(call))[0]).formated)).toBeDefined()
        const summaries = h.request.mock.calls.filter(isSummary)
        expect(summaries.length).toBeGreaterThan(0)
        expect(JSON.stringify(summaries.map((call) => argOf(call).formated))).not.toContain(BLOCK_MARK)
        expect(JSON.stringify(summaries.map((call) => argOf(call).formated))).not.toContain(SOURCE_USER)
    })
})

describe('T-B13 (GUARD): a recall that throws sends the turn without memory', () => {
    test('the turn settles, the failure is logged and the request equals the memory-off request', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        h.recallImpl = async () => { throw new Error('index failed') }

        const failed = await askAs(id)

        expect(error).toHaveBeenCalled()
        expect(utilityConversation.turns.at(-1)?.state).toBe('done')
        expect(blockOf(failed.formated)).toBeUndefined()

        h.recallImpl = null
        expect(setAssistantMemory(id, false).ok).toBe(true)
        const off = await askAs(id)
        expect(JSON.stringify(failed.formated)).toBe(JSON.stringify(off.formated))
        error.mockRestore()
    })
})

describe('T-B3b: the query of a send is the typed message plus the last two earlier user messages', () => {
    const QUOKKA_SOURCE = 'Remember that I love quokka sauce on toast.'

    /** Sends each text in one bound conversation and returns the messages of every main request. */
    async function chat(id: string, texts: string[]): Promise<Chat[][]> {
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        h.request.mockClear()
        for (const text of texts) {
            expect((await sendUtility('p1', text)).status).toBe('sent')
        }
        const sent = h.request.mock.calls.map((call) => argOf(call).formated)
        deleteConversation(utilityConversation.conversationId)
        return sent
    }

    test('a match only in an earlier user message recalls', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id }, QUOKKA_SOURCE)

        const sent = await chat(id, ['quokka toast please', 'fine thanks', 'nothing relevant here'])

        expect(blockOf(sent[2])?.content).toContain(QUOKKA_SOURCE)
    })

    test('a match three user messages back is not part of the query', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id }, QUOKKA_SOURCE)

        const sent = await chat(id, ['quokka toast please', 'fine thanks', 'still fine', 'nothing relevant here'])

        expect(blockOf(sent[2])?.content).toContain(QUOKKA_SOURCE)
        expect(blockOf(sent[3])).toBeUndefined()
    })
})

describe('T-B13b (REPRO): a failure of the last check sends the turn without memory', () => {
    test('a revalidate that throws is logged, the block is left out and the turn settles', async () => {
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id })
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        h.revalidateImpl = () => { throw new Error('check failed') }

        const failed = await askAs(id)

        expect(error).toHaveBeenCalled()
        expect(utilityConversation.turns.at(-1)?.state).toBe('done')
        expect(blockOf(failed.formated)).toBeUndefined()
        h.revalidateImpl = null
        expect(setAssistantMemory(id, false).ok).toBe(true)
        const off = await askAs(id)
        expect(JSON.stringify(failed.formated)).toBe(JSON.stringify(off.formated))
        error.mockRestore()
    })
})
