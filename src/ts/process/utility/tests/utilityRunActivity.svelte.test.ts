// @vitest-environment jsdom

/**
 * The run activity and status of a Utility or Hybrid run (#2354, MC-13760). DIAG = diagnostic of new behaviour (each case
 * is falsified by a scratch mutant of the seam), CG = compatibility guard.
 * REAL: the conversation engine, the conversation writer, the run registry, the run activity seam, the status function and the
 * `$state` conversation. MOCKED: the model request (a script that calls `toolCallStartOf` and `toolLoop.onUserWait` as
 * `callTool` and the approval do), the tokenizer, `DBState`, the save request and the prompts. Every case asserts the status
 * while the run is live and that `activity` is null once it is over.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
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
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { resetInFlightForTest, takeRunOutcome } from '../../inFlightWork'
import { toolCallStartOf, type ToolLoopState } from '../../request/toolLoop'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { assistantRunStatus } from '../assistants/assistantStatus'
import {
    compactUtilityNow, deleteSavedConversation, newUtilityConversation, openUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace,
    stopUtility, utilityConversation, utilitySelection,
} from '../utilityConversation.svelte'
import { abortAllUtilityRuns } from '../utilityRuns.svelte'

type Arg = {
    formated: Array<{ role: string, content: string }>
    useStreaming: boolean
    usageSink?: (entry: UsageSinkEntry) => void
    toolLoop?: ToolLoopState
}

const saveNow = vi.fn()
const prompts = {
    confirmDeleteOldest: vi.fn(async () => true),
    confirmCap: vi.fn(async () => false),
}

const status = () => assistantRunStatus(utilityConversation)

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
    }
}

function deferred(): { promise: Promise<void>, release: () => void } {
    let release!: () => void
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
}

beforeEach(async () => {
    resetInFlightForTest()
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    saveNow.mockReset()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    utilityConversation.runId = null
    utilityConversation.activity = null
    utilityConversation.preparing = false
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    setUtilityWorkspace(null)
    takeRunOutcome()
})

afterEach(() => {
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    resetInFlightForTest()
})

describe('DIAG: a run reads thinking, working and waiting-approval, and ends with no activity', () => {
    test('a normal run with a tool call and an approval walks the statuses and ends done', async () => {
        const seen: string[] = []
        h.request.mockImplementation(async (arg: Arg) => {
            // The first read gives the deep proxy a source, so a mutation of a kept raw object would be invisible below.
            seen.push(status())
            const endCall = toolCallStartOf(arg.toolLoop)
            seen.push(status())
            const endWait = arg.toolLoop!.onUserWait!()
            seen.push(status())
            endWait()
            seen.push(status())
            endCall()
            seen.push(status())
            return { type: 'success', result: 'reply' }
        })

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        expect(seen).toEqual(['thinking', 'working', 'waiting-approval', 'working', 'thinking'])
        expect(utilityConversation.activity).toBeNull()
        expect(status()).toBe('done')
    })

    test('a failed request ends error with no activity', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            void status()
            toolCallStartOf(arg.toolLoop)
            return { type: 'fail', result: 'boom' }
        })

        await sendUtility('p1', 'hello')

        expect(utilityConversation.activity).toBeNull()
        expect(status()).toBe('error')
    })

    test('stop mid-stream ends with no activity and a call left open does not linger', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            void status()
            toolCallStartOf(arg.toolLoop)
            arg.toolLoop!.onUserWait!()
            stopUtility()
            return { type: 'success', result: 'partial' }
        })

        await sendUtility('p1', 'hello')

        expect(utilityConversation.activity).toBeNull()
        expect(status()).toBe('idle')
    })

    test('abort mid-approval: the wait is left open, the request settles on abort, nothing lingers', async () => {
        const wait = deferred()
        let during = ''
        h.request.mockImplementation(async (arg: Arg) => {
            void status()
            arg.toolLoop!.onUserWait!()
            during = status()
            abortAllUtilityRuns()
            await wait.promise
            return { type: 'success', result: 'partial' }
        })

        const sent = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(during).toBe('waiting-approval'))
        wait.release()
        await sent

        expect(utilityConversation.activity).toBeNull()
        expect(status()).not.toBe('waiting-approval')
    })

    test('a double end of one wait and one call lowers each count once', async () => {
        const during: Array<{ waiting: number, tools: number }> = []
        h.request.mockImplementation(async (arg: Arg) => {
            void status()
            const endCall = toolCallStartOf(arg.toolLoop)
            const endWait = arg.toolLoop!.onUserWait!()
            const second = arg.toolLoop!.onUserWait!()
            endWait(); endWait()
            during.push({ waiting: utilityConversation.activity!.waiting, tools: utilityConversation.activity!.tools })
            second(); endCall(); endCall()
            during.push({ waiting: utilityConversation.activity!.waiting, tools: utilityConversation.activity!.tools })
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect(during).toEqual([{ waiting: 1, tools: 1 }, { waiting: 0, tools: 0 }])
    })
})

describe('DIAG: the cap and delete-oldest questions read waiting-approval', () => {
    test('the pre-send cap question', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: { input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
            return { type: 'success', result: 'reply' }
        })
        await sendUtility('p1', 'first')
        let during = ''
        prompts.confirmCap.mockImplementation(async () => { during = status(); return false })

        const second = await sendUtility('p1', 'second')

        expect(second).toMatchObject({ status: 'refused', reason: 'cap-stopped' })
        expect(during).toBe('waiting-approval')
        expect(utilityConversation.activity).toBeNull()
    })

    test('the pre-send delete-oldest question', async () => {
        await sendUtility('p1', 'first')
        await newUtilityConversation(async () => true)
        ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { count: 1 }
        let during = ''
        prompts.confirmDeleteOldest.mockImplementationOnce(async () => { during = status(); return false })

        await sendUtility('p1', 'second')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        expect(during).toBe('waiting-approval')
        expect(utilityConversation.activity).toBeNull()
    })

    test('the in-run cap question', async () => {
        let during = ''
        prompts.confirmCap.mockImplementation(async () => { during = status(); return false })
        h.request.mockImplementation(async (arg: Arg) => {
            ;(arg as unknown as { usageProgress: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void })
                .usageProgress?.({ input: 600_000, output: 0, cacheRead: 0, cacheWrite: 0 })
            void status()
            await arg.toolLoop!.budget!()
            return { type: 'success', result: 'partial' }
        })

        await sendUtility('p1', 'hello')

        expect(during).toBe('waiting-approval')
        expect(utilityConversation.activity).toBeNull()
    })
})

describe('DIAG: refusals leave no activity', () => {
    test('busy, empty, a missing preset and a throwing preparation', async () => {
        utilityConversation.runId = 'someone-else'
        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'refused', reason: 'busy' })
        utilityConversation.runId = null
        expect(utilityConversation.activity).toBeNull()
        expect(await sendUtility('p1', '   ')).toMatchObject({ status: 'refused', reason: 'empty' })
        expect(utilityConversation.activity).toBeNull()
        expect(await sendUtility('nope', 'hello')).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        expect(utilityConversation.activity).toBeNull()
        ;(DBState as unknown as { db: unknown }).db = {
            get taskPresets(): never {
                throw new Error('preparation failed')
            },
        }
        await expect(sendUtility('p1', 'hello')).rejects.toThrow('preparation failed')
        utilityConversation.preparing = false
        expect(utilityConversation.activity).toBeNull()
    })

    test('a stale send (the conversation changed during preparation) ends the activity', async () => {
        await sendUtility('p1', 'first')
        prompts.confirmCap.mockImplementation(async () => false)
        ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { count: 1 }
        await newUtilityConversation(async () => true)
        prompts.confirmDeleteOldest.mockImplementationOnce(async () => {
            await newUtilityConversation(async () => true)
            return true
        })

        await sendUtility('p1', 'second')

        expect(utilityConversation.activity).toBeNull()
    })
})

describe('DIAG: leaving the open conversation mid-run clears the activity at once', () => {
    async function inApproval(): Promise<{ finish: () => Promise<void>, endLate: () => void }> {
        const hold = deferred()
        const late: Array<() => void> = []
        let waiting = false
        h.request.mockImplementation(async (arg: Arg) => {
            void status()
            late.push(toolCallStartOf(arg.toolLoop))
            late.push(arg.toolLoop!.onUserWait!())
            waiting = true
            await hold.promise
            return { type: 'success', result: 'late' }
        })
        const sent = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(waiting).toBe(true))
        expect(status()).toBe('waiting-approval')
        return {
            finish: async () => { hold.release(); await sent },
            endLate: () => { for (const end of late) end() },
        }
    }

    test('New mid-approval, then a late end changes nothing', async () => {
        const run = await inApproval()
        await newUtilityConversation(async () => true)
        expect(utilityConversation.activity).toBeNull()
        expect(status()).toBe('idle')
        run.endLate()
        expect(utilityConversation.activity).toBeNull()
        await run.finish()
        expect(utilityConversation.activity).toBeNull()
    })

    test('opening another conversation mid-run', async () => {
        // A saved conversation to open: a completed run's record.
        await sendUtility('p1', 'first')
        const savedId = utilityConversation.conversationId
        await newUtilityConversation(async () => true)
        const run = await inApproval()

        expect(await openUtilityConversation(savedId, async () => true)).toBe('opened')

        expect(utilityConversation.activity).toBeNull()
        run.endLate()
        await run.finish()
        expect(utilityConversation.activity).toBeNull()
    })

    test('deleting the open conversation mid-run', async () => {
        await sendUtility('p1', 'first')
        const run = await inApproval()
        const id = utilityConversation.conversationId

        await deleteSavedConversation(id, async () => true)

        expect(utilityConversation.activity).toBeNull()
        await run.finish()
        expect(utilityConversation.activity).toBeNull()
    })
})

describe('DIAG: Compact now reads thinking, never working', () => {
    test('thinking during, done after, activity null throughout', async () => {
        for (let index = 0; index < 2; index++) {
            await sendUtility('p1', `U${index}${'u'.repeat(198)}`)
        }
        const during: Array<{ status: string, activity: unknown }> = []
        h.request.mockImplementation(async () => {
            during.push({ status: status(), activity: utilityConversation.activity })
            return { type: 'success', result: 'SUMMARY' }
        })

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(during).toEqual([{ status: 'thinking', activity: null }])
        expect(status()).toBe('done')
        expect(utilityConversation.activity).toBeNull()
    })
})

describe('CG: the activity is runtime only', () => {
    test('the saved record carries no activity, waiting or tools key after a run with a call and an approval', async () => {
        h.request.mockImplementation(async (arg: Arg) => {
            void status()
            const endCall = toolCallStartOf(arg.toolLoop)
            const endWait = arg.toolLoop!.onUserWait!()
            endWait()
            endCall()
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        const saved = getSavedConversation(utilityConversation.conversationId)
        expect(saved).toBeDefined()
        const json = JSON.stringify(saved)
        expect(json).not.toMatch(/"activity"|"waiting"|"tools"/)
    })
})
