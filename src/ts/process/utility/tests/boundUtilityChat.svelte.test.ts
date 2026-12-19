// @vitest-environment jsdom

/**
 * A Utility conversation bound to an assistant: the gate that kept the binding in Hybrid is lifted, so the binding, the
 * assistant's preset, the persona rule, the mode switch, Compact now, the approval-card lines and the folder-grant boundary
 * follow the assistant in both modes. The harness is that of `assistantBinding.svelte.test.ts`: the conversation engine, the
 * writers and the run registry are real; the model request, the context window, the tokenizer, the interceptor suppression
 * (a spy) and `DBState` are mocked. Records are made through `sendUtility` and assistants through `createAssistant`, the real
 * producers. Each row names its class: (R) a reproducer, red on the pre-M4 base on its own assertion; (G) a guard that passes
 * before and after; (U) a unit whose evidence is a scratch mutant.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    suppress: vi.fn(),
    applyScope: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: h.suppress,
}))
vi.mock('../turnScope', async (importOriginal) => {
    const original = await importOriginal<typeof import('../turnScope')>()
    h.applyScope.mockImplementation(original.applyTurnScope)
    return { ...original, applyTurnScope: h.applyScope }
})
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { markAssistantDeleting, clearAssistantDeleting } from '../assistants/assistantModel'
import { createAssistant, setAssistantPersona } from '../assistants/assistantStore'
import type { Conversation } from '../conversations/conversationModel'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    compactUtilityNow, getUtilityAssistant, getUtilityReadOnly, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityAssistant,
    setUtilityMode, setUtilityPrompts, utilityConversation, utilitySelection, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'

type Chat = { role: string, content: string }
type Arg = { formated: Chat[], staticModel: string, toolLoop?: { conversation?: { label: () => string[] }, grants?: unknown } }
type Db = Record<string, unknown> & { utilityConversations?: Conversation[], taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const argOf = (call: unknown[]) => call[0] as Arg
const SUMMARY_MARK = 'Summarize the conversation'
const isSummary = (call: unknown[]) => argOf(call).formated[0]?.content.startsWith(SUMMARY_MARK) === true
const summaryCalls = () => h.request.mock.calls.filter(isSummary)
const mainCalls = () => h.request.mock.calls.filter((call) => !isSummary(call))

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'PRESET-VOICE' },
            { id: 'p2', name: 'Other', instructions: 'Other task.', model: 'gpt4omini', persona: 'OTHER-VOICE' },
            { id: 'p3', name: 'Plain', instructions: 'Plain task.', model: 'gpt4omini' },
        ],
    }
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
    h.applyScope.mockClear()
    saveNow.mockReset()
    resetServerChatGrantsForTests()
    h.request.mockImplementation(async (arg: Arg) => ({ type: 'success', result: isSummary([arg]) ? 'SUMMARY' : 'reply' }))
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
const system = (call: unknown[]) => argOf(call).formated[0].content

/** Binds as state, so a reproducer's red lands on its own assertion on a base that refuses the setter. */
function bindState(id: string): void {
    utilityConversation.assistantId = id
}

function makeAssistant(presetId: string, name?: string): string {
    const made = createAssistant({ presetId, name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

describe('T4.1 to T4.3: the binding in Utility', () => {
    test('T4.1 (R): a Utility chat binds an unlocked assistant, refuses an unknown or deleting one, and unbinds with null', () => {
        const id = makeAssistant('p2')
        expect(utilityConversation.mode).toBe('utility')

        expect(setUtilityAssistant('nope')).toBe(false)
        markAssistantDeleting(id)
        expect(setUtilityAssistant(id)).toBe(false)
        clearAssistantDeleting(id)
        expect(setUtilityAssistant(id)).toBe(true)
        expect(getUtilityAssistant()).toBe(id)
        expect(setUtilityAssistant(null)).toBe(true)
        expect(getUtilityAssistant()).toBeNull()
    })

    test('T4.2 (R): a bound Utility send runs on the assistant preset, not the argument preset, and sends no persona', async () => {
        const id = makeAssistant('p2')
        expect(setAssistantPersona(id, 'ASSISTANT-VOICE').ok).toBe(true)
        bindState(id)

        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'sent', saved: true })

        const call = mainCalls()[0]
        expect(system(call)).toBe('Other task.')
        expect(argOf(call).staticModel).toBe('gpt4omini')
        expect(JSON.stringify(argOf(call).formated)).not.toContain('VOICE')
        expect(record().preset).toEqual({ id: 'p2', name: 'Other' })
    })

    test('T4.3 (R): the record carries the id, the chat reopens bound in Utility, and after the assistant is deleted it opens read-only (assistant)', async () => {
        const id = makeAssistant('p2')
        bindState(id)
        await sendUtility('p1', 'hello')
        const saved = openId()
        expect(record().assistantId).toBe(id)
        expect(record().mode).toBe('utility')

        await newUtilityConversation(async () => true)
        expect(getUtilityAssistant()).toBeNull()
        expect(await openUtilityConversation(saved, async () => true)).toBe('opened')
        expect(utilityConversation.mode).toBe('utility')
        expect(getUtilityAssistant()).toBe(id)
        expect(getUtilityReadOnly()).toBeNull()

        await newUtilityConversation(async () => true)
        db().utilityAssistants = []
        expect(await openUtilityConversation(saved, async () => true)).toBe('opened')
        expect(getUtilityReadOnly()).toBe('assistant')
        h.request.mockClear()
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'refused', reason: 'read-only' })
        expect(h.request).not.toHaveBeenCalled()
    })
})

describe('T4.10: the Home row of a bound Utility record', () => {
    test('(R) a record the engine saved for a bound Utility chat is noted assistant once the assistant is gone, and not before', async () => {
        const { recentModeRows } = await import('src/lib/UI/Home/homeHybrid')
        const id = makeAssistant('p2')
        bindState(id)
        await sendUtility('p1', 'hello')
        const saved = [getSavedConversation(openId())!]

        expect(recentModeRows(saved, new Set(), 'utility', new Set([id]))[0].note).toBeNull()
        expect(recentModeRows(saved, new Set(), 'utility', new Set())[0].note).toBe('assistant')
    })
})

describe('T4.4 to T4.6: the persona is Hybrid-only', () => {
    test('T4.4 (R): in Hybrid the assistant persona beats the preset persona; an unbound Hybrid chat sends the preset persona', async () => {
        const id = makeAssistant('p1')
        expect(setAssistantPersona(id, 'ASSISTANT-VOICE').ok).toBe(true)
        utilityConversation.mode = 'hybrid'
        bindState(id)

        await sendUtility('p1', 'hello')
        expect(system(mainCalls()[0])).toContain('ASSISTANT-VOICE')
        expect(system(mainCalls()[0])).not.toContain('PRESET-VOICE')

        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        h.request.mockClear()
        await sendUtility('p1', 'hello')
        expect(system(mainCalls()[0])).toContain('PRESET-VOICE')
    })

    test('T4.4 (G): a bound Hybrid chat whose assistant persona is blank sends the preset persona', async () => {
        const id = makeAssistant('p1')
        expect(setAssistantPersona(id, '   ').ok).toBe(true)
        utilityConversation.mode = 'hybrid'
        bindState(id)

        await sendUtility('p1', 'hello')

        expect(system(mainCalls()[0])).toContain('PRESET-VOICE')
    })

    test('T4.5 (G): Utility sends no persona, bound or not', async () => {
        const id = makeAssistant('p1')
        expect(setAssistantPersona(id, 'ASSISTANT-VOICE').ok).toBe(true)

        await sendUtility('p1', 'unbound')
        expect(JSON.stringify(argOf(mainCalls()[0]).formated)).not.toContain('VOICE')

        await newUtilityConversation(async () => true)
        bindState(id)
        h.request.mockClear()
        await sendUtility('p1', 'bound')
        expect(JSON.stringify(argOf(mainCalls()[0]).formated)).not.toContain('VOICE')
    })
})

describe('T4.7 and T4.8: the mode switch keeps or drops the binding', () => {
    test('T4.7 (R): an unlocked binding survives a switch to Utility, and a switch to Hybrid when the assistant has a persona', () => {
        const onVoice = makeAssistant('p1')
        const onPlain = makeAssistant('p3')
        expect(setAssistantPersona(onPlain, 'ASSISTANT-VOICE').ok).toBe(true)
        bindState(onVoice)

        expect(setUtilityMode('hybrid')).toBe(true)
        expect(getUtilityAssistant()).toBe(onVoice)
        expect(setUtilityMode('utility')).toBe(true)
        expect(getUtilityAssistant()).toBe(onVoice)

        bindState(onPlain)
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(getUtilityAssistant()).toBe(onPlain)
    })

    test('T4.7b (G, evidence: mutants): an assistant with no persona on it or its preset is unbound by a switch to Hybrid, and the preset selection is kept', () => {
        const plain = makeAssistant('p3')
        bindState(plain)
        utilitySelection.presetId = 'p2'

        expect(setUtilityMode('hybrid')).toBe(true)

        expect(getUtilityAssistant()).toBeNull()
        expect(utilitySelection.presetId).toBe('p2')
        expect(utilityConversation.mode).toBe('hybrid')
    })

    test('T4.7b (G): an assistant that is being deleted is unbound by a switch to Hybrid', () => {
        const voiced = makeAssistant('p1')
        bindState(voiced)
        markAssistantDeleting(voiced)
        try {
            expect(setUtilityMode('hybrid')).toBe(true)
            expect(getUtilityAssistant()).toBeNull()
        } finally {
            clearAssistantDeleting(voiced)
        }
    })

    test('T4.7c (G, evidence: mutants): a switch to Utility keeps the binding of an assistant that could not start Hybrid', () => {
        const plain = makeAssistant('p3')
        utilityConversation.mode = 'hybrid'
        bindState(plain)

        expect(setUtilityMode('utility')).toBe(true)

        expect(getUtilityAssistant()).toBe(plain)
        expect(utilityConversation.mode).toBe('utility')
    })

    test('T4.8 (G): a locked conversation refuses the switch and nothing changes', async () => {
        const id = makeAssistant('p1')
        bindState(id)
        await sendUtility('p1', 'hello')

        expect(setUtilityMode('hybrid')).toBe(false)

        expect(utilityConversation.mode).toBe('utility')
        expect(getUtilityAssistant()).toBe(id)
    })
})

describe('T4.25: Compact now on a bound Utility chat', () => {
    async function twoExchanges(): Promise<void> {
        await sendUtility('p1', `first ${'x'.repeat(198)}`)
        await sendUtility('p1', `second ${'y'.repeat(198)}`)
        h.request.mockClear()
        h.suppress.mockClear()
    }

    test('(R) it reaches no interceptor and its summary runs on the assistant preset model', async () => {
        const id = makeAssistant('p2')
        bindState(id)
        await twoExchanges()

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(summaryCalls()).toHaveLength(1)
        expect(argOf(summaryCalls()[0]).staticModel).toBe('gpt4omini')
        expect(h.suppress).toHaveBeenCalledTimes(1)
    })

    test('control: an unbound Utility chat is intercepted and its summary runs on the selected preset model', async () => {
        await twoExchanges()

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(argOf(summaryCalls()[0]).staticModel).toBe('gpt4o')
        expect(h.suppress).not.toHaveBeenCalled()
    })
})

describe('T4.23 and T4.26: the run of a bound Utility chat', () => {
    test('T4.23 (R): a bound Utility send registers for interceptor suppression; an unbound one does not (T4.24, G)', async () => {
        const id = makeAssistant('p2')
        bindState(id)

        await sendUtility('p1', 'bound')
        expect(h.suppress).toHaveBeenCalledTimes(1)

        await newUtilityConversation(async () => true)
        h.suppress.mockClear()
        await sendUtility('p1', 'unbound')
        expect(h.suppress).not.toHaveBeenCalled()
    })

    test('T4.26 (R): the approval-card lines of a bound Utility run name the assistant; an unbound one has no such line', async () => {
        const id = makeAssistant('p2', 'Helper')
        bindState(id)
        await sendUtility('p1', 'bound')
        const bound = argOf(mainCalls()[0]).toolLoop!.conversation!.label()
        expect(bound).toContain(language.utility.askingAssistant('Helper'))

        await newUtilityConversation(async () => true)
        h.request.mockClear()
        await sendUtility('p1', 'unbound')
        const plain = argOf(mainCalls()[0]).toolLoop!.conversation!.label()
        expect(plain.some((line) => line.includes('Helper'))).toBe(false)
    })

    test('T4.28 (G): a bound Utility run takes no folder grants', async () => {
        const id = makeAssistant('p2')
        bindState(id)

        await sendUtility('p1', 'bound')

        expect(h.applyScope).toHaveBeenCalled()
        for (const call of h.applyScope.mock.calls) {
            expect((call[1] as { grants: unknown }).grants).toBeNull()
        }
        expect(argOf(mainCalls()[0]).toolLoop!.grants ?? null).toBeNull()
    })
})
