// @vitest-environment jsdom

/**
 * The open conversation while a run of another owner (a scheduled run) holds it, and the reload that follows it. (R) =
 * regression reproducer: it fails on the engine without the entry and stale busy checks. REAL: the conversation engine and
 * writer and the run registry. MOCKED: the model request, `DBState` (a plain object), the save request and the prompts.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import type { Conversation } from '../conversations/conversationModel'
import { appendUserTurn, getSavedConversation, resetConversationWriter, setConversationHooks, settleAssistantTurn } from '../conversations/conversationStore'
import {
    compactUtilityNow, continueUtility, newUtilityConversation, promptTurnsAfter, reloadOpenConversation, sendUtility, setUtilityPrompts, utilityConversation,
    type CapPrompt, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { startUtilityRun } from '../utilityRuns.svelte'

type Arg = { usageSink?: (entry: UsageSinkEntry) => void }
type Db = Record<string, unknown> & { utilityConversations?: Conversation[] }

function seedDb(): void {
    ;(DBState as unknown as { db: Db }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
    }
}

/** A request that reports `spend` tokens through the sink, as a settled attempt does. */
function spends(spend: number): void {
    h.request.mockImplementation(async (arg: Arg) => {
        arg.usageSink?.({ modelKey: 'm', reported: { input: spend, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
        return { type: 'success', result: 'reply' }
    })
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

beforeEach(async () => {
    h.request.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
    spends(0)
})

afterEach(() => {
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const storedTurns = () => getSavedConversation(openId())!.turns

/** A conversation at its cap: the next send asks `confirmCap` unless something refuses it first. */
async function overCap(): Promise<void> {
    spends(600_000)
    expect((await sendUtility('p1', 'first')).status).toBe('sent')
    h.request.mockClear()
}

describe('R1-R3: a run of another owner holds the open conversation', () => {
    test('(R) R1: a send while a foreign run is live is refused busy before anything is asked or written', async () => {
        await overCap()
        const turns = storedTurns().length
        const foreign = startUtilityRun(openId())
        expect(foreign).not.toBeNull()

        const result = await sendUtility('p1', 'second')

        expect(result).toEqual({ status: 'refused', reason: 'busy', message: '' })
        expect(prompts.confirmCap).not.toHaveBeenCalled()
        expect(h.request).not.toHaveBeenCalled()
        expect(storedTurns()).toHaveLength(turns)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(utilityConversation.preparing).toBe(false)
        foreign?.end()
    })

    test('(R) R2: Continue while a foreign run is live is refused busy and changes nothing', async () => {
        await overCap()
        utilityConversation.turns[1].state = 'failed'
        utilityConversation.turns[1].capped = 'rounds'
        const turns = storedTurns().length
        const foreign = startUtilityRun(openId())

        const result = await continueUtility('p1')

        expect(result).toEqual({ status: 'refused', reason: 'busy', message: '' })
        expect(prompts.confirmCap).not.toHaveBeenCalled()
        expect(h.request).not.toHaveBeenCalled()
        expect(storedTurns()).toHaveLength(turns)
        expect(utilityConversation.turns).toHaveLength(2)
        foreign?.end()
    })

    test('(R) R3: a run that goes live while the cap question is open refuses the send busy, with no turn appended', async () => {
        await overCap()
        const turns = storedTurns().length
        let answer!: (keepGoing: boolean) => void
        prompts.confirmCap.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))

        const pending = sendUtility('p1', 'second')
        await vi.waitFor(() => expect(prompts.confirmCap).toHaveBeenCalledTimes(1))
        expect(utilityConversation.preparing).toBe(true)
        const foreign = startUtilityRun(openId())
        expect(foreign).not.toBeNull()
        answer(true)

        expect(await pending).toEqual({ status: 'refused', reason: 'busy', message: '' })
        expect(h.request).not.toHaveBeenCalled()
        expect(storedTurns()).toHaveLength(turns)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(utilityConversation.preparing).toBe(false)
        foreign?.end()
    })

    test('with no foreign run the same sends are not refused busy (the entry check reads only a live run)', async () => {
        spends(1)
        expect((await sendUtility('p1', 'one')).status).toBe('sent')
        expect((await sendUtility('p1', 'two')).status).toBe('sent')
        const foreign = startUtilityRun(openId())
        foreign?.end()
        expect((await sendUtility('p1', 'three')).status).toBe('sent')
    })

    test('T16: Compact now with a foreign run live refuses before any write; the same call without it gets past the run check', async () => {
        spends(1)
        for (const text of ['a', 'b', 'c']) {
            await sendUtility('p1', text)
        }
        h.request.mockClear()
        const before = JSON.stringify(getSavedConversation(openId()))
        const foreign = startUtilityRun(openId())

        expect(await compactUtilityNow('p1')).toBe('refused')
        expect(h.request).not.toHaveBeenCalled()
        expect(JSON.stringify(getSavedConversation(openId()))).toBe(before)

        foreign?.end()
        expect(await compactUtilityNow('p1')).not.toBe('refused')
        expect(h.request).toHaveBeenCalled()
    })
})

describe('reloadOpenConversation', () => {
    async function openWithOneExchange(): Promise<string> {
        spends(1)
        await sendUtility('p1', 'hello')
        return openId()
    }

    /** What a scheduled run writes: a user turn and its settled reply, straight through the conversation writer. */
    function foreignExchange(id: string, text: string): void {
        expect(appendUserTurn(id, { id: `fu-${text}`, role: 'user', content: text, at: 10, sched: { id: 'r1', slot: 'S' } }, null).ok).toBe(true)
        expect(settleAssistantTurn(id, { id: `fa-${text}`, role: 'assistant', content: `re ${text}`, at: 11, state: 'done' }, 100_000).ok).toBe(true)
    }

    test('an idle open target takes the stored turns, their identities and steps cleared; the mirror equals storage', async () => {
        const id = await openWithOneExchange()
        utilityConversation.steps.push({ id: 's' } as never)
        foreignExchange(id, 'x')

        expect(reloadOpenConversation(id)).toBe(true)

        const stored = getSavedConversation(id)!.turns
        expect(utilityConversation.turns.map((turn) => [turn.role, turn.content])).toEqual(stored.map((turn) => [turn.role, turn.content]))
        expect(utilityConversation.turnMeta.map((meta) => meta.id)).toEqual(stored.map((turn) => turn.id))
        expect(utilityConversation.steps).toEqual([])
        expect(utilityConversation.createdAt).toBe(getSavedConversation(id)!.record.createdAt)
    })

    test('(R) it changes nothing while a send is preparing or a run of this module is live, for another id and for an unsaved conversation', async () => {
        const id = await openWithOneExchange()
        foreignExchange(id, 'x')
        const shown = JSON.stringify(utilityConversation.turns)

        utilityConversation.preparing = true
        expect(reloadOpenConversation(id)).toBe(false)
        utilityConversation.preparing = false
        utilityConversation.runId = 'utility-run-x'
        expect(reloadOpenConversation(id)).toBe(false)
        utilityConversation.runId = null
        expect(reloadOpenConversation('another')).toBe(false)
        expect(JSON.stringify(utilityConversation.turns)).toBe(shown)

        await newUtilityConversation(async () => true)
        expect(reloadOpenConversation(openId())).toBe(false)
    })

    test('it keeps the rest of the view: the mode, the preset name and the workspace stay', async () => {
        const id = await openWithOneExchange()
        const { mode, presetName, workspaceId } = utilityConversation
        foreignExchange(id, 'x')
        reloadOpenConversation(id)
        expect(utilityConversation).toMatchObject({ mode, presetName, workspaceId })
    })
})

describe('promptTurnsAfter', () => {
    const shown = [
        { role: 'user' as const, content: 'a' },
        { role: 'assistant' as const, content: '' },
        { role: 'user' as const, content: 'b' },
        { role: 'assistant' as const, content: 'c', state: 'failed' as const },
    ]
    const ids = ['1', '2', '3', '4']

    test('all non-empty turns with no compaction point, role and content only', () => {
        expect(promptTurnsAfter(shown, ids, null)).toEqual([{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }])
    })

    test('only the turns after the compaction point', () => {
        expect(promptTurnsAfter(shown, ids, '2')).toEqual([{ role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }])
        expect(promptTurnsAfter(shown, ids, '4')).toEqual([])
    })
})
