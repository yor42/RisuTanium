/**
 * Who answers the engine's two questions (the delete-oldest question of a limit and the token-cap question): a test
 * override, else the newest holder in `utilityPromptHost`, else No. The conversation engine, writer, cap model and run
 * registry are real; the model request is a stub and the database is a plain object. NA = new API (red evidence is the
 * mutant that breaks the rule), CG = compatibility guard that also passes on the base.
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
import { newConversationRecord, getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import type { Conversation, Turn } from '../conversations/conversationModel'
import {
    newUtilityConversation, sendUtility, setUtilityPrompts, utilityConversation, type CapPrompt, type DeleteOldestPrompt, type UtilityPrompts,
} from '../utilityConversation.svelte'
import { heldUtilityPrompts, holdUtilityPrompts } from '../utilityPromptHost'

type Db = Record<string, unknown> & { utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
    }
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) }) as Turn

function seedMany(count: number): void {
    db().utilityConversations = Array.from({ length: count }, (_, index) => ({
        id: `c${index}`,
        record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: `c${index}`, at: 1 }), updatedAt: 1000 + index, createdAt: 5000 - index, title: `Title ${index}` },
        turns: [turn('t', 'user', `q${index}`)],
    }))
}

/** A request that reports `spend` tokens through the sink, as a settled attempt does. */
function spends(spend: number): void {
    h.request.mockImplementation(async (arg: { usageSink?: (entry: UsageSinkEntry) => void }) => {
        arg.usageSink?.({ modelKey: 'm', reported: { input: spend, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
        return { type: 'success', result: 'reply' }
    })
}

function holder(answer: boolean): UtilityPrompts & { cap: ReturnType<typeof vi.fn>, remove: ReturnType<typeof vi.fn> } {
    const cap = vi.fn(async (_info: CapPrompt) => answer)
    const remove = vi.fn(async (_info: DeleteOldestPrompt) => answer)
    return { confirmCap: cap, confirmDeleteOldest: remove, cap, remove }
}

const releases: Array<() => void> = []
function hold(prompts: UtilityPrompts): () => void {
    const release = holdUtilityPrompts(prompts)
    releases.push(release)
    return release
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    saveNow.mockReset()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(null)
    await newUtilityConversation(async () => true)
    spends(0)
})

afterEach(() => {
    for (const release of releases.splice(0)) release()
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

describe('the registry', () => {
    test('E4 NA: the newest hold answers, a release removes only its own entry, and a second release is a no-op', () => {
        expect(heldUtilityPrompts()).toBeNull()
        const a = holder(true)
        const b = holder(false)
        const releaseA = hold(a)
        const releaseB = hold(b)
        expect(heldUtilityPrompts()).toBe(b)

        releaseA()
        expect(heldUtilityPrompts()).toBe(b)
        releaseA()
        expect(heldUtilityPrompts()).toBe(b)

        releaseB()
        expect(heldUtilityPrompts()).toBeNull()
        releaseB()
        expect(heldUtilityPrompts()).toBeNull()
    })

    test('E4 NA: releasing the older entry after the newer one keeps the newer answering', () => {
        const a = holder(true)
        const b = holder(true)
        const releaseA = hold(a)
        hold(b)
        releaseA()
        expect(heldUtilityPrompts()).toBe(b)
    })
})

describe('the engine and the holders', () => {
    test('E0 CG: with no override and no holder the cap question and the delete-oldest question are answered No', async () => {
        spends(600_000)
        await sendUtility('p1', 'first')
        expect(await sendUtility('p1', 'second')).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(h.request).toHaveBeenCalledTimes(1)

        await newUtilityConversation(async () => true)
        spends(0)
        seedMany(200)
        const result = await sendUtility('p1', 'third')
        expect(result).toEqual({ status: 'sent', saved: false, notice: 'declined' })
        expect(db().utilityConversations).toHaveLength(200)
        expect(getSavedConversation('c0')).toBeDefined()
    })

    test('E1 NA: a holder is asked the cap question; Yes continues, No refuses', async () => {
        const yes = holder(true)
        hold(yes)
        spends(600_000)
        await sendUtility('p1', 'first')

        expect((await sendUtility('p1', 'second')).status).toBe('sent')
        expect(yes.cap).toHaveBeenCalledTimes(1)
        expect(yes.cap.mock.calls[0][0]).toMatchObject({ phase: 'pre-send', limit: 500_000 })

        await newUtilityConversation(async () => true)
        const no = holder(false)
        hold(no)
        spends(600_000)
        await sendUtility('p1', 'first')
        expect(await sendUtility('p1', 'second')).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(no.cap).toHaveBeenCalledTimes(1)
    })

    test('E2 NA: a holder is asked the delete-oldest question; No keeps every saved conversation, Yes deletes the oldest', async () => {
        const no = holder(false)
        const releaseNo = hold(no)
        seedMany(200)
        expect(await sendUtility('p1', 'first')).toEqual({ status: 'sent', saved: false, notice: 'declined' })
        expect(no.remove).toHaveBeenCalledTimes(1)
        expect(db().utilityConversations).toHaveLength(200)
        expect(getSavedConversation('c0')).toBeDefined()
        releaseNo()

        const yes = holder(true)
        hold(yes)
        expect(await sendUtility('p1', 'second')).toEqual({ status: 'sent', saved: true })
        expect(yes.remove).toHaveBeenCalledTimes(1)
        expect(getSavedConversation('c0')).toBeUndefined()
    })

    test('E3 NA: the override wins over a holder', async () => {
        const held = holder(true)
        hold(held)
        const override = holder(false)
        setUtilityPrompts(override)
        spends(600_000)
        await sendUtility('p1', 'first')

        expect(await sendUtility('p1', 'second')).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(override.cap).toHaveBeenCalledTimes(1)
        expect(held.cap).not.toHaveBeenCalled()

        setUtilityPrompts(null)
        await newUtilityConversation(async () => true)
        spends(600_000)
        await sendUtility('p1', 'third')
        expect((await sendUtility('p1', 'fourth')).status).toBe('sent')
        expect(held.cap).toHaveBeenCalledTimes(1)
    })
})
