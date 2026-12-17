// @vitest-environment jsdom

/**
 * A2: the leftovers of the assistant data and lifecycle. F3 (Compact now runs on the bound assistant's preset) and F7 (a
 * delete removes every entry that carries the id) are regression reproducers against the A1 base; the retry of a delete over
 * idempotent steps and the settle of a stopped run (F4) pin behavior that already holds. Harness as in
 * `assistantDelete.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: vi.fn(),
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: vi.fn(() => undefined),
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { assistantAcceptsWork, findAssistant } from '../assistants/assistantModel'
import {
    deleteAssistant, registerAssistantDeleteStep, resetAssistantDeleteSteps, type AssistantDeleteInfo, type AssistantDeleteStep,
} from '../assistants/assistantLifecycle'
import { createAssistant, setDefaultAssistant } from '../assistants/assistantStore'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    compactUtilityNow, getUtilityCompaction, getUtilityReadOnly, newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, utilityConversation, utilitySelection,
    type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { language } from 'src/lang'

type Db = Record<string, unknown> & { utilityAssistants?: Array<Record<string, unknown>>, taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const log: string[] = []

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

beforeEach(async () => {
    log.length = 0
    resetAssistantDeleteSteps()
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' },
            { id: 'p2', name: 'Other', instructions: 'Other.', model: 'gpt4omini' },
        ],
    }
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    resetAssistantDeleteSteps()
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

function make(name?: string, presetId = 'p1'): string {
    const made = createAssistant({ presetId, name })
    return (made as { id: string }).id
}

const yes = async (_info: AssistantDeleteInfo): Promise<boolean> => true
const isSummary = (call: unknown[]) => (call[0] as { formated: Array<{ content: string }> }).formated[0]?.content.startsWith('Summarize the conversation') === true

/** Two exchanges in the open conversation (four turns), which is what Compact now needs. */
async function twoExchanges(): Promise<void> {
    for (const text of ['one', 'two']) {
        expect((await sendUtility('p1', text)).status).toBe('sent')
    }
    h.request.mockClear()
}

describe('F3: Compact now on a bound conversation', () => {
    test('runs on the assistant preset, not the screen choice, and the screen state follows it', async () => {
        const id = make('Helper', 'p2')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        utilitySelection.presetId = 'p1'
        await twoExchanges()
        h.request.mockImplementation(async () => ({ type: 'success', result: 'SUMMARY' }))

        expect(getUtilityCompaction().canCompactNow).toBe(true)
        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(h.request.mock.calls.filter(isSummary)).toHaveLength(1)
        expect(utilityConversation.compaction?.modelKey).toBe('gpt4omini')
    })

    test('an unbound Hybrid conversation still uses the argument preset', async () => {
        utilityConversation.mode = 'hybrid'
        utilitySelection.presetId = 'p1'
        await twoExchanges()

        expect(await compactUtilityNow('p1')).toBe('stored')
        expect(utilityConversation.compaction?.modelKey).toBe('gpt4o')
    })

    test('an assistant whose preset is gone refuses, as a send does', async () => {
        const id = make('Helper', 'p2')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        await twoExchanges()
        db().taskPresets = db().taskPresets.filter((preset) => preset.id !== 'p2')

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'no-preset' })
        expect(await compactUtilityNow('p1')).toBe('refused')
        expect(h.request.mock.calls.filter(isSummary)).toHaveLength(0)
    })

    test('an orphaned bound conversation reports read-only, not a missing preset', async () => {
        const id = make('Helper')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        await twoExchanges()
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'read-only' })
    })

    test('an assistant that is being deleted refuses', async () => {
        const id = make('Helper')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        await twoExchanges()
        let during: string | null = null
        registerAssistantDeleteStep({
            key: 'grants', order: 100, describe: () => null, invalidate: () => {},
            remove: async () => { during = await compactUtilityNow('p1') },
        })

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(during).toBe('refused')
    })
})

describe('F7: duplicate ids in a corrupt list', () => {
    test('deleting removes every entry that carries the id, so a repeat never takes the identity over', async () => {
        const id = make('First')
        const other = make('Other')
        db().utilityAssistants = [
            ...db().utilityAssistants!,
            { v: 1, id, presetId: 'p2', name: 'Repeat' },
            { v: 2, id, presetId: 'p2', extra: { nested: true } },
        ]
        setDefaultAssistant(id)
        expect(findAssistant(id)?.name).toBe('First')

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(findAssistant(id)).toBeUndefined()
        expect(assistantAcceptsWork(id)).toBe(false)
        expect(db().utilityAssistants!.map((entry) => entry.id)).toEqual([other])
        expect(db().defaultUtilityAssistantId).toBeUndefined()
    })

    test('an entry of another id, readable or not, is kept as stored', async () => {
        const id = make('First')
        const stranger = { v: 9, id: 'x-future', payload: { keep: [1, 2] } }
        const junk = 'not a record'
        db().utilityAssistants = [stranger, ...db().utilityAssistants!, junk as unknown as Record<string, unknown>]

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(db().utilityAssistants).toEqual([stranger, junk])
    })
})

describe('registry: steps register at init and invalidate is idempotent', () => {
    test('a delete retried after a failed remove invalidates again and removes once, and the retry succeeds', async () => {
        const id = make('Helper')
        let invalidations = 0
        let removes = 0
        let failing = true
        registerAssistantDeleteStep({
            key: 'grants', order: 100, describe: () => null,
            invalidate: () => { invalidations++ },
            remove: () => { removes++ },
        })
        registerAssistantDeleteStep({
            key: 'memory', order: 200, describe: () => null,
            invalidate: () => {},
            remove: () => { if (failing) { throw new Error('memory store failed') } },
        })
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})

        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'failed', failed: 'memory' })
        quiet.mockRestore()
        expect(invalidations).toBe(1)
        expect(findAssistant(id)).toBeDefined()

        failing = false
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(invalidations).toBe(2)
        expect(removes).toBe(2)
        expect(findAssistant(id)).toBeUndefined()
    })

    test('a step registered after a delete ran sees no earlier delete (the registry is in memory only)', async () => {
        const first = make('One')
        expect(await deleteAssistant(first, yes)).toEqual({ ok: true })
        const seen: string[] = []
        registerAssistantDeleteStep({ key: 'late', order: 300, describe: () => null, invalidate: (target) => { seen.push(target) }, remove: () => {} })
        const second = make('Two')

        expect(await deleteAssistant(second, yes)).toEqual({ ok: true })

        expect(seen).toEqual([second])
    })
})

describe('F4: the settle of a stopped run', () => {
    test('the stopped reply is still stored in its conversation, which keeps its binding, and nothing is written under the assistant', async () => {
        const id = make('Helper')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        h.request.mockImplementation((_arg: unknown, _kind: string, signal: AbortSignal) => new Promise((resolve) => {
            signal.addEventListener('abort', () => resolve({ type: 'success', result: 'partial' }))
        }))
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        const conversationId = utilityConversation.conversationId

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        await sending

        const saved = getSavedConversation(conversationId)!
        expect(saved.record.assistantId).toBe(id)
        expect(saved.turns.map((turn) => turn.role)).toEqual(['user', 'assistant'])
        expect(saved.turns[1].state).toBe('stopped')
        expect(db().utilityAssistants).toEqual([])
        expect(findAssistant(id)).toBeUndefined()
        expect(getUtilityReadOnly()).toBe('assistant')
    })
})
