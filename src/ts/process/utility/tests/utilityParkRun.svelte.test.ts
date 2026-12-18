// @vitest-environment jsdom

/**
 * A Utility or Hybrid run on a page that cannot save (#2235). (R) = regression reproducer for the rule it names, (G) =
 * compatibility guard. REAL: the conversation engine, the conversation writer, the run registry, the cap model and the real
 * tool audit over an in-memory byte store. MOCKED: the model request, the save loop's two state readers (`h.parked`,
 * `h.stopped`), `DBState` (a plain object), the save request and the prompts.
 * Expected texts are literals on purpose; the copy rows compare them with the locale.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    store: null as ByteStore | null,
    parked: false,
    stopped: false,
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/store2/saveLoop')>()),
    isSaveLoopParked: () => h.parked,
    isSaveLoopStopped: () => h.stopped,
}))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alertPrompts')>()), queueNotice: () => { } }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))

import { language } from 'src/lang'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { flushAudit, listAudit, resetToolAuditForTests } from '../../mcp/toolAudit'
import { resetToolGrantsForTests } from '../../mcp/toolGrants'
import { capResult, type ToolLoopState } from '../../request/toolLoop'
import type { Conversation, Placeholder } from '../conversations/conversationModel'
import { getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    continueUtility, newUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace, utilityConversation, type CapPrompt, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { addHookRule } from '../workspace/workspaceConfig'

type Arg = {
    toolLoop?: ToolLoopState
    usageSink?: (entry: UsageSinkEntry) => void
    usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void
}
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const PARKED = 'This tab cannot save. Copy what you want to keep, then reload.'
const STOPPED = 'This tab has stopped saving. Copy what you want to keep.'
const FAILED = 'This tab can no longer save, so the reply was stopped.'

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
    }
}

const tokens = (input: number) => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 })

function spends(spend: number): void {
    h.request.mockReset()
    h.request.mockImplementation(async (arg: Arg) => {
        arg.usageSink?.({ modelKey: 'm', reported: tokens(spend), estimated: null })
        return { type: 'success', result: 'reply' }
    })
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

let auditStore: MemoryByteStore

beforeEach(async () => {
    h.parked = false
    h.stopped = false
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    auditStore = createMemoryByteStore()
    h.store = auditStore
    resetToolAuditForTests()
    resetToolGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
    spends(0)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const record = () => getSavedConversation(openId())!.record
const lastTurn = () => utilityConversation.turns[utilityConversation.turns.length - 1]
const storedLast = () => getSavedConversation(openId())!.turns.at(-1)!

describe('T2/T9/T13: the entry check', () => {
    test('(R) T2 a parked page refuses Send and Continue before anything is built, sent or written', async () => {
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg) => {
            if (arg.toolLoop) {
                arg.toolLoop.capped = true
            }
            return capResult()
        })
        expect((await sendUtility('p1', 'first')).status).toBe('sent')
        expect(h.request).toHaveBeenCalledTimes(1)
        const before = JSON.stringify(getSavedConversation(openId()))
        h.parked = true

        const sent = await sendUtility('p1', 'second')
        const continued = await continueUtility('p1')

        expect(sent).toEqual({ status: 'refused', reason: 'page-parked', message: PARKED })
        expect(continued).toEqual({ status: 'refused', reason: 'page-parked', message: PARKED })
        expect(h.request).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(getSavedConversation(openId()))).toBe(before)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
    })

    test('(R) T3 a refused send leaves no hook audit entry: the check comes before the before-send rules', async () => {
        db().utilityWorkspaces = [{ id: 'w1', name: 'W', createdAt: 1, files: [] }] as never
        setUtilityWorkspace('w1')
        expect(addHookRule('w1', { label: 'No secrets', on: 'before-send', do: 'deny', when: { textContains: ['blocked-word'] }, text: 'Ask me first.' })).toEqual({ ok: true })
        h.parked = true

        const result = await sendUtility('p1', 'has blocked-word')
        await flushAudit()

        expect(result).toMatchObject({ status: 'refused', reason: 'page-parked' })
        expect((await listAudit()).filter((entry) => entry.why === 'hook')).toEqual([])
        expect(h.request).not.toHaveBeenCalled()
    })

    test('(R) T9 a stopped page refuses with the stopped text', async () => {
        h.stopped = true

        expect(await sendUtility('p1', 'hello')).toEqual({ status: 'refused', reason: 'saving-stopped', message: STOPPED })
        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toEqual([])
    })

    test('(R) T13 parked and stopped together: the stopped text wins', async () => {
        h.parked = true
        h.stopped = true

        expect(await sendUtility('p1', 'hello')).toEqual({ status: 'refused', reason: 'saving-stopped', message: STOPPED })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('T8 a park that clears lets the next send run (first and last legs are guards)', async () => {
        expect((await sendUtility('p1', 'one')).status).toBe('sent')
        h.parked = true
        expect((await sendUtility('p1', 'two')).status).toBe('refused')
        expect(h.request).toHaveBeenCalledTimes(1)
        h.parked = false
        expect((await sendUtility('p1', 'two')).status).toBe('sent')
        expect(h.request).toHaveBeenCalledTimes(2)
    })
})

describe('T4/T4b: a park that begins during a pre-send question', () => {
    test('(R) T4 the delete-oldest answer given after the park refuses the send and deletes nothing', async () => {
        ;(db() as Record<string, unknown>).utilityHistoryLimits = { count: 1 }
        db().utilityConversations = [{ id: 'old', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'old', at: 1 }), turns: [] }]
        prompts.confirmDeleteOldest.mockImplementation(async () => {
            h.parked = true
            return true
        })

        const result = await sendUtility('p1', 'hello')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        expect(result).toMatchObject({ status: 'refused', reason: 'page-parked' })
        expect(h.request).not.toHaveBeenCalled()
        expect((db().utilityConversations as Array<{ id: string }>).map((item) => item.id)).toEqual(['old'])
    })

    test('(R) T4b the pre-send cap answer given after the park writes no cap and sends nothing', async () => {
        spends(600_000)
        await sendUtility('p1', 'first')
        const capBefore = JSON.stringify(record().cap ?? null)
        prompts.confirmCap.mockImplementation(async () => {
            h.parked = true
            return true
        })

        const result = await sendUtility('p1', 'second')

        expect(prompts.confirmCap).toHaveBeenCalledTimes(1)
        expect(result).toMatchObject({ status: 'refused', reason: 'page-parked' })
        expect(JSON.stringify(record().cap ?? null)).toBe(capBefore)
        expect(h.request).toHaveBeenCalledTimes(1)
    })
})

describe('T7: a page that cannot save during a live run', () => {
    /** A streamed reply: one chunk, then, on the next pull, `onPull` runs and asks the run's budget. */
    function streamsThenAsks(onPull: () => void, seen: { verdict: string | null, signal: AbortSignal | null }): void {
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg, _kind: string, signal: AbortSignal) => {
            seen.signal = signal
            let pulls = 0
            const result = new ReadableStream<Record<string, string>>({
                async pull(controller) {
                    pulls += 1
                    if (pulls === 1) {
                        controller.enqueue({ x: 'partial reply' })
                        return
                    }
                    onPull()
                    seen.verdict = await arg.toolLoop!.budget!()
                    try {
                        controller.close()
                    }
                    catch {
                        // The run's abort already cancelled the stream.
                    }
                },
            })
            return { type: 'streaming', result }
        })
    }

    test('(R) T7 a park ends the run: the budget answers stop, the run is aborted, the turn fails with its own text and keeps the reply so far', async () => {
        const seen = { verdict: null as string | null, signal: null as AbortSignal | null }
        streamsThenAsks(() => { h.parked = true }, seen)

        await sendUtility('p1', 'hello')

        expect(seen.verdict).toBe('stop')
        expect(seen.signal?.aborted).toBe(true)
        expect(lastTurn()).toMatchObject({ state: 'failed', error: FAILED, content: 'partial reply' })
        expect(storedLast()).toMatchObject({ state: 'failed', error: FAILED, content: 'partial reply' })
    })

    test('(R) T7b a stop of saving ends the run the same way', async () => {
        const seen = { verdict: null as string | null, signal: null as AbortSignal | null }
        streamsThenAsks(() => { h.stopped = true }, seen)

        await sendUtility('p1', 'hello')

        expect(seen.verdict).toBe('stop')
        expect(seen.signal?.aborted).toBe(true)
        expect(lastTurn()).toMatchObject({ state: 'failed', error: FAILED, content: 'partial reply' })
    })

    test('(R) a run the user already stopped stays stopped when the dispatch gate then finds the page parked', async () => {
        const { stopUtility } = await import('../utilityConversation.svelte')
        let verdict: string | null = null
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg) => {
            stopUtility()
            h.parked = true
            verdict = arg.toolLoop!.dispatchGate!()
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(verdict).toBe('stop')
        expect(lastTurn()).toMatchObject({ state: 'stopped' })
    })

    test('(R) T7e the dispatch gate on a page that cannot save answers stop, ends the run and fails the turn', async () => {
        let verdict: string | null = null
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg) => {
            verdict = arg.toolLoop!.dispatchGate!()
            h.parked = true
            verdict += arg.toolLoop!.dispatchGate!()
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(verdict).toBe('gostop')
        expect(lastTurn()).toMatchObject({ state: 'failed', error: FAILED })
    })
    test('(R) T7c a Continue answered after the park writes no cap and the run fails', async () => {
        spends(600_000)
        await sendUtility('p1', 'first')
        prompts.confirmCap.mockResolvedValueOnce(true)
        let verdict: string | null = null
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg) => {
            // The pre-send question moved the allowance to 1_100_000; this much more reported spend reaches it again.
            arg.usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            prompts.confirmCap.mockImplementationOnce(async () => {
                h.parked = true
                return true
            })
            verdict = await arg.toolLoop!.budget!()
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'second')

        expect(prompts.confirmCap).toHaveBeenCalledTimes(2)
        expect(prompts.confirmCap.mock.calls[1][0]).toMatchObject({ phase: 'in-run' })
        expect(verdict).toBe('stop')
        expect(record().cap).toEqual({ allowance: 1_100_000 })
        expect(lastTurn()).toMatchObject({ state: 'failed', error: FAILED })
    })
})

describe('T15: the copy', () => {
    test('the three texts differ, only the parked refusal advises a reload, and they read as the literals', () => {
        const { refusalCannotSave, refusalSavingStopped, failureCannotSave } = language.utility
        expect(new Set([refusalCannotSave, refusalSavingStopped, failureCannotSave]).size).toBe(3)
        expect(refusalCannotSave).toBe(PARKED)
        expect(refusalSavingStopped).toBe(STOPPED)
        expect(failureCannotSave).toBe(FAILED)
        expect(refusalCannotSave).toMatch(/reload/i)
        expect(refusalSavingStopped).not.toMatch(/reload/i)
        expect(failureCannotSave).not.toMatch(/reload/i)
    })
})
