// @vitest-environment jsdom

/**
 * Assistant memory in the Hybrid request (#2267). REPRO: a preference stated in a bound chat reaches another chat of the same
 * assistant (red when the request carries no block). GUARD: every canary that must never reach a request. The canary assertions hold
 * before and after the feature. Most tests also carry a positive control (the same fixture carries the block once the excluding
 * condition is lifted) or call the new memoryReaderFor, and fail on a base without the feature; T-B5's negative cases, the suppression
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
    disarm: null as null | ((id: string) => Promise<{ ok: true }>),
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
vi.mock('../schedules/runCommands', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../schedules/runCommands')>()
    return { ...actual, disarmConversationRuns: (id: string) => h.disarm === null ? actual.disarmConversationRuns(id) : h.disarm(id) }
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
import { turnBytes, type Conversation, type Turn } from '../conversations/conversationModel'
import { readUsedMemory, USED_MEMORY_KEY, type UsedMemoryMember } from '../conversations/usedMemory'
import { leaveOutChatMessage, setCasualMemory } from '../assistants/memoryStore'
import { rawHash } from '../../memory/chroMemory/records'
import { memorySourceTurns, turnIsStillSource } from '../memory/memorySources'
import { setWorkspaceMemorySwitch } from '../workspace/workspaceConfig'
import {
    appendUserTurn, bindConversationAssistant, createConversation, deleteConversation, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks, setConversationWriterParams,
    settleAssistantTurn, storedAssistantTurn,
} from '../conversations/conversationStore'
import { worstCaseEntry } from '../../../storage/store2/codec/conversations'
import { utf8Length } from '../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../storage/store2/format/canonicalJson'
import {
    bindSavedConversation, memoryReaderFor, newUtilityConversation, sendUtility, setUtilityCap, setUtilityAssistant, setUtilityPrompts, setUtilityWorkspace, utilityConversation, utilitySelection, type DeleteOldestPrompt,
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
    h.disarm = null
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
async function askAs(id: string | null, text = QUERY, mode: 'hybrid' | 'utility' = 'hybrid', workspaceId: string | null = null): Promise<{ formated: Chat[], arg: Arg, reply: Turn | undefined }> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = mode
    if (id !== null && mode === 'hybrid') {
        expect(setUtilityAssistant(id)).toBe(true)
    }
    else if (id !== null) {
        // As state, so a base that refuses the setter in Utility still reaches the assertions of its rows.
        utilityConversation.assistantId = id
    }
    if (workspaceId !== null) {
        setUtilityWorkspace(workspaceId)
    }
    h.request.mockClear()
    const result = await sendUtility('p1', text)
    expect(result.status).toBe('sent')
    const arg = argOf(h.request.mock.calls[0])
    const reply = getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)
    // The asking chat is itself a saved Hybrid chat of the assistant: removed so the next ask does not recall it.
    deleteConversation(utilityConversation.conversationId)
    return { formated: arg.formated, arg, reply }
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

describe('MC-14625 (GUARD, passes before and after): casual memory on does not move a Quick Chat out of its default assistant', () => {
    test('the chat binds the default, recalls its memory, never a casual chat, and stores the assistant as the owner', async () => {
        const id = makeAssistant(true)
        expect(setDefaultAssistant(id).ok).toBe(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        expect(setCasualMemory(true, 1)).toEqual({ ok: true })
        seedChat({ assistantId: id })
        seedChat({ assistantId: undefined }, 'CASUAL-QUICK-CANARY marmalade zebra recall')

        await newUtilityConversation(async () => true)
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.assistantId).toBe(id)
        h.request.mockClear()
        const sent = await sendUtility('p1', QUERY)
        expect(sent.status).toBe('sent')

        const formated = argOf(h.request.mock.calls[0]).formated
        expect(blockOf(formated)?.content).toContain(FACT)
        expect(JSON.stringify(formated)).not.toContain('CASUAL-QUICK-CANARY')
        const reply = getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)
        const read = readUsedMemory(reply!)
        expect(read.kind).toBe('list')
        expect((read as { member: UsedMemoryMember }).member.owner).toEqual({ kind: 'assistant', assistantId: id })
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

    test('a bound asking chat with a workspace, personal-in off and no workspace source, gets a request byte-identical to memory off', async () => {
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

    test('memoryReaderFor gives a reader with the place of the chat, and is null without a binding, for an unknown assistant and with memory off', async () => {
        const id = makeAssistant(true)
        const base = { assistantId: id, workspaceId: null }
        expect(memoryReaderFor(base)).toEqual({ owner: { kind: 'assistant', assistantId: id }, place: { kind: 'none' } })
        expect(memoryReaderFor({ ...base, workspaceId: 'w1' })).toEqual({ owner: { kind: 'assistant', assistantId: id }, place: { kind: 'workspace', id: 'w1' } })
        expect(memoryReaderFor({ ...base, assistantId: null })).toBeNull()
        expect(memoryReaderFor({ ...base, workspaceId: 'w1', assistantId: null })).toBeNull()
        expect(memoryReaderFor({ ...base, assistantId: 'unknown' })).toBeNull()
        expect(setAssistantMemory(id, false).ok).toBe(true)
        expect(memoryReaderFor(base)).toBeNull()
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

describe('S1 workspace recall (A1, A2, A3): the place rules, the switches read live, replies included', () => {
    const FILE_CANARY = 'FILE-TEXT-CANARY-9c1'
    const W2_CANARY = 'W2-CANARY-4d2'
    const PERSONAL_CANARY = 'PERSONAL-CANARY-7e3'
    const NOTE_TEXT = `Personal note: ${FACT} is liked.`

    function addWorkspace(id: string): void {
        ;(db().utilityWorkspaces as unknown[]).push({ id, name: id, createdAt: 1, files: [] })
    }

    /** A chat B in w1 (its reply quotes file text), a chat C in w2, a personal chat D, and a personal note, all of one assistant. */
    function world(): string {
        const id = makeAssistant(true)
        addWorkspace('w2')
        db().utilityMemory = {
            v: 1,
            legacyChats: include,
            notes: [{ v: 1, id: 'n1', assistantId: id, audience: 'private', author: { kind: 'user' }, text: NOTE_TEXT, createdAt: 1, updatedAt: 1 }],
        }
        seedChat({ assistantId: id, workspaceId: 'w1' }, SOURCE_USER, `The file says ${FACT} ${FILE_CANARY}`)
        seedChat({ assistantId: id, workspaceId: 'w2' }, `${SOURCE_USER} ${W2_CANARY}`)
        seedChat({ assistantId: id }, `${SOURCE_USER} ${PERSONAL_CANARY}`)
        return id
    }

    const textOf = (formated: Chat[]) => blockOf(formated)?.content ?? ''

    /** Runs `act` once, after `recallMemory` returned and before the request: the window the last check covers. */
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
        h.limit.mockReturnValue(100_000)
        return () => fired
    }

    test('T1: a workspace chat recalls the same-owner chats of its workspace, replies included, and nothing from w2 or outside', async () => {
        const id = world()

        const text = textOf((await askAs(id, QUERY, 'hybrid', 'w1')).formated)

        expect(text).toContain(FILE_CANARY)
        expect(text).toContain('[earlier reply]')
        expect(text).not.toContain(W2_CANARY)
        expect(text).not.toContain(PERSONAL_CANARY)
        expect(text).not.toContain('[note]')
    })

    test('T3: personal-in adds the notes and personal chats, never w2; turned off between recall and request it drops them again', async () => {
        const id = world()
        expect(setWorkspaceMemorySwitch('w1', 'personalIn', true)).toEqual({ ok: true })

        const on = textOf((await askAs(id, QUERY, 'hybrid', 'w1')).formated)

        expect(on).toContain('[note]')
        expect(on).toContain(PERSONAL_CANARY)
        expect(on).toContain(FILE_CANARY)
        expect(on).not.toContain(W2_CANARY)

        const fired = armAfterRecall(() => { expect(setWorkspaceMemorySwitch('w1', 'personalIn', false)).toEqual({ ok: true }) })
        const dropped = textOf((await askAs(id, QUERY, 'hybrid', 'w1')).formated)

        expect(fired()).toBe(true)
        expect(dropped).not.toContain('[note]')
        expect(dropped).not.toContain(PERSONAL_CANARY)
        expect(dropped).toContain(FILE_CANARY)
    })

    test('T4: chats-out adds the workspace chats to personal recall, never to another workspace', async () => {
        const id = world()

        const off = textOf((await askAs(id)).formated)
        expect(off).toContain(PERSONAL_CANARY)
        expect(off).not.toContain(FILE_CANARY)

        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', true)).toEqual({ ok: true })
        expect(setWorkspaceMemorySwitch('w2', 'chatsOut', true)).toEqual({ ok: true })
        const on = textOf((await askAs(id)).formated)
        expect(on).toContain(FILE_CANARY)
        expect(on).toContain(W2_CANARY)
        expect(on).toContain(PERSONAL_CANARY)

        const inW2 = textOf((await askAs(id, QUERY, 'hybrid', 'w2')).formated)
        expect(inW2).toContain(W2_CANARY)
        expect(inW2).not.toContain(FILE_CANARY)
    })

    test('T5: a workspace deleted between recall and request drops its chats from personal recall', async () => {
        const id = world()
        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', true)).toEqual({ ok: true })
        const fired = armAfterRecall(() => { db().utilityWorkspaces = (db().utilityWorkspaces as Array<{ id: string }>).filter((workspace) => workspace.id !== 'w1') })

        const text = textOf((await askAs(id)).formated)

        expect(fired()).toBe(true)
        expect(text).not.toContain(FILE_CANARY)
        expect(text).toContain(PERSONAL_CANARY)
    })

    test('T5b: chats-out turned off between recall and request, the workspace still there, drops its chats', async () => {
        const id = world()
        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', true)).toEqual({ ok: true })
        const fired = armAfterRecall(() => { expect(setWorkspaceMemorySwitch('w1', 'chatsOut', false)).toEqual({ ok: true }) })

        const text = textOf((await askAs(id)).formated)

        expect(fired()).toBe(true)
        expect(text).not.toContain(FILE_CANARY)
        expect(text).toContain(PERSONAL_CANARY)
    })

    test('T5c: a workspace reader whose workspace is deleted between recall and request gets none of its chats; the control keeps them', async () => {
        const OWN_CANARY = 'W-OWN-CANARY-55'
        const id = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        seedChat({ assistantId: id, workspaceId: 'w1' }, `${SOURCE_USER} ${OWN_CANARY}`)

        const control = textOf((await askAs(id, QUERY, 'hybrid', 'w1')).formated)
        expect(control).toContain(OWN_CANARY)

        const fired = armAfterRecall(() => { db().utilityWorkspaces = (db().utilityWorkspaces as Array<{ id: string }>).filter((workspace) => workspace.id !== 'w1') })
        const dropped = await askAs(id, QUERY, 'hybrid', 'w1')

        expect(fired()).toBe(true)
        expect(h.request).toHaveBeenCalled()
        expect(JSON.stringify(dropped.formated)).not.toContain(OWN_CANARY)
        expect(blockOf(dropped.formated)).toBeUndefined()
    })

    test('T9: a note read in a workspace with personal-in off is dropped at the last check even when recall offered it', async () => {
        const id = world()
        expect(setWorkspaceMemorySwitch('w1', 'personalIn', true)).toEqual({ ok: true })
        const fired = armAfterRecall(() => { expect(setWorkspaceMemorySwitch('w1', 'personalIn', false)).toEqual({ ok: true }) })

        const text = textOf((await askAs(id, `${QUERY} personal note`, 'hybrid', 'w1')).formated)

        expect(fired()).toBe(true)
        expect(text).not.toContain('[note]')
    })

    test('A4: a bound request with no workspace and no workspace chat is byte-identical to one in a world with the workspaces removed', async () => {
        const id = world()
        const withWorkspaces = await askAs(id)
        db().utilityWorkspaces = []
        const without = await askAs(id)

        expect(JSON.stringify(withWorkspaces.formated)).toBe(JSON.stringify(without.formated))
    })
})

describe('S1 used memory is stored with the reply (A5)', () => {
    const NOTE_TEXT = `Personal note: ${FACT} is liked.`

    function addWorkspace(id: string): void {
        ;(db().utilityWorkspaces as unknown[]).push({ id, name: id, createdAt: 1, files: [] })
    }

    function world(): string {
        const id = makeAssistant(true)
        db().utilityMemory = {
            v: 1,
            legacyChats: include,
            notes: [{ v: 1, id: 'n1', assistantId: id, audience: 'private', author: { kind: 'user' }, text: NOTE_TEXT, createdAt: 1, updatedAt: 1 }],
        }
        return id
    }

    const memberOf = (reply: Turn | undefined): UsedMemoryMember => {
        const read = readUsedMemory(reply!)
        expect(read.kind).toBe('list')
        return (read as { member: UsedMemoryMember }).member
    }

    test('T15: the survivors are stored in rank order with total, x on a crossing and cross; no recalled text is stored', async () => {
        const id = world()
        addWorkspace('w2')
        const inW = seedChat({ assistantId: id, workspaceId: 'w1' }, `${SOURCE_USER} in-workspace`)
        const personal = seedChat({ assistantId: id }, `${SOURCE_USER} personal`)
        expect(setWorkspaceMemorySwitch('w1', 'personalIn', true)).toEqual({ ok: true })

        const { reply } = await askAs(id, QUERY, 'hybrid', 'w1')

        const member = memberOf(reply)
        expect(member.owner).toEqual({ kind: 'assistant', assistantId: id })
        expect(member.total).toBe(3)
        expect(member.items).toHaveLength(3)
        const byKey = new Map(member.items.map((item) => [item.k === 'note' ? `note:${item.id}` : `turn:${item.c}`, item]))
        expect(byKey.get('note:n1')?.x).toBe(1)
        expect(byKey.get(`turn:${personal}`)?.x).toBe(1)
        expect(Object.hasOwn(byKey.get(`turn:${inW}`)!, 'x')).toBe(false)
        expect(member.cross).toBe(2)
        expect(JSON.stringify(member)).not.toContain(FACT)
        expect(JSON.stringify(member)).not.toContain('personal')
    })

    test('T15: personal recall with chats-out marks the workspace chat as crossing; a same-place chat carries no mark and no cross', async () => {
        const id = world()
        const inW = seedChat({ assistantId: id, workspaceId: 'w1' })
        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', true)).toEqual({ ok: true })

        const crossing = memberOf((await askAs(id)).reply)
        expect(crossing.items.find((item) => item.k === 'turn' && item.c === inW)?.x).toBe(1)
        expect(crossing.cross).toBe(1)

        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', false)).toEqual({ ok: true })
        db().utilityConversations = db().utilityConversations!.filter((item) => item.id !== inW)
        seedChat({ assistantId: id })
        const same = memberOf((await askAs(id)).reply)
        expect(same.items.every((item) => !Object.hasOwn(item, 'x'))).toBe(true)
        expect(Object.hasOwn(same, 'cross')).toBe(false)
    })

    test('T15: the shown reply holds the member the store holds', async () => {
        const id = world()
        seedChat({ assistantId: id })

        const { reply } = await askAs(id)

        expect(utilityConversation.turnMeta.at(-1)?.usedMemory).toEqual(memberOf(reply))
    })

    test('T16: nothing is stored for an empty block, a block dropped at the last check, or a failed last check', async () => {
        const id = world()
        seedChat({ assistantId: id })

        expect(Object.hasOwn((await askAs(id, 'nothing in common here at all')).reply!, USED_MEMORY_KEY)).toBe(false)

        h.revalidateImpl = () => []
        const dropped = await askAs(id)
        expect(blockOf(dropped.formated)).toBeUndefined()
        expect(Object.hasOwn(dropped.reply!, USED_MEMORY_KEY)).toBe(false)

        h.revalidateImpl = () => { throw new Error('boom') }
        const failed = await askAs(id)
        expect(blockOf(failed.formated)).toBeUndefined()
        expect(Object.hasOwn(failed.reply!, USED_MEMORY_KEY)).toBe(false)
        expect(utilityConversation.turnMeta.at(-1)?.usedMemory).toBeUndefined()
    })

    test('T16: only the survivors are stored, not everything recall returned', async () => {
        const id = world()
        const source = seedChat({ assistantId: id })
        h.revalidateImpl = () => {
            const items = [{ kind: 'note' as const, noteId: 'n1', rawHash: 'x', text: 't' }]
            expect(deleteConversation(source)).toBe(true)
            return items
        }

        const { reply } = await askAs(id)

        const member = memberOf(reply)
        expect(member.total).toBe(1)
        expect(member.items).toEqual([{ k: 'note', id: 'n1', h: 'x', x: undefined }].map(({ x: _x, ...rest }) => rest))
    })

    test('T18: at a tight turn limit the member is trimmed, the reply text stays whole, and the shown reply holds the stored member', async () => {
        const id = world()
        for (let index = 0; index < 5; index++) {
            seedChat({ assistantId: id }, `${SOURCE_USER} variant ${index}`)
        }
        db().utilityHistoryLimits = { turnBytes: 16384 }
        // The reply fills the turn budget except for a little room: the frame of the member and about one item.
        const bare = turnBytes({ id: '0'.repeat(36), role: 'assistant', content: '', at: 1700000000000, state: 'done' })
        const reply = 'x'.repeat(16384 - bare - 200)
        h.request.mockImplementation(async () => ({ type: 'success', result: reply }))

        const asked = await askAs(id)

        expect(asked.reply!.content).toBe(reply)
        expect(asked.reply!.truncated).toBeUndefined()
        const member = memberOf(asked.reply)
        expect(member.total).toBeGreaterThan(2)
        expect(member.items.length).toBeLessThan(member.total)
        expect(utilityConversation.turnMeta.at(-1)?.usedMemory).toEqual(member)
    })

    test('T18: an unsaved send holds the built member in its meta, and the save of the whole conversation stores it and re-reads it', async () => {
        const id = world()
        seedChat({ assistantId: id })
        for (let index = 0; index < 199; index++) {
            const filler = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: `filler ${index}`, at: 1 })
            expect(createConversation({ id: `filler-${index}`, record: filler, turns: [{ id: `f${index}`, role: 'user', content: `filler ${index}`, at: 1 }] }).ok).toBe(true)
        }
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)

        expect(await sendUtility('p1', QUERY)).toMatchObject({ status: 'sent', saved: false })
        const built = utilityConversation.turnMeta.at(-1)?.usedMemory
        expect(built).toBeDefined()
        expect(built!.total).toBeGreaterThan(0)

        expect(await sendUtility('p1', QUERY)).toEqual({ status: 'sent', saved: true })

        const stored = getSavedConversation(utilityConversation.conversationId)!.turns
        expect(memberOf(stored[1])).toEqual(built)
        expect(utilityConversation.turnMeta[1].usedMemory).toEqual(built)
        expect(memberOf(stored[3]).total).toBeGreaterThan(0)
    })

    test('N1/N6: a member trimmed at store time is what the shown reply holds, on the settle path and on the unsaved save-whole path', async () => {
        const id = world()
        for (let index = 0; index < 5; index++) {
            seedChat({ assistantId: id }, `${SOURCE_USER} variant ${index}`)
        }
        for (let index = 0; index < 195; index++) {
            const filler = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: `filler ${index}`, at: 1 })
            expect(createConversation({ id: `filler-${index}`, record: filler, turns: [{ id: `f${index}`, role: 'user', content: `filler ${index}`, at: 1 }] }).ok).toBe(true)
        }
        db().utilityHistoryLimits = { turnBytes: 16384 }
        const bare = turnBytes({ id: '0'.repeat(36), role: 'assistant', content: '', at: 1700000000000, state: 'done' })
        const reply = 'x'.repeat(16384 - bare - 200)
        h.request.mockImplementation(async () => ({ type: 'success', result: reply }))
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)

        expect(await sendUtility('p1', QUERY)).toMatchObject({ status: 'sent', saved: false })
        const built = utilityConversation.turnMeta[1].usedMemory
        expect(built!.items.length).toBe(built!.total)

        expect(await sendUtility('p1', QUERY)).toEqual({ status: 'sent', saved: true })

        const stored = getSavedConversation(utilityConversation.conversationId)!.turns
        const wholeSaved = memberOf(stored[1])
        expect(wholeSaved.items.length).toBeLessThan(wholeSaved.total)
        expect(utilityConversation.turnMeta[1].usedMemory).toEqual(wholeSaved)
        const settled = memberOf(stored[3])
        expect(settled.items.length).toBeLessThan(settled.total)
        expect(utilityConversation.turnMeta[3].usedMemory).toEqual(settled)
    })

    test('T18: a chat that fits the page limits without its members is saved whole, with the members dropped (step-6 guards agree with the save-whole retry)', async () => {
        const run = async (dropMeta: boolean) => {
            const id = world()
            const source = seedChat({ assistantId: id })
            setConversationWriterParams({ maxPages: 1, pageEntries: 1 })
            await newUtilityConversation(async () => true)
            utilityConversation.mode = 'hybrid'
            expect(setUtilityAssistant(id)).toBe(true)
            const first = await sendUtility('p1', QUERY)
            expect(first).toMatchObject({ status: 'sent', saved: false })
            const meta = utilityConversation.turnMeta
            expect(meta[1].usedMemory).toBeDefined()
            const chatId = utilityConversation.conversationId
            const asked: Turn = { id: meta[0].id, role: 'user', content: QUERY, at: meta[0].at }
            const reply = { id: meta[1].id, role: 'assistant', content: 'reply', at: meta[1].at, state: 'done' }
            const bare = storedAssistantTurn(reply, 1_000_000)
            const withMember = storedAssistantTurn({ ...reply, [USED_MEMORY_KEY]: meta[1].usedMemory }, 1_000_000)
            // A chunk holds the three-turn candidate without the member and needs a second chunk with it; one more chunk needs a second page.
            const cap = utf8Length(canonicalJson([asked, bare, asked])) + 8
            expect(utf8Length(canonicalJson([asked, withMember, asked]))).toBeGreaterThan(cap)
            const entries = [worstCaseEntry(source, 1), worstCaseEntry(chatId, 1)]
            const body = 26 + entries.reduce((sum, entry) => sum + utf8Length(canonicalJson(entry)), 0) + 1
            setConversationWriterParams({ chunkCapBytes: cap, pageEntries: 2, pageCapBytes: body, maxPages: 1 })
            if (dropMeta) {
                delete meta[1].usedMemory
            }
            const second = await sendUtility('p1', QUERY)
            return { second, stored: getSavedConversation(chatId) }
        }

        const control = await run(true)
        expect(control.second).toMatchObject({ status: 'sent', saved: true })

        resetConversationWriter()
        db().utilityConversations = []
        const withMembers = await run(false)

        expect(withMembers.second).toMatchObject({ status: 'sent', saved: true })
        expect(withMembers.stored).toBeDefined()
        expect(Object.hasOwn(withMembers.stored!.turns[1], USED_MEMORY_KEY)).toBe(false)
    })

    test('T19b: a hand-placed used-memory key on a source reply never reaches a request', async () => {
        const id = world()
        const source = seedChat({ assistantId: id })
        const list = db().utilityConversations!
        const held = list.find((item) => item.id === source)!
        held.turns[1] = { ...held.turns[1], [USED_MEMORY_KEY]: { v: 1, owner: { kind: 'assistant', assistantId: id }, total: 1, items: [{ k: 'note', id: 'LEAK-CANARY', h: 'x' }] } }

        const { formated } = await askAs(id)

        expect(blockOf(formated)).toBeDefined()
        expect(JSON.stringify(formated)).not.toContain('LEAK-CANARY')
        expect(JSON.stringify(formated)).not.toContain(USED_MEMORY_KEY)
    })
})

describe('S2a casual pool (A6): chats without an assistant recall each other by the place rules', () => {
    const P_CANARY = 'CASUAL-PERSONAL-CANARY-11'
    const W1_CANARY = 'CASUAL-W1-CANARY-22'
    const W2_CANARY = 'CASUAL-W2-CANARY-33'
    const BOUND_CANARY = 'CASUAL-BOUND-CANARY-44'
    const CASUAL_HEADER_MARK = 'Shared chat memory.'

    function addWorkspace(id: string): void {
        ;(db().utilityWorkspaces as unknown[]).push({ id, name: id, createdAt: 1, files: [] })
    }

    /** Unbound chats in no workspace, in w1 and in w2, one chat and one note of a memory assistant; the casual switch is on. */
    function world(on = true): string {
        const assistant = makeAssistant(true)
        addWorkspace('w2')
        db().utilityMemory = {
            v: 1,
            legacyChats: include,
            notes: [{ v: 1, id: 'n1', assistantId: assistant, audience: 'private', author: { kind: 'user' }, text: `Personal note: ${FACT} is liked.`, createdAt: 1, updatedAt: 1 }],
        }
        if (on) {
            expect(setCasualMemory(true, 1)).toEqual({ ok: true })
        }
        seedChat({ assistantId: undefined }, `${SOURCE_USER} ${P_CANARY}`)
        seedChat({ assistantId: undefined, workspaceId: 'w1' }, `${SOURCE_USER} ${W1_CANARY}`)
        seedChat({ assistantId: undefined, workspaceId: 'w2' }, `${SOURCE_USER} ${W2_CANARY}`)
        seedChat({ assistantId: assistant }, `${SOURCE_USER} ${BOUND_CANARY}`)
        return assistant
    }

    const textOf = (formated: Chat[]) => blockOf(formated)?.content ?? ''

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
        h.limit.mockReturnValue(100_000)
        return () => fired
    }

    test('T20: with the switch off an unbound chat gets no block; on, it recalls unbound chats in both modes, never bound chats or notes', async () => {
        world(false)
        expect(blockOf((await askAs(null)).formated)).toBeUndefined()

        expect(setCasualMemory(true, 2)).toEqual({ ok: true })
        for (const mode of ['hybrid', 'utility'] as const) {
            const text = textOf((await askAs(null, QUERY, mode)).formated)

            expect(text).toContain(P_CANARY)
            expect(text).toContain(CASUAL_HEADER_MARK)
            expect(text).not.toContain(BOUND_CANARY)
            expect(text).not.toContain('[note]')
            expect(text).not.toContain(W1_CANARY)
        }
    })

    test('T21: an assistant never recalls an unbound chat', async () => {
        const assistant = world()

        const text = textOf((await askAs(assistant)).formated)

        expect(text).toContain(BOUND_CANARY)
        expect(text).not.toContain(P_CANARY)
        expect(text).not.toContain(CASUAL_HEADER_MARK)
    })

    test('T22: an unbound workspace chat recalls only its workspace; personal-in adds the unbound personal chats; chats-out opens the workspace to personal recall', async () => {
        world()

        const inW1 = textOf((await askAs(null, QUERY, 'hybrid', 'w1')).formated)
        expect(inW1).toContain(W1_CANARY)
        expect(inW1).not.toContain(W2_CANARY)
        expect(inW1).not.toContain(P_CANARY)

        expect(setWorkspaceMemorySwitch('w1', 'personalIn', true)).toEqual({ ok: true })
        const withPersonal = textOf((await askAs(null, QUERY, 'hybrid', 'w1')).formated)
        expect(withPersonal).toContain(P_CANARY)
        expect(withPersonal).toContain(W1_CANARY)
        expect(withPersonal).not.toContain(W2_CANARY)
        expect(withPersonal).not.toContain('[note]')

        const personalOff = textOf((await askAs(null)).formated)
        expect(personalOff).toContain(P_CANARY)
        expect(personalOff).not.toContain(W1_CANARY)

        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', true)).toEqual({ ok: true })
        const personalOut = textOf((await askAs(null)).formated)
        expect(personalOut).toContain(W1_CANARY)
        expect(personalOut).not.toContain(W2_CANARY)
    })

    test('T23: the switch turned off between recall and request drops the block', async () => {
        world()
        const fired = armAfterRecall(() => { expect(setCasualMemory(false, 3)).toEqual({ ok: true }) })

        const { formated } = await askAs(null)

        expect(fired()).toBe(true)
        expect(h.request).toHaveBeenCalled()
        expect(blockOf(formated)).toBeUndefined()
        expect(JSON.stringify(formated)).not.toContain(P_CANARY)
    })

    test('T15: a casual reply stores the casual owner, marks a chats-out workspace chat as crossing and leaves a same-place chat unmarked', async () => {
        world()
        expect(setWorkspaceMemorySwitch('w1', 'chatsOut', true)).toEqual({ ok: true })

        const { reply } = await askAs(null)

        const read = readUsedMemory(reply!)
        expect(read.kind).toBe('list')
        const member = (read as { member: UsedMemoryMember }).member
        expect(member.owner).toEqual({ kind: 'casual' })
        expect(member.total).toBe(2)
        expect(member.cross).toBe(1)
        const crossing = member.items.filter((item) => item.x === 1)
        expect(crossing).toHaveLength(1)
        expect(member.items.filter((item) => item.x === undefined)).toHaveLength(1)
        expect(JSON.stringify(member)).not.toContain(FACT)
    })

    test('memoryReaderFor: a null assistant reads casual memory only while its switch is on', () => {
        world(false)
        expect(memoryReaderFor({ assistantId: null, workspaceId: null })).toBeNull()
        expect(setCasualMemory(true, 2)).toEqual({ ok: true })
        expect(memoryReaderFor({ assistantId: null, workspaceId: 'w1' })).toEqual({ owner: { kind: 'casual' }, place: { kind: 'workspace', id: 'w1' } })
    })
})

describe('S2b bind later (A9): a saved unbound chat is given an assistant', () => {
    const CASUAL = { owner: { kind: 'casual' }, place: { kind: 'none' } } as const

    const assistantReader = (assistantId: string) => ({ owner: { kind: 'assistant', assistantId }, place: { kind: 'none' } }) as const
    const idsOf = (reader: Parameters<typeof memorySourceTurns>[0]) => new Set(memorySourceTurns(reader, 'asker').map((source) => source.conversationId))

    /** Casual memory on, one assistant with memory on, and an open, saved, unbound chat of one exchange. */
    async function openSavedChat(): Promise<{ assistant: string, chat: string }> {
        const assistant = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        expect(setCasualMemory(true, 1)).toEqual({ ok: true })
        await newUtilityConversation(async () => true)
        expect((await sendUtility('p1', `${SOURCE_USER} first`)).status).toBe('sent')
        const chat = utilityConversation.conversationId
        expect(getSavedConversation(chat)).toBeDefined()
        return { assistant, chat }
    }

    test('T64: the bind moves the chat from the casual to the assistant sources; a left-out message stays hidden; the open state follows', async () => {
        const { assistant, chat } = await openSavedChat()
        const saved = getSavedConversation(chat)!
        const userTurn = saved.turns[0]
        const replyTurn = saved.turns[1]
        expect(leaveOutChatMessage({ conversationId: chat, rawHash: rawHash(userTurn.content) })).toEqual({ ok: true })
        expect(idsOf(CASUAL).has(chat)).toBe(true)
        expect(idsOf(assistantReader(assistant)).has(chat)).toBe(false)
        const confirm = vi.fn(async (_text: string) => true)

        expect(await bindSavedConversation(chat, assistant, confirm)).toEqual({ ok: true })

        expect(confirm).toHaveBeenCalledTimes(1)
        expect(confirm.mock.calls[0][0]).toContain('Give this chat to')
        expect(idsOf(CASUAL).has(chat)).toBe(false)
        const turnsOfA = memorySourceTurns(assistantReader(assistant), 'asker').filter((source) => source.conversationId === chat).map((source) => source.turnId)
        expect(turnsOfA).toEqual([replyTurn.id])
        expect(turnIsStillSource(assistantReader(assistant), 'asker', chat, userTurn.id, rawHash(userTurn.content))).toBe(false)
        expect(utilityConversation.assistantId).toBe(assistant)
        expect(utilitySelection.presetId).toBe('p1')
        expect(getSavedConversation(chat)!.record.assistantId).toBe(assistant)
    })

    test('T64: a dismissed confirm writes nothing', async () => {
        const { assistant, chat } = await openSavedChat()
        saveNow.mockClear()
        const before = getSavedConversation(chat)

        expect(await bindSavedConversation(chat, assistant, async () => false)).toEqual({ ok: false, reason: 'declined' })

        expect(getSavedConversation(chat)).toBe(before)
        expect(getSavedConversation(chat)!.record.assistantId).toBeUndefined()
        expect(getSavedConversation(chat)!.record.boundLater).toBeUndefined()
        expect(utilityConversation.assistantId).toBeNull()
        expect(saveNow).not.toHaveBeenCalled()
    })

    describe('T64b: a bind that lands while a send of the chat is held', () => {
        /** A saved chat of another assistant that alone brings the total over the limit, so the next send must ask to delete it. */
        function overTotal(other: string): string {
            db().utilityHistoryLimits = { totalBytes: 1024 * 1024 }
            const filler = seedChat({ assistantId: other }, 'filler '.repeat(160_000))
            return filler
        }

        const held = <T,>() => {
            let release: (value: T) => void = () => { }
            const promise = new Promise<T>((resolve) => { release = resolve })
            return { promise, release }
        }

        test('held at the delete-oldest question: the send answers stale, writes no turn and sends nothing', async () => {
            const { assistant, chat } = await openSavedChat()
            const other = makeAssistant(false)
            const filler = overTotal(other)
            const turnsBefore = getSavedConversation(chat)!.turns
            const question = held<boolean>()
            prompts.confirmDeleteOldest.mockImplementationOnce(() => question.promise)
            h.request.mockClear()

            const sending = sendUtility('p1', 'second')
            await vi.waitFor(() => expect(prompts.confirmDeleteOldest).toHaveBeenCalled())
            expect(bindConversationAssistant(chat, assistant, 5)).toEqual({ ok: true })
            question.release(true)
            const result = await sending

            expect(result).toMatchObject({ status: 'refused', reason: 'stale' })
            expect(h.request).not.toHaveBeenCalled()
            expect(getSavedConversation(chat)!.turns).toBe(turnsBefore)
            expect(getSavedConversation(filler)).toBeDefined()
        })

        test('held at the token-cap question: the same', async () => {
            await newUtilityConversation(async () => true)
            expect(setUtilityCap(500_000)).toBe(true)
            h.request.mockImplementation(async (arg: Arg) => {
                arg.usageSink!({ modelKey: 'm', reported: null, estimated: { input: 600_000, output: 5 } })
                return { type: 'success', result: 'reply' }
            })
            const assistant = makeAssistant(true)
            expect((await sendUtility('p1', 'first')).status).toBe('sent')
            const chat = utilityConversation.conversationId
            const turnsBefore = getSavedConversation(chat)!.turns
            const question = held<boolean>()
            prompts.confirmCap.mockImplementationOnce(() => question.promise)
            h.request.mockClear()

            const sending = sendUtility('p1', 'second')
            await vi.waitFor(() => expect(prompts.confirmCap).toHaveBeenCalled())
            expect(bindConversationAssistant(chat, assistant, 5)).toEqual({ ok: true })
            question.release(true)
            const result = await sending

            expect(result).toMatchObject({ status: 'refused', reason: 'stale' })
            expect(h.request).not.toHaveBeenCalled()
            expect(getSavedConversation(chat)!.turns).toBe(turnsBefore)
        })

        test('the disarm window: a send that starts while the disarm is held makes the bind answer running, with nothing bound', async () => {
            const { assistant, chat } = await openSavedChat()
            const disarm = held<{ ok: true }>()
            const disarmCalled = vi.fn()
            h.disarm = (id) => { disarmCalled(id); return disarm.promise }
            const reply = held<{ type: 'success', result: string }>()
            h.request.mockImplementation(() => reply.promise)

            const binding = bindSavedConversation(chat, assistant, async () => true)
            await vi.waitFor(() => expect(disarmCalled).toHaveBeenCalledWith(chat))
            const sending = sendUtility('p1', 'third')
            await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
            disarm.release({ ok: true })
            const bound = await binding

            expect(bound).toEqual({ ok: false, reason: 'running' })
            expect(getSavedConversation(chat)!.record.assistantId).toBeUndefined()
            expect(getSavedConversation(chat)!.record.boundLater).toBeUndefined()
            expect(utilityConversation.assistantId).toBeNull()
            reply.release({ type: 'success', result: 'late reply' })
            expect((await sending).status).toBe('sent')
        })
    })

    test('T65: a source chat bound between the casual recall and the request is dropped at revalidate', async () => {
        const assistant = makeAssistant(true)
        db().utilityMemory = { v: 1, legacyChats: include }
        expect(setCasualMemory(true, 1)).toEqual({ ok: true })
        const source = seedChat({ assistantId: undefined }, `${SOURCE_USER} BIND-LATER-CANARY`)
        expect(blockOf((await askAs(null)).formated)?.content).toContain('BIND-LATER-CANARY')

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
                expect(bindConversationAssistant(source, assistant, 7)).toEqual({ ok: true })
            }
        }
        h.limit.mockReturnValue(100_000)

        const { formated } = await askAs(null)

        expect(fired).toBe(true)
        expect(h.request).toHaveBeenCalled()
        expect(blockOf(formated)).toBeUndefined()
        expect(JSON.stringify(formated)).not.toContain('BIND-LATER-CANARY')
    })
})