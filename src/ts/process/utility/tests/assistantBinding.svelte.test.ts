// @vitest-environment jsdom

/**
 * T4: a Hybrid conversation bound to a Hybrid assistant (guard class for a new API; the mutants M1 to M7, M16 and M23 turn these
 * red). The harness is that of `hybridSend.svelte.test.ts`: the conversation engine, the writer and the run registry are real;
 * the model request, the tokenizer, the context window and `DBState` are mocked. Records are made through `sendUtility` and
 * assistants through `createAssistant`, the real producers.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    suppress: vi.fn(),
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
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { createAssistant, renameAssistant, setAssistantPreset } from '../assistants/assistantStore'
import { type Conversation, type Turn } from '../conversations/conversationModel'
import { bindConversationAssistant, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    getUtilityAssistant, getUtilityReadOnly, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityAssistant, setUtilityMode,
    setUtilityPrompts, utilityConversation, utilitySelection, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'

type Chat = { role: string, content: string }
type Arg = { formated: Chat[] }
type Db = Record<string, unknown> & { utilityConversations?: Conversation[], taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const argOf = (call: unknown[]) => call[0] as Arg

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'FIRST-VOICE' },
            { id: 'p2', name: 'Other', instructions: 'Other task.', model: 'gpt4o', persona: 'SECOND-VOICE' },
        ],
    }
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) })

function saved(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt, ...record }, turns }
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.suppress.mockReset()
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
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
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const record = () => getSavedConversation(openId())!.record

function makeAssistant(presetId = 'p2', name?: string): string {
    const made = createAssistant({ presetId, name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

function bindNew(id: string): void {
    utilityConversation.mode = 'hybrid'
    expect(setUtilityAssistant(id)).toBe(true)
}

describe('A3: the first Hybrid send writes the binding', () => {
    test('M1, M6: the record carries the id and the send runs on the assistant preset, not the screen choice', async () => {
        const id = makeAssistant('p2')
        bindNew(id)

        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'sent', saved: true })

        expect(record().assistantId).toBe(id)
        expect(record().preset).toEqual({ id: 'p2', name: 'Other' })
        expect(argOf(h.request.mock.calls[0]).formated[0].content).toContain('SECOND-VOICE')
        expect(argOf(h.request.mock.calls[0]).formated[0].content).not.toContain('FIRST-VOICE')
    })

    test('M16: a Utility conversation bound to an assistant gets the key and runs on the assistant preset', async () => {
        const id = makeAssistant('p2')
        utilityConversation.assistantId = id
        expect(utilityConversation.mode).toBe('utility')

        await sendUtility('p1', 'hello')

        expect(record().assistantId).toBe(id)
        expect(record().preset).toEqual({ id: 'p2', name: 'Other' })
    })

    test('an unbound Utility conversation has no key', async () => {
        await sendUtility('p1', 'hello')

        expect(Object.hasOwn(record(), 'assistantId')).toBe(false)
    })

    test('a Hybrid conversation with no assistant has no key and uses the argument preset', async () => {
        utilityConversation.mode = 'hybrid'

        await sendUtility('p1', 'hello')

        expect(Object.hasOwn(record(), 'assistantId')).toBe(false)
        expect(argOf(h.request.mock.calls[0]).formated[0].content).toContain('FIRST-VOICE')
    })

    test('the saveUnsavedWhole path writes the binding too (a declined delete-oldest, then the next send)', async () => {
        db().utilityConversations = Array.from({ length: 200 }, (_, index) => saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index))
        const id = makeAssistant('p2')
        bindNew(id)
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)

        expect(await sendUtility('p1', 'first')).toMatchObject({ status: 'sent', saved: false })
        expect(await sendUtility('p1', 'second')).toEqual({ status: 'sent', saved: true })

        expect(record().assistantId).toBe(id)
    })
})

describe('A3: the saveUnsavedWhole path of a bound Utility chat', () => {
    test('(R) the binding is written when an unsaved Utility chat is saved whole after a declined delete-oldest', async () => {
        db().utilityConversations = Array.from({ length: 200 }, (_, index) => saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index))
        const id = makeAssistant('p2')
        utilityConversation.assistantId = id
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)

        expect(await sendUtility('p1', 'first')).toMatchObject({ status: 'sent', saved: false })
        expect(await sendUtility('p1', 'second')).toEqual({ status: 'sent', saved: true })

        expect(record().mode).toBe('utility')
        expect(record().assistantId).toBe(id)
    })
})

describe('A4: the binding locks like the workspace choice', () => {
    test('M3: no rebinding after the first turn, while preparing or while a run is live; later sends keep the id', async () => {
        const id = makeAssistant('p2')
        const other = makeAssistant('p1')
        bindNew(id)
        await sendUtility('p1', 'one')

        expect(setUtilityAssistant(other)).toBe(false)
        expect(setUtilityAssistant(null)).toBe(false)
        expect(getUtilityAssistant()).toBe(id)
        await sendUtility('p1', 'two')
        expect(record().assistantId).toBe(id)
    })

    test('M3: preparing and a live run lock an empty conversation too', async () => {
        const id = makeAssistant('p2')
        utilityConversation.mode = 'hybrid'
        utilityConversation.preparing = true
        expect(setUtilityAssistant(id)).toBe(false)
        utilityConversation.preparing = false
        utilityConversation.runId = 'live'
        expect(setUtilityAssistant(id)).toBe(false)
        utilityConversation.runId = null
        expect(setUtilityAssistant(id)).toBe(true)
    })

    test('either mode binds, only a readable assistant is accepted, and leaving Hybrid keeps the choice', () => {
        const id = makeAssistant('p2')
        expect(setUtilityAssistant('nope')).toBe(false)
        expect(setUtilityAssistant(id)).toBe(true)
        expect(setUtilityAssistant(null)).toBe(true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        expect(setUtilityMode('utility')).toBe(true)
        expect(getUtilityAssistant()).toBe(id)
    })

    test('M2: a second send of the settled conversation keeps the id', async () => {
        const id = makeAssistant('p2')
        bindNew(id)
        await sendUtility('p1', 'one')
        expect(record().assistantId).toBe(id)
        await sendUtility('p1', 'two')
        expect(record().assistantId).toBe(id)
    })
})

describe('A5: an orphan, an unreadable binding and a same-named other assistant open read-only', () => {
    async function openBound(assistantId: unknown): Promise<string> {
        const turns = [turn('u1', 'user', 'ask'), turn('a1', 'assistant', 'answer')]
        db().utilityConversations = [saved('orphan', turns, 5000, { mode: 'hybrid', assistantId })]
        expect(await openUtilityConversation('orphan', async () => true)).toBe('opened')
        return 'orphan'
    }

    test('an id that resolves to nothing: read-only assistant tier, the send is refused, nothing is written', async () => {
        const id = await openBound('gone')
        const before = JSON.stringify(getSavedConversation(id))

        expect(getUtilityReadOnly()).toBe('assistant')
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'refused', reason: 'read-only' })
        expect(h.request).not.toHaveBeenCalled()
        expect(JSON.stringify(getSavedConversation(id))).toBe(before)
    })

    test('M4: a different assistant with the same name does not stand in', async () => {
        const sibling = makeAssistant('p2', 'Helper')
        await openBound('Helper')

        expect(sibling).not.toBe('Helper')
        expect(getUtilityReadOnly()).toBe('assistant')
        expect(getUtilityAssistant()).toBe('Helper')
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'refused', reason: 'read-only' })
    })

    test('M5: a binding that is not a string opens read-only and is kept as stored', async () => {
        for (const bad of [7, '', { id: 'x' }, null]) {
            const id = await openBound(bad)
            expect(getUtilityReadOnly()).toBe('assistant')
            expect(getSavedConversation(id)!.record.assistantId).toEqual(bad)
            await newUtilityConversation(async () => true)
        }
    })

    test('a binding to a readable assistant opens usable, with the id adopted', async () => {
        const id = makeAssistant('p2')
        await openBound(id)

        expect(getUtilityReadOnly()).toBeNull()
        expect(getUtilityAssistant()).toBe(id)
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'sent' })
        expect(getSavedConversation('orphan')!.record.assistantId).toBe(id)
    })

    test('an older Hybrid chat with no key stays unbound and usable: nothing binds it silently', async () => {
        makeAssistant('p2')
        db().utilityConversations = [saved('old', [turn('u1', 'user', 'ask'), turn('a1', 'assistant', 'answer')], 5000, { mode: 'hybrid' })]
        await openUtilityConversation('old', async () => true)

        expect(getUtilityReadOnly()).toBeNull()
        expect(getUtilityAssistant()).toBeNull()
        await sendUtility('p1', 'more')
        expect(Object.hasOwn(getSavedConversation('old')!.record, 'assistantId')).toBe(false)
    })

    test('T60/T61: a chat bound later opens usable on the assistant, and a send keeps both bind keys', async () => {
        const id = makeAssistant('p2')
        db().utilityConversations = [saved('old', [turn('u1', 'user', 'ask'), turn('a1', 'assistant', 'answer')], 5000, { mode: 'hybrid' })]
        expect(bindConversationAssistant('old', id, 9000)).toEqual({ ok: true })
        await openUtilityConversation('old', async () => true)

        expect(getUtilityReadOnly()).toBeNull()
        expect(getUtilityAssistant()).toBe(id)
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'sent' })
        const after = getSavedConversation('old')!.record
        expect(after.assistantId).toBe(id)
        expect(after.boundLater).toEqual({ v: 1, at: 9000, afterTurn: 'a1' })
        expect(bindConversationAssistant('old', makeAssistant('p1'), 9100)).toEqual({ ok: false, reason: 'bound' })
    })
})

describe('A6: a missing preset', () => {
    test('M6: the send is refused as preset-gone until the assistant is repointed; the id never changes', async () => {
        const id = makeAssistant('p2')
        bindNew(id)
        await sendUtility('p1', 'one')
        db().taskPresets = db().taskPresets.filter((preset) => preset.id !== 'p2')
        h.request.mockClear()

        expect(await sendUtility('p1', 'two')).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        expect(h.request).not.toHaveBeenCalled()
        expect(getSavedConversation(openId())!.turns).toHaveLength(2)

        expect(setAssistantPreset(id, 'p1')).toEqual({ ok: true, id })
        expect(await sendUtility('p2', 'three')).toMatchObject({ status: 'sent' })
        expect(record().assistantId).toBe(id)
        expect(argOf(h.request.mock.calls[0]).formated[0].content).toContain('FIRST-VOICE')
    })

    test('a rename keeps the identity, so the saved conversation still resolves', async () => {
        const id = makeAssistant('p2', 'Before')
        bindNew(id)
        await sendUtility('p1', 'one')
        renameAssistant(id, 'After')

        expect(await sendUtility('p1', 'two')).toMatchObject({ status: 'sent' })
        expect(record().assistantId).toBe(id)
    })
})

describe('A8: the assistant vanishes while a first send waits on the delete-oldest question', () => {
    test('M7: no bound record is written under a deleted id', async () => {
        db().utilityConversations = Array.from({ length: 200 }, (_, index) => saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index))
        const id = makeAssistant('p2')
        bindNew(id)
        let release: (answer: boolean) => void = () => {}
        prompts.confirmDeleteOldest.mockImplementationOnce(() => new Promise<boolean>((resolve) => { release = resolve }))

        const pending = sendUtility('p1', 'first')
        await vi.waitFor(() => expect(prompts.confirmDeleteOldest).toHaveBeenCalled())
        db().utilityAssistants = []
        release(true)

        expect(await pending).toMatchObject({ status: 'refused', reason: 'stale' })
        expect(h.request).not.toHaveBeenCalled()
        expect(getSavedConversation(openId())).toBeUndefined()
        expect(db().utilityConversations).toHaveLength(200)
    })
})

describe('G1-6: an unsaved Hybrid chat bound to a deleted assistant', () => {
    test('the send is refused, and New clears the binding', async () => {
        const id = makeAssistant('p2')
        bindNew(id)
        db().utilityAssistants = []

        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'refused', reason: 'read-only' })
        expect(h.request).not.toHaveBeenCalled()

        await newUtilityConversation(async () => true)
        expect(getUtilityAssistant()).toBeNull()
        utilityConversation.mode = 'hybrid'
        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'sent' })
    })
})
