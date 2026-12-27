// @vitest-environment jsdom

/**
 * The Hybrid flip of the Utility engine (#1271 S2): `RUNNABLE_MODES` holds 'hybrid', so a Hybrid record opens editable and
 * the entry door refuses while a first send is being prepared. RR = regression reproducer (red on the pre-flip base by
 * assertion), CG = compatibility guard (may pass before and after), NEW-API = needs an export the base lacks.
 *
 * No leg writes `RUNNABLE_MODES`: every leg runs under the real constant, so a build without the flip fails U1 and U15.
 * REAL: the conversation engine, the writer, the run registry, the prompt assembly. MOCKED: the model request, the
 * context window, the tokenizer, the interceptor suppression, `DBState` and the save request.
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
import { RUNNABLE_MODES, type Conversation, type Placeholder, type Turn } from '../conversations/conversationModel'
import { getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    enterUtilityMode, getUtilityMode, getUtilityReadOnly, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityPrompts,
    utilityConversation, utilitySelection, type DeleteOldestPrompt, type UtilityMode,
} from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'

type Chat = { role: string, content: string }
type Arg = { formated: Chat[], usagePurpose: string, toolLoop?: { conversation?: { key: string, mode: string } } }
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db

const PERSONA = 'FLIP-PERSONA'
const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) })

/** A record as the real writer builds it (`newConversationRecord`), with the fields a leg overrides. */
function saved(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    const mode = typeof record.mode === 'string' ? record.mode : undefined
    return { id, record: { ...newConversationRecord({ ...(mode === undefined ? {} : { mode }), workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt, ...record }, turns }
}

const pair = (id: string): Turn[] => [turn(`${id}u`, 'user', 'q'), turn(`${id}a`, 'assistant', 'a')]

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.suppress.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: PERSONA }],
        utilityWorkspaces: [],
    }
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    expectScopedRequests(h.request.mock.calls)
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const argOf = (index: number) => h.request.mock.calls[index][0] as Arg

describe('F4 (CG): the runnable modes are the Utility engine modes', () => {
    // The literal list is checked against `UtilityMode` at compile time; the deep-equal ties the runtime constant to it.
    const ENGINE_MODES = ['utility', 'hybrid'] as const satisfies readonly UtilityMode[]

    test('CG: RUNNABLE_MODES is exactly utility and hybrid', () => {
        expect([...RUNNABLE_MODES]).toEqual([...ENGINE_MODES])
    })
})

describe('U1 (RR, M30 killer): a Hybrid record opens editable under the real RUNNABLE_MODES', () => {
    test('RR: a seeded hybrid record has no read-only reason, adopts the mode and sends under the hybrid key with the live persona', async () => {
        db().utilityConversations = [saved('h1', pair('h1'), 5, { mode: 'hybrid' })]

        expect(await openUtilityConversation('h1', async () => true)).toBe('opened')

        expect(getUtilityReadOnly()).toBeNull()
        expect(utilityConversation.readOnly).toBeNull()
        expect(getUtilityMode()).toBe('hybrid')
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'sent' })
        const arg = argOf(0)
        expect(arg.toolLoop!.conversation).toEqual({ key: 'hybrid:h1', mode: 'hybrid', assistantId: null, label: expect.any(Function) })
        expect(arg.formated[0]).toEqual({ role: 'system', content: `${PERSONA}\n\nFix it.` })
        expect(arg.usagePurpose).toBe('hybrid')
        expect(getSavedConversation('h1')!.record.mode).toBe('hybrid')
    })
})

describe('R2 (RR): the entry door refuses while a first send is being prepared', () => {
    test('RR: a saved conversation with turns, preparing, is not cleared, asked about or switched', async () => {
        db().utilityConversations = [saved('u1', pair('u1'), 5)]
        expect(await openUtilityConversation('u1', async () => true)).toBe('opened')
        utilityConversation.preparing = true
        const confirm = vi.fn(async () => true)

        expect(await enterUtilityMode('hybrid', confirm)).toBe(false)

        expect(confirm).not.toHaveBeenCalled()
        expect(openId()).toBe('u1')
        expect(utilityConversation.turns).toHaveLength(2)
        expect(getUtilityMode()).toBe('utility')
        expect(getSavedConversation('u1')).toBeDefined()
    })

    test('RR: an entry tapped while a first send waits at the delete-oldest ask changes nothing, and the send still ends sent', async () => {
        db().utilityConversations = Array.from({ length: 200 }, (_, index) => saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index))
        let answer!: (yes: boolean) => void
        prompts.confirmDeleteOldest.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const before = openId()

        const sending = sendUtility('p1', 'first')
        await vi.waitFor(() => expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1))
        expect(utilityConversation.preparing).toBe(true)
        const confirm = vi.fn(async () => true)
        expect(await enterUtilityMode('hybrid', confirm)).toBe(false)
        expect(confirm).not.toHaveBeenCalled()
        answer(true)

        expect(await sending).toMatchObject({ status: 'sent' })
        expect(getUtilityMode()).toBe('utility')
        expect(openId()).toBe(before)
        expect(utilityConversation.turns.map((item) => item.content)).toEqual(['first', 'reply'])
    })

    test('CG: the same mode during preparation is still true (nothing changes), and an idle empty entry switches', async () => {
        utilityConversation.preparing = true
        expect(await enterUtilityMode('utility', async () => true)).toBe(true)
        utilityConversation.preparing = false
        // A workspace picked on the empty conversation is state a New would reset.
        utilityConversation.workspaceId = 'w1'
        const before = openId()

        expect(await enterUtilityMode('hybrid', async () => true)).toBe(true)
        expect(getUtilityMode()).toBe('hybrid')
        expect(openId()).toBe(before)
        expect(utilityConversation.workspaceId).toBe('w1')
    })
})

describe('U15 (CG, post-flip guard): a Hybrid record carrying an unknown req token stays read-only and untouched', () => {
    test("the reason is 'req' (the mode is runnable) and the stored bytes survive open, New and a fresh send (a Hybrid send, since opening adopts Hybrid)", async () => {
        const seeded = saved('r1', pair('r1'), 5, { mode: 'hybrid', req: ['x-future-token'] })
        db().utilityConversations = [seeded]
        const bytes = () => JSON.stringify(getSavedConversation('r1'))
        const original = bytes()

        expect(await openUtilityConversation('r1', async () => true)).toBe('opened')
        expect(getUtilityReadOnly()).toBe('req')
        expect(bytes()).toBe(original)
        expect(await sendUtility('p1', 'refused')).toMatchObject({ status: 'refused', reason: 'read-only' })
        expect(h.request).not.toHaveBeenCalled()
        expect(bytes()).toBe(original)

        expect(await newUtilityConversation(async () => true)).toBe(true)
        expect(bytes()).toBe(original)
        expect(await sendUtility('p1', 'fresh')).toMatchObject({ status: 'sent' })
        expect(openId()).not.toBe('r1')
        expect(bytes()).toBe(original)
    })

    test("a record of an unknown mode with a req token reads 'mode' first (the mode check precedes the req check)", async () => {
        db().utilityConversations = [saved('r2', pair('r2'), 5, { mode: 'x-future', req: ['x-future-token'] })]

        expect(await openUtilityConversation('r2', async () => true)).toBe('opened')

        expect(getUtilityReadOnly()).toBe('mode')
    })
})
