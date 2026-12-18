/**
 * Who answers the engine's two questions (the delete-oldest question of a limit and the token-cap question): a test
 * override, else the newest holder in `utilityPromptHost`, else the question parks until a holder answers or its run
 * stops (never an automatic Yes). The conversation engine, writer, cap model and run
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
import { abortConversationRuns } from '../utilityRuns.svelte'
import { PARKING_PROMPTS, parkedCount, resetParkedQuestions } from '../utilityParkedQuestions.svelte'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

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
    resetParkedQuestions()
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

/** A holder whose answers are released by the test, so a dialog can stay open while another holder is pushed. */
function deferredHolder(): UtilityPrompts & { asked: string[], answers: Array<(yes: boolean) => void> } {
    const asked: string[] = []
    const answers: Array<(yes: boolean) => void> = []
    const ask = (label: string) => new Promise<boolean>((resolve) => { asked.push(label); answers.push(resolve) })
    return {
        asked,
        answers,
        confirmCap: (info) => ask(`cap:${info.phase}`),
        confirmDeleteOldest: (info) => ask(`delete:${info.title}`),
    }
}

describe('parked questions', () => {
    test('W-T4: Stop on a parked in-run cap resolves No, empties the list and never asks a holder', async () => {
        h.request.mockImplementation(async (arg: { toolLoop?: { budget?: () => Promise<'go' | 'stop'> }, usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void }) => {
            arg.usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            await arg.toolLoop!.budget!()
            return { type: 'success', result: 'partial' }
        })
        const run = sendUtility('p1', 'go')
        await tick()
        expect(parkedCount()).toBe(1)

        expect(abortConversationRuns(utilityConversation.conversationId)).toBe(1)
        await run
        expect(parkedCount()).toBe(0)

        const later = holder(true)
        hold(later)
        await tick()
        expect(later.cap).not.toHaveBeenCalled()
        expect(utilityConversation.runId).toBeNull()
    })

    test('W-T5: a dismissed dialog answers No, whether it resolves false or fails; only a confirm returning true is Yes', async () => {
        spends(600_000)
        await sendUtility('p1', 'first')
        const second = sendUtility('p1', 'second')
        await tick()
        const release = hold({ confirmCap: async () => { throw new Error('dialog dismissed') }, confirmDeleteOldest: async () => false })
        expect(await second).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(h.request).toHaveBeenCalledTimes(1)
        release()

        const dismissed = PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
        const declined = PARKING_PROMPTS.confirmDeleteOldest({ reason: 'count', title: 'Old', updatedAt: 1, remove: 1 })
        // A dismissed dialog may also deliver no value at all; only a literal true is Yes.
        hold({ confirmCap: async () => { throw new Error('dialog dismissed') }, confirmDeleteOldest: async () => undefined as never })
        expect(await dismissed).toBe(false)
        expect(await declined).toBe(false)
        expect(parkedCount()).toBe(0)
    })

    test('W-T7a: parked entries are asked oldest first and one at a time, by the newest holder', async () => {
        const first = PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
        const second = PARKING_PROMPTS.confirmDeleteOldest({ reason: 'count', title: 'Old', updatedAt: 1, remove: 1 })
        expect(parkedCount()).toBe(2)

        const older = deferredHolder()
        const newer = deferredHolder()
        hold(older)
        hold(newer)
        await tick()
        // `older` was the newest holder when it was pushed, so it opened the first dialog; `newer` is asked the rest.
        expect(older.asked).toEqual(['cap:pre-send'])
        expect(newer.asked).toEqual([])
        older.answers[0](true)
        expect(await first).toBe(true)
        await tick()
        expect(newer.asked).toEqual(['delete:Old'])
        expect(older.asked).toHaveLength(1)
        newer.answers[0](false)
        expect(await second).toBe(false)
        expect(parkedCount()).toBe(0)
    })

    test('W-T7b: a holder pushed while a dialog is open does not re-ask that entry, which its answer still resolves', async () => {
        const entry = PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
        const a = deferredHolder()
        hold(a)
        await tick()
        expect(a.asked).toEqual(['cap:pre-send'])
        const b = deferredHolder()
        hold(b)
        await tick()
        expect(b.asked).toEqual([])
        expect(parkedCount()).toBe(1)

        a.answers[0](true)
        expect(await entry).toBe(true)
        expect(parkedCount()).toBe(0)
        expect(b.asked).toEqual([])
    })

    test('W-T7d: an entry left when its holder is released stays parked for the next holder', async () => {
        const first = PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })
        const second = PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 2, limit: 2 })
        const a = deferredHolder()
        const releaseA = hold(a)
        await tick()
        releaseA()
        a.answers[0](false)
        expect(await first).toBe(false)
        await tick()
        expect(parkedCount()).toBe(1)
        expect(a.asked).toHaveLength(1)

        const b = holder(true)
        hold(b)
        expect(await second).toBe(true)
        expect(parkedCount()).toBe(0)
    })

    test('W-T7e: an entry whose run was already stopped is never parked', async () => {
        const controller = new AbortController()
        controller.abort()
        expect(await PARKING_PROMPTS.confirmCap({ phase: 'in-run', used: 1, limit: 1, signal: controller.signal })).toBe(false)
        expect(parkedCount()).toBe(0)
    })

    test('W-T13: an override still wins over parking, and a partial override answers the missing question No', async () => {
        setUtilityPrompts({ confirmCap: async () => true })
        spends(600_000)
        await sendUtility('p1', 'first')
        expect((await sendUtility('p1', 'second')).status).toBe('sent')
        await newUtilityConversation(async () => true)
        spends(0)
        seedMany(200)
        expect(await sendUtility('p1', 'third')).toEqual({ status: 'sent', saved: false, notice: 'declined' })
        expect(parkedCount()).toBe(0)
    })
})

describe('the engine and the holders', () => {
    test('W-T3 (R): a pre-send cap question with no holder waits; the later holder answers it, and No refuses only then', async () => {
        spends(600_000)
        await sendUtility('p1', 'first')
        let settled = false
        const second = sendUtility('p1', 'second').then((result) => { settled = true; return result })
        await tick()
        expect(settled).toBe(false)
        expect(parkedCount()).toBe(1)
        expect(h.request).toHaveBeenCalledTimes(1)

        const no = holder(false)
        hold(no)
        expect(await second).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(no.cap).toHaveBeenCalledTimes(1)
        expect(parkedCount()).toBe(0)
        expect(h.request).toHaveBeenCalledTimes(1)
    })

    test('W-T1 (R): an in-run cap question with no holder keeps the run live; a later holder is asked once and Yes continues', async () => {
        const seen: Array<'go' | 'stop'> = []
        h.request.mockImplementation(async (arg: { toolLoop?: { budget?: () => Promise<'go' | 'stop'> }, usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void }) => {
            arg.usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            seen.push(await arg.toolLoop!.budget!())
            return { type: 'success', result: 'done' }
        })
        let settled = false
        const run = sendUtility('p1', 'go').then((result) => { settled = true; return result })
        await tick()
        expect(settled).toBe(false)
        expect(seen).toEqual([])
        expect(parkedCount()).toBe(1)
        expect(utilityConversation.runId).not.toBeNull()

        const yes = holder(true)
        hold(yes)
        expect((await run).status).toBe('sent')
        expect(seen).toEqual(['go'])
        expect(yes.cap).toHaveBeenCalledTimes(1)
        expect(yes.cap.mock.calls[0][0]).toMatchObject({ phase: 'in-run', limit: 500_000 })
        expect(parkedCount()).toBe(0)
    })

    test('W-T2 (R): delete-oldest with no holder waits; a later Yes deletes exactly the ids fixed at park time', async () => {
        seedMany(200)
        let settled = false
        const send = sendUtility('p1', 'first').then((result) => { settled = true; return result })
        await tick()
        expect(settled).toBe(false)
        expect(parkedCount()).toBe(1)
        expect(db().utilityConversations).toHaveLength(200)

        const yes = holder(true)
        hold(yes)
        expect(await send).toEqual({ status: 'sent', saved: true })
        expect(yes.remove).toHaveBeenCalledTimes(1)
        expect(getSavedConversation('c0')).toBeUndefined()
        expect(getSavedConversation('c1')).toBeDefined()
        expect(parkedCount()).toBe(0)
    })

    test('W-T2b: a declined delete-oldest keeps every saved conversation', async () => {
        seedMany(200)
        const send = sendUtility('p1', 'first')
        await tick()
        hold(holder(false))
        expect(await send).toEqual({ status: 'sent', saved: false, notice: 'declined' })
        expect(db().utilityConversations).toHaveLength(200)
    })

    test('W-T6a (R): a Yes to a delete-oldest question after the conversation switched is stale and deletes nothing', async () => {
        seedMany(200)
        const send = sendUtility('p1', 'first')
        await tick()
        expect(parkedCount()).toBe(1)
        expect(utilityConversation.preparing).toBe(true)
        expect(await newUtilityConversation(async () => true)).toBe(true)
        const yes = holder(true)
        hold(yes)
        expect(await send).toMatchObject({ status: 'refused', reason: 'stale' })
        expect(yes.remove).toHaveBeenCalledTimes(1)
        expect(getSavedConversation('c0')).toBeDefined()
        expect(db().utilityConversations).toHaveLength(200)
    })

    test('W-T6b (R): a Yes to a pre-send cap question after the conversation switched is stale and sends no request', async () => {
        spends(600_000)
        await sendUtility('p1', 'first')
        const second = sendUtility('p1', 'second')
        await tick()
        expect(parkedCount()).toBe(1)
        await newUtilityConversation(async () => true)
        const capAfterSwitch = JSON.stringify(utilityConversation.cap)
        hold(holder(true))
        expect(await second).toMatchObject({ status: 'refused', reason: 'stale' })
        expect(h.request).toHaveBeenCalledTimes(1)
        // A stale Yes must not raise the allowance of the conversation the user switched to.
        expect(JSON.stringify(utilityConversation.cap)).toBe(capAfterSwitch)
    })

    test('W-T6c (R): a stop of the run while its in-run cap question waits answers No, and a Yes pressed afterwards cannot revive it', async () => {
        const seen: Array<'go' | 'stop'> = []
        h.request.mockImplementation(async (arg: { toolLoop?: { budget?: () => Promise<'go' | 'stop'> }, usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void }) => {
            arg.usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            seen.push(await arg.toolLoop!.budget!())
            return { type: 'success', result: 'done' }
        })
        const run = sendUtility('p1', 'go')
        await tick()
        expect(parkedCount()).toBe(1)
        let pressYes: (answer: boolean) => void = () => {}
        hold({
            confirmCap: (info) => new Promise<boolean>((resolve) => {
                pressYes = resolve
                info.signal?.addEventListener('abort', () => resolve(false), { once: true })
            }),
            confirmDeleteOldest: async () => false,
        })
        await tick()
        abortConversationRuns(utilityConversation.conversationId)
        await run
        pressYes(true)
        expect(seen).toEqual(['stop'])
        expect(parkedCount()).toBe(0)
    })

    test('W-T6d (R): a Yes to a delete-oldest question deletes the conversations counted when it parked, not ones recomputed at the answer', async () => {
        seedMany(200)
        const send = sendUtility('p1', 'first')
        await tick()
        expect(parkedCount()).toBe(1)
        db().utilityConversations!.find((c) => c.id === 'c0')!.record.updatedAt = 999_999
        hold(holder(true))
        expect(await send).toEqual({ status: 'sent', saved: true })
        expect(getSavedConversation('c0')).toBeUndefined()
        expect(getSavedConversation('c1')).toBeDefined()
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
