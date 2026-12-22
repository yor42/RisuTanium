// @vitest-environment jsdom

/**
 * Utility conversation compaction (#1266 S4). (R) = regression reproducer for the rule it names.
 * REAL: the conversation engine, the conversation writer, the run registry, the limits and the compaction rules. MOCKED:
 * the model request (a script tells a summary request from the main one), the context window, the tokenizer (one token per
 * character), the interceptor suppression (a spy), `DBState` (a plain object), the save request and the prompts.
 * The (R) rows call only what existed before this stage (`sendUtility` and the conversation state), so they can run against the base.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    suppress: vi.fn(),
    parked: false,
    stopped: false,
    script: {
        summary: undefined as unknown as (arg: Arg, signal: AbortSignal) => Promise<unknown>,
        main: undefined as unknown as (arg: Arg, signal: AbortSignal) => Promise<unknown>,
    },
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
vi.mock('../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/store2/saveLoop')>()),
    isSaveLoopParked: () => h.parked,
    isSaveLoopStopped: () => h.stopped,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { readLastPrompt, type Conversation, type Placeholder } from '../conversations/conversationModel'
import { deleteConversation, getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    compactUtilityNow, deleteSavedConversation, getUtilityCompaction, getUtilityUsage, newUtilityConversation, openUtilityConversation, sendUtility,
    setUtilityPrompts, setUtilityWorkspace, stopUtility, utilitySelection, utilityConversation, type CapPrompt, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { addHookRule, type HookRuleInput } from '../workspace/workspaceConfig'

type Chat = { role: string, content: string }
type Arg = {
    formated: Chat[]
    staticModel: string
    tools: unknown[]
    useStreaming: boolean
    maxTokens?: number
    noMultiGen: boolean
    blockPlugins: boolean
    usagePurpose: string
    usageSink?: (entry: UsageSinkEntry) => void
    usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void
    toolLoop?: unknown
    temperatureOverride?: number
}
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder>, taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const SUMMARY_MARK = 'Summarize the conversation'
const SUMMARY_PREFIX = 'Summary of the earlier part of this conversation:'
const isSummary = (call: unknown[]) => (call[0] as Arg).formated[0]?.content.startsWith(SUMMARY_MARK) === true
const summaryCalls = () => h.request.mock.calls.filter(isSummary)
const mainCalls = () => h.request.mock.calls.filter((call) => !isSummary(call))
const argOf = (call: unknown[]) => call[0] as Arg

function seedDb(extra: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
        ...extra,
    }
}

const tokens = (input: number) => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 })
const userText = (index: number) => `U${index}${'u'.repeat(198)}`
const replyText = (index: number) => `A${index}${'a'.repeat(198)}`

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

beforeEach(async () => {
    // New keeps the open mode, so a test that sets it must not leak it into the next.
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    h.limit.mockReset()
    h.suppress.mockReset()
    h.parked = false
    h.stopped = false
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    h.script.summary = async () => ({ type: 'success', result: 'SUMMARY' })
    h.script.main = async () => ({ type: 'success', result: 'reply' })
    h.request.mockImplementation((arg: Arg, _kind: string, signal: AbortSignal) => (isSummary([arg]) ? h.script.summary(arg, signal) : h.script.main(arg, signal)))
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
const storedTurns = () => getSavedConversation(openId())!.turns

/** `count` exchanges of fixed-size turns with no context window known, so nothing compacts while the history is built. */
async function history(count: number): Promise<void> {
    h.script.main = async (arg) => ({ type: 'success', result: replyText((arg.formated.filter((m) => m.role === 'user').length) - 1) })
    for (let index = 0; index < count; index++) {
        expect((await sendUtility('p1', userText(index))).status).toBe('sent')
    }
    h.script.main = async () => ({ type: 'success', result: 'reply' })
    h.request.mockClear()
}

describe('T20: automatic compaction before the main request', () => {
    test('(R) at 80% of the model window the main request carries the summary and only the turns after through, and the summary request came first', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async () => ({ type: 'success', result: 'SUMMARY TEXT' })

        await sendUtility('p1', 'the new question')

        expect(argOf(mainCalls()[0]).formated).toEqual([
            { role: 'system', content: 'Fix it.' },
            { role: 'system', content: `${SUMMARY_PREFIX}\nSUMMARY TEXT` },
            { role: 'user', content: 'the new question' },
        ])
        expect(h.request).toHaveBeenCalledTimes(2)
        expect(isSummary(h.request.mock.calls[0])).toBe(true)
    })

    test('(R) the threshold is the model window, not 0.8 x the database max context', async () => {
        await history(2)
        db().maxContext = 100_000
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(summaryCalls()).toHaveLength(1)
    })

    test('below 80% of the window nothing is summarized and every turn is sent', async () => {
        await history(2)
        h.limit.mockReturnValue(100_000)

        await sendUtility('p1', 'q')

        expect(summaryCalls()).toHaveLength(0)
        expect(argOf(mainCalls()[0]).formated.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user'])
    })

    test('turns after through are sent between the summary and the new message (Compact now, then a send)', async () => {
        await history(2)
        // Two exchanges are four turns: Compact now covers up to the turn before the newest user turn.
        expect(await compactUtilityNow('p1')).toBe('stored')
        h.request.mockClear()

        await sendUtility('p1', 'next')

        expect(argOf(mainCalls()[0]).formated).toEqual([
            { role: 'system', content: 'Fix it.' },
            { role: 'system', content: `${SUMMARY_PREFIX}\nSUMMARY` },
            { role: 'user', content: userText(1) },
            { role: 'assistant', content: replyText(1) },
            { role: 'user', content: 'next' },
        ])
    })

    test('the newest user message is never covered: through is the turn before it, by exact id', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'newest')

        const ids = utilityConversation.turnMeta.map((meta) => meta.id)
        expect(utilityConversation.turns.map((turn) => turn.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant'])
        expect(utilityConversation.compaction?.through).toBe(ids[3])
        expect(utilityConversation.compaction?.through).not.toBe(ids[4])
        expect(record().compaction).toMatchObject({ through: ids[3], summary: 'SUMMARY', modelKey: 'gpt4o' })
        const transcript = argOf(summaryCalls()[0]).formated[1].content
        expect(transcript).toContain(userText(1))
        expect(transcript).not.toContain('newest')
    })

    test('a main reply is sent even when the summary stored: the turn ends done', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(utilityConversation.turns.at(-1)).toMatchObject({ state: 'done', content: 'reply' })
        expect(utilityConversation.compactionNote).toBe('compacted')
        expect(utilityConversation.compacting).toBe(false)
        expect(utilityConversation.runId).toBeNull()
    })
})

describe('T21: the summary request and its golden prompts', () => {
    test('the exact summary prompt without a previous summary, and the request arguments', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        const summary = argOf(summaryCalls()[0])
        expect(summary.formated).toEqual([
            { role: 'system', content: expect.stringMatching(/^Summarize the conversation below/) },
            { role: 'user', content: `User: ${userText(0)}\n\nAssistant: ${replyText(0)}\n\nUser: ${userText(1)}\n\nAssistant: ${replyText(1)}` },
        ])
        expect(summary).toMatchObject({
            staticModel: 'gpt4o',
            tools: [],
            useStreaming: false,
            noMultiGen: true,
            usagePurpose: 'utility',
            maxTokens: 8192,
        })
        expect(summary.blockPlugins).toBeUndefined()
        expect(summary.toolLoop).toBeUndefined()
        expect(summary.temperatureOverride).toBeUndefined()
        expect(typeof summary.usageSink).toBe('function')
        expect(h.request.mock.calls[0][1]).toBe('model')
    })

    test('a stopped and a failed turn enter the summary labelled', async () => {
        h.script.main = async () => ({ type: 'fail', result: 'boom' })
        await sendUtility('p1', 'first')
        h.script.main = async () => {
            stopUtility()
            return { type: 'success', result: 'ignored' }
        }
        await sendUtility('p1', 'second')
        h.script.main = async () => ({ type: 'success', result: 'fine' })
        await sendUtility('p1', 'third')
        h.request.mockClear()
        h.limit.mockReturnValue(10)

        await sendUtility('p1', 'fourth')

        expect(argOf(summaryCalls()[0]).formated[1].content).toBe(
            'User: first\n\nAssistant (failed: boom): \n\nUser: second\n\nAssistant (stopped): \n\nUser: third\n\nAssistant: fine',
        )
    })

    test('a previous summary is folded in and only the newly covered turns follow it', async () => {
        await history(2)
        h.limit.mockReturnValue(undefined)
        expect(await compactUtilityNow('p1')).toBe('stored')
        h.script.main = async () => ({ type: 'success', result: 'R2' })
        await sendUtility('p1', 'U2')
        h.request.mockClear()
        h.limit.mockReturnValue(10)
        h.script.summary = async () => ({ type: 'success', result: 'SECOND' })

        await sendUtility('p1', 'U3')

        const summary = argOf(summaryCalls()[0])
        expect(summary.formated[1].content).toBe(`Earlier summary:\nSUMMARY\n\nUser: ${userText(1)}\n\nAssistant: ${replyText(1)}\n\nUser: U2\n\nAssistant: R2`)
        expect(argOf(mainCalls()[0]).formated.map((message) => message.content)).toEqual(['Fix it.', `${SUMMARY_PREFIX}\nSECOND`, 'U3'])
    })

    test('maxTokens: the preset value, 8192 when unset, and a quarter of a small byte limit', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        db().taskPresets[0].maxTokens = 4000
        await sendUtility('p1', 'q')
        expect(argOf(summaryCalls()[0]).maxTokens).toBe(4000)

        await newUtilityConversation(async () => true)
        delete db().taskPresets[0].maxTokens
        db().utilityHistoryLimits = { summaryBytes: 1024 }
        h.limit.mockReturnValue(undefined)
        await history(2)
        h.limit.mockReturnValue(1000)
        await sendUtility('p1', 'q')
        expect(argOf(summaryCalls()[0]).maxTokens).toBe(256)

        await newUtilityConversation(async () => true)
        delete db().utilityHistoryLimits
        h.limit.mockReturnValue(undefined)
        await history(2)
        h.limit.mockReturnValue(1000)
        await sendUtility('p1', 'q')
        expect(argOf(summaryCalls()[0]).maxTokens).toBe(8192)
    })

    test('the summary request usage counts toward the conversation usage and never sets the last prompt', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(300), estimated: null })
            return { type: 'success', result: 'SUMMARY' }
        }
        h.script.main = async () => ({ type: 'success', result: 'reply' })

        await sendUtility('p1', 'q')

        expect(getUtilityUsage().used).toBe(300)
        expect(utilityConversation.lastPrompt).toBeNull()
        expect(readLastPrompt(getSavedConversation(openId())!)).toBeUndefined()
        expect(record().usage).toBeDefined()
    })

    test('interceptors are suppressed for the summary run only when the conversation has a workspace', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        await sendUtility('p1', 'q')
        expect(summaryCalls()).toHaveLength(1)
        expect(h.suppress).not.toHaveBeenCalled()

        await newUtilityConversation(async () => true)
        expect(setUtilityWorkspace('w1')).toBe(true)
        h.limit.mockReturnValue(undefined)
        await history(2)
        h.limit.mockReturnValue(1000)
        h.suppress.mockClear()

        await sendUtility('p1', 'q')

        expect(summaryCalls()).toHaveLength(1)
        const signal = summaryCalls()[0][2] as AbortSignal
        expect(h.suppress).toHaveBeenCalledWith(signal)
    })

    test('Compact now with a workspace suppresses interceptors for its own run signal', async () => {
        expect(setUtilityWorkspace('w1')).toBe(true)
        await history(2)

        expect(await compactUtilityNow('p1')).toBe('stored')

        const signal = summaryCalls()[0][2] as AbortSignal
        expect(h.suppress).toHaveBeenCalledWith(signal)
    })

    test('Compact now without a workspace does not suppress interceptors', async () => {
        await history(2)

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(h.suppress).not.toHaveBeenCalled()
    })

    test('an unknown window never summarizes automatically, however long the history, and the screen is told', async () => {
        await history(2)
        h.limit.mockReturnValue(undefined)

        await sendUtility('p1', 'x'.repeat(50_000))

        expect(summaryCalls()).toHaveLength(0)
        expect(utilityConversation.compactionNote).toBeNull()
        expect(getUtilityCompaction().windowKnown).toBe(false)
    })

    test('Compact now without a preset is refused and says why', async () => {
        await history(2)
        utilitySelection.presetId = ''

        expect(await compactUtilityNow('')).toBe('refused')
        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'no-preset', windowKnown: false })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('Compact now needs four uncovered turns and is refused while a run is live or the conversation is read-only', async () => {
        await history(1)
        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'too-few' })
        expect(await compactUtilityNow('p1')).toBe('refused')

        await history(1)
        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: true, compactNowReason: null })
        utilityConversation.readOnly = 'mode'
        expect(await compactUtilityNow('p1')).toBe('refused')
        expect(getUtilityCompaction().compactNowReason).toBe('read-only')
        utilityConversation.readOnly = null
        utilityConversation.runId = 'x'
        expect(await compactUtilityNow('p1')).toBe('refused')
        expect(getUtilityCompaction().compactNowReason).toBe('running')
        utilityConversation.runId = null
        expect(summaryCalls()).toHaveLength(0)
    })

    test('Compact now is refused with fewer than four uncovered turns even when a turn could be covered', async () => {
        await history(1)
        utilityConversation.turns.push({ role: 'user', content: 'unanswered' })
        utilityConversation.turnMeta.push({ id: 'unanswered-id', at: 1 })

        expect(await compactUtilityNow('p1')).toBe('refused')
        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'too-few' })
        expect(summaryCalls()).toHaveLength(0)
    })

    test('a failed summary is one request with no retry, the send goes uncompacted, the note says failed and nothing is stored', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(700), estimated: null })
            return { type: 'fail', result: 'rate limited' }
        }

        await sendUtility('p1', 'q')

        // The failed summary's usage still counts; it never describes the main prompt.
        expect(getUtilityUsage().used).toBe(700)
        expect(utilityConversation.lastPrompt).toBeNull()
        expect(record().lastPrompt).toBeUndefined()
        expect(summaryCalls()).toHaveLength(1)
        expect(argOf(mainCalls()[0]).formated.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user'])
        expect(utilityConversation.compactionNote).toBe('failed')
        expect(utilityConversation.compaction).toBeNull()
        expect(record().compaction).toBeUndefined()
    })

    test('a summary that throws is a failure too', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async () => { throw new Error('network') }

        await sendUtility('p1', 'q')

        expect(summaryCalls()).toHaveLength(1)
        expect(utilityConversation.compactionNote).toBe('failed')
        expect(mainCalls()).toHaveLength(1)
    })

    test('a summary over its byte limit is a failure and is never cut', async () => {
        db().utilityHistoryLimits = { summaryBytes: 1024 }
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async () => ({ type: 'success', result: 's'.repeat(1025) })

        await sendUtility('p1', 'q')

        expect(utilityConversation.compactionNote).toBe('failed')
        expect(utilityConversation.compaction).toBeNull()
        expect(record().compaction).toBeUndefined()
        expect(argOf(mainCalls()[0]).formated.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user'])
    })

    test('a summary exactly at its byte limit is kept whole', async () => {
        db().utilityHistoryLimits = { summaryBytes: 1024 }
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async () => ({ type: 'success', result: 's'.repeat(1024) })

        await sendUtility('p1', 'q')

        expect(utilityConversation.compaction?.summary).toBe('s'.repeat(1024))
    })

    test('an empty summary is a failure', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        h.script.summary = async () => ({ type: 'success', result: '   ' })

        await sendUtility('p1', 'q')

        expect(utilityConversation.compactionNote).toBe('failed')
        expect(utilityConversation.compaction).toBeNull()
    })

    describe('a plugin model answers the summary with a stream', () => {
        const chunked = (chunks: Array<Record<string, string>>, failAfter: boolean): ReadableStream<Record<string, string>> => {
            let index = 0
            return new ReadableStream({
                pull(controller) {
                    if (index < chunks.length) {
                        controller.enqueue(chunks[index])
                        index += 1
                        return
                    }
                    if (failAfter) {
                        controller.error(new Error('provider dropped'))
                        return
                    }
                    controller.close()
                },
            })
        }

        beforeEach(() => {
            db().taskPresets[0].model = 'custom'
            h.limit.mockReturnValue(undefined)
        })

        test('(R) the cumulative chunks are collected and the last text is stored, with the request not blocked', async () => {
            await history(2)
            h.limit.mockReturnValue(1000)
            h.script.summary = async () => ({ type: 'streaming', result: chunked([{ '0': 'SUMM' }, { '0': 'SUMMARY STREAMED' }], false) })

            await sendUtility('p1', 'q')

            expect(argOf(summaryCalls()[0]).blockPlugins).toBeUndefined()
            expect(utilityConversation.compaction?.summary).toBe('SUMMARY STREAMED')
            expect(utilityConversation.compactionNote).toBe('compacted')
            expect(utilityConversation.turns.at(-1)).toMatchObject({ state: 'done', content: 'reply' })
        })

        test('a stream that fails after its first chunk is a failed note and the turn still completes', async () => {
            await history(2)
            h.limit.mockReturnValue(1000)
            h.script.summary = async () => ({ type: 'streaming', result: chunked([{ '0': 'SUMM' }, { '0': 'SUMMARY ST' }], true) })

            await sendUtility('p1', 'q')

            expect(utilityConversation.compactionNote).toBe('failed')
            expect(utilityConversation.compaction).toBeNull()
            expect(mainCalls()).toHaveLength(1)
            expect(utilityConversation.turns.at(-1)).toMatchObject({ state: 'done', content: 'reply' })
            expect(utilityConversation.runId).toBeNull()
        })

        test('a stream that closes with no chunk is a failed note', async () => {
            await history(2)
            h.limit.mockReturnValue(1000)
            h.script.summary = async () => ({ type: 'streaming', result: chunked([], false) })

            await sendUtility('p1', 'q')

            expect(utilityConversation.compactionNote).toBe('failed')
            expect(utilityConversation.compaction).toBeNull()
            expect(mainCalls()).toHaveLength(1)
        })
    })

    test('a stop during the summary request stores nothing, sends no main request and ends the turn stopped', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.summary = async () => {
            await gate
            return { type: 'success', result: 'LATE SUMMARY' }
        }

        const sending = sendUtility('p1', 'q')
        await vi.waitFor(() => expect(summaryCalls()).toHaveLength(1))
        expect(utilityConversation.compacting).toBe(true)
        stopUtility()
        release()
        await sending

        expect(mainCalls()).toHaveLength(0)
        expect(utilityConversation.compaction).toBeNull()
        expect(record().compaction).toBeUndefined()
        expect(utilityConversation.turns.at(-1)!.state).toBe('stopped')
        expect(storedTurns().at(-1)).toMatchObject({ role: 'assistant', state: 'stopped' })
        expect(utilityConversation.compacting).toBe(false)
        expect(utilityConversation.runId).toBeNull()
    })

    test('when the prompt is still over the window after the summary the note says too long and the send goes ahead', async () => {
        await history(1)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'z'.repeat(2000))

        expect(summaryCalls()).toHaveLength(1)
        expect(utilityConversation.promptTooLong).toBe(true)
        expect(utilityConversation.compactionNote).toBe('compacted')
        expect(mainCalls()).toHaveLength(1)
        expect(utilityConversation.turns.at(-1)!.state).toBe('done')
    })

    test('a compaction that brings the prompt under the window leaves no too long note, however large the prompt was before it', async () => {
        await history(2)
        h.limit.mockReturnValue(800)

        await sendUtility('p1', 'q')

        expect(summaryCalls()).toHaveLength(1)
        expect(utilityConversation.compactionNote).toBe('compacted')
        expect(utilityConversation.promptTooLong).toBe(false)
    })

    test('with no turn to cover the over-window prompt is still sent with the too long note and no summary request', async () => {
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'z'.repeat(2000))

        expect(summaryCalls()).toHaveLength(0)
        expect(utilityConversation.promptTooLong).toBe(true)
        expect(utilityConversation.compactionNote).toBeNull()
        expect(mainCalls()).toHaveLength(1)
    })

    test('a failed summary on a prompt still over the window holds both the failed and the too long note (MC-7206)', async () => {
        await history(1)
        h.limit.mockReturnValue(1000)
        h.script.summary = async () => ({ type: 'fail', result: 'no' })

        await sendUtility('p1', 'z'.repeat(2000))

        expect(utilityConversation.compactionNote).toBe('failed')
        expect(utilityConversation.promptTooLong).toBe(true)
        expect(getUtilityCompaction()).toMatchObject({ note: 'failed', tooLong: true })
        expect(mainCalls()).toHaveLength(1)
    })

    test('the note is cleared at the start of the next send', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)
        await sendUtility('p1', 'q')
        expect(utilityConversation.compactionNote).toBe('compacted')

        h.limit.mockReturnValue(100_000)
        await sendUtility('p1', 'r')

        expect(utilityConversation.compactionNote).toBeNull()
        expect(utilityConversation.promptTooLong).toBe(false)
    })
})

describe('the transcript is unchanged by compaction', () => {
    test('the shown and the stored turns are deep-equal before and after an automatic and a manual compaction', async () => {
        await history(2)
        const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
        const shownBefore = copy(utilityConversation.turns)
        const storedBefore = copy(storedTurns())

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(copy(utilityConversation.turns)).toEqual(shownBefore)
        expect(copy(storedTurns())).toEqual(storedBefore)
    })

    test('an automatic compaction leaves the first turns, shown and stored, as they were', async () => {
        await history(2)
        const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
        const shownBefore = copy(utilityConversation.turns)
        const storedBefore = copy(storedTurns())
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(utilityConversation.compactionNote).toBe('compacted')
        expect(copy(utilityConversation.turns).slice(0, 4)).toEqual(shownBefore)
        expect(copy(storedTurns()).slice(0, 4)).toEqual(storedBefore)
    })
})

describe('Compact now', () => {
    test('stores a summary, notes it, counts its usage and leaves the run state clean', async () => {
        await history(2)
        h.script.summary = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(40), estimated: null })
            return { type: 'success', result: 'MANUAL' }
        }

        expect(await compactUtilityNow('p1')).toBe('stored')

        const ids = utilityConversation.turnMeta.map((meta) => meta.id)
        expect(utilityConversation.compaction).toMatchObject({ summary: 'MANUAL', through: ids[1] })
        expect(record().compaction).toMatchObject({ summary: 'MANUAL', through: ids[1] })
        expect(saveNow).toHaveBeenCalled()
        expect(utilityConversation.compactionNote).toBe('compacted')
        expect(getUtilityUsage().used).toBe(40)
        expect(utilityConversation.runId).toBeNull()
        expect(utilityConversation.compacting).toBe(false)
        expect(getUtilityCompaction()).toMatchObject({ through: ids[1], compactNowReason: 'too-few', canCompactNow: false })
    })

    test('a second Compact now folds the first summary in and covers only the newly covered turns, never the newest user turn', async () => {
        await history(2)
        expect(await compactUtilityNow('p1')).toBe('stored')
        h.script.main = async () => ({ type: 'success', result: 'R2' })
        await sendUtility('p1', 'U2')
        h.script.main = async () => ({ type: 'success', result: 'R3' })
        await sendUtility('p1', 'U3')
        h.request.mockClear()
        h.script.summary = async () => ({ type: 'success', result: 'SECOND' })

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(argOf(summaryCalls()[0]).formated[1].content).toBe(
            `Earlier summary:\nSUMMARY\n\nUser: ${userText(1)}\n\nAssistant: ${replyText(1)}\n\nUser: U2\n\nAssistant: R2`,
        )
        const ids = utilityConversation.turnMeta.map((meta) => meta.id)
        expect(ids).toHaveLength(8)
        expect(utilityConversation.compaction).toMatchObject({ summary: 'SECOND', through: ids[5] })
        expect(record().compaction).toMatchObject({ summary: 'SECOND', through: ids[5] })
    })

    test('a failure notes failed and stores nothing; a stop reports aborted with no note', async () => {
        await history(2)
        h.script.summary = async () => ({ type: 'fail', result: 'no' })
        expect(await compactUtilityNow('p1')).toBe('failed')
        expect(utilityConversation.compactionNote).toBe('failed')
        expect(utilityConversation.compaction).toBeNull()

        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.summary = async () => {
            await gate
            return { type: 'success', result: 'LATE' }
        }
        const running = compactUtilityNow('p1')
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        stopUtility()
        release()
        expect(await running).toBe('aborted')
        expect(utilityConversation.compactionNote).toBeNull()
        expect(utilityConversation.compaction).toBeNull()
        expect(record().compaction).toBeUndefined()
    })
})

describe('T35: a delete during a summary', () => {
    test('the store lacks the id after the delayed summary settles, and nothing is written back', async () => {
        await history(2)
        const id = openId()
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.summary = async () => {
            await gate
            return { type: 'success', result: 'LATE' }
        }

        const running = compactUtilityNow('p1')
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        expect(await deleteSavedConversation(id, async () => true)).toBe(true)
        release()
        await running

        expect(getSavedConversation(id)).toBeUndefined()
        expect(db().utilityConversations?.some((item) => item.id === id) ?? false).toBe(false)
        expect(utilityConversation.compaction).toBeNull()
    })

    test('a compaction that settles for a conversation the user left is written to its saved copy only when its turns still hold through', async () => {
        await history(2)
        const firstId = openId()
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.summary = async () => {
            await gate
            return { type: 'success', result: 'LATE' }
        }
        // The run is not aborted here, so the settle reaches the store rule for a conversation that is no longer open.
        const running = compactUtilityNow('p1')
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        utilityConversation.conversationId = 'moved'
        release()
        expect(await running).toBe('stored')
        utilityConversation.conversationId = firstId

        expect(record().compaction).toMatchObject({ summary: 'LATE' })
    })

    test('a deleted conversation takes no late compaction from that rule', async () => {
        await history(2)
        const firstId = openId()
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.summary = async () => {
            await gate
            return { type: 'success', result: 'LATE' }
        }
        const running = compactUtilityNow('p1')
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        utilityConversation.conversationId = 'moved'
        deleteConversation(firstId)
        release()
        await running

        expect(getSavedConversation(firstId)).toBeUndefined()
    })
})

describe('T38: the compaction record', () => {
    test('through names a stored turn id, and reopening restores the compaction and the last prompt', async () => {
        await history(2)
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: { input: 100, output: 5, cacheRead: 10, cacheWrite: 2 }, estimated: null })
            return { type: 'success', result: 'reply' }
        }
        expect(await compactUtilityNow('p1')).toBe('stored')
        await sendUtility('p1', 'after')
        const id = openId()
        const through = (record().compaction as { through: string }).through
        expect(storedTurns().some((turn) => turn.id === through)).toBe(true)
        expect(record().lastPrompt).toEqual({ tokens: 112, source: 'reported' })

        await newUtilityConversation(async () => true)
        expect(utilityConversation.compaction).toBeNull()
        expect(utilityConversation.lastPrompt).toBeNull()
        expect(await openUtilityConversation(id, async () => true)).toBe('opened')

        expect(utilityConversation.compaction).toMatchObject({ through, summary: 'SUMMARY', modelKey: 'gpt4o' })
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 112, source: 'reported' })
        expect(utilityConversation.compactionNote).toBeNull()
    })

    test('a stored compaction whose through names no stored turn reads as no compaction; an unknown last-prompt source reads as estimate', async () => {
        await history(2)
        const held = getSavedConversation(openId())!
        held.record.compaction = { summary: 'S', through: 'no-such-turn', createdAt: 1, modelKey: 'm' }
        held.record.lastPrompt = { tokens: 7, source: 'weird' }
        const id = openId()
        await newUtilityConversation(async () => true)

        await openUtilityConversation(id, async () => true)

        expect(utilityConversation.compaction).toBeNull()
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 7, source: 'estimate' })
    })

    test('an unsaved conversation keeps its compaction in memory and writes it when it becomes saved', async () => {
        await history(1)
        const keptId = openId()
        await newUtilityConversation(async () => true)
        db().utilityHistoryLimits = { count: 1 }
        prompts.confirmDeleteOldest.mockResolvedValue(false)
        for (let index = 0; index < 2; index++) {
            const result = await sendUtility('p1', userText(index))
            expect(result).toMatchObject({ status: 'sent', saved: false, notice: 'declined' })
        }
        expect(getSavedConversation(openId())).toBeUndefined()

        expect(utilityConversation.turns).toHaveLength(4)
        expect(await compactUtilityNow('p1')).toBe('stored')
        const through = utilityConversation.compaction!.through
        expect(getSavedConversation(openId())).toBeUndefined()

        prompts.confirmDeleteOldest.mockResolvedValue(true)
        const saved = await sendUtility('p1', 'now saved')

        expect(saved).toMatchObject({ status: 'sent', saved: true })
        expect(getSavedConversation(keptId)).toBeUndefined()
        expect(record().compaction).toMatchObject({ through, summary: 'SUMMARY' })
        expect(storedTurns().some((turn) => turn.id === through)).toBe(true)
    })
})

describe('lastPrompt', () => {
    test('the main request reported input sets it (input + cache read + cache write) and persists it; the estimate path sets it as an estimate', async () => {
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: { input: 100, output: 5, cacheRead: 10, cacheWrite: 2 }, estimated: null })
            return { type: 'success', result: 'reply' }
        }
        await sendUtility('p1', 'one')
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 112, source: 'reported' })
        expect(record().lastPrompt).toEqual({ tokens: 112, source: 'reported' })

        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: null, estimated: { input: 50, output: 5 } })
            return { type: 'success', result: 'reply' }
        }
        await sendUtility('p1', 'two')
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 50, source: 'estimate' })
        expect(record().lastPrompt).toEqual({ tokens: 50, source: 'estimate' })
    })

    test('a reported last prompt plus the later turns decides the automatic threshold even when the full text is short', async () => {
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(900), estimated: null })
            return { type: 'success', result: 'short' }
        }
        await sendUtility('p1', 'short question')
        h.request.mockClear()
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'another')

        expect(summaryCalls()).toHaveLength(1)
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 900, source: 'reported' })
    })

    test('a tool-loop run reports each round; the last prompt is the first round, not the sum, so the next send does not compact', async () => {
        h.script.main = async (arg) => {
            arg.usageProgress?.(tokens(300))
            arg.usageProgress?.(tokens(900))
            arg.usageSink?.({ modelKey: 'm', reported: tokens(900), estimated: null })
            return { type: 'success', result: 'short' }
        }
        await sendUtility('p1', 'first')
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 300, source: 'reported' })
        expect(record().lastPrompt).toEqual({ tokens: 300, source: 'reported' })
        h.request.mockClear()
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'second')

        expect(summaryCalls()).toHaveLength(0)
    })

    test('a stored compaction clears the saved last prompt, so a reopen does not restore a size from before it', async () => {
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(820), estimated: null })
            return { type: 'success', result: 'short' }
        }
        await sendUtility('p1', 'q1')
        await sendUtility('p1', 'q2')
        expect(record().lastPrompt).toEqual({ tokens: 820, source: 'reported' })

        expect(await compactUtilityNow('p1')).toBe('stored')
        expect(readLastPrompt(getSavedConversation(openId())!)).toBeUndefined()

        const id = openId()
        await newUtilityConversation(async () => true)
        expect(await openUtilityConversation(id, async () => true)).toBe('opened')
        expect(utilityConversation.lastPrompt).toBeNull()
        h.request.mockClear()
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'x')

        expect(summaryCalls()).toHaveLength(0)
    })

    test('a late main-request sink does not set the last prompt once the compaction in force has changed', async () => {
        await history(1)
        h.script.main = async (arg) => {
            utilityConversation.compaction = { summary: 'OTHER', through: utilityConversation.turnMeta[0].id, createdAt: 1, modelKey: 'gpt4o' }
            arg.usageSink?.({ modelKey: 'm', reported: tokens(700), estimated: null })
            return { type: 'success', result: 'reply' }
        }

        await sendUtility('p1', 'q')

        expect(utilityConversation.lastPrompt).toBeNull()
        expect(record().lastPrompt).toBeUndefined()
    })

    test('a sink that settles after the user opened another conversation does not set the last prompt of the open one', async () => {
        const original = openId()
        h.script.main = async (arg) => {
            utilityConversation.conversationId = 'other-conversation'
            arg.usageSink?.({ modelKey: 'm', reported: tokens(700), estimated: null })
            return { type: 'success', result: 'reply' }
        }

        await sendUtility('p1', 'q')
        const afterSettle = utilityConversation.lastPrompt
        utilityConversation.conversationId = original

        expect(afterSettle).toBeNull()
    })

    test('after a stored compaction the in-memory last prompt is dropped so the next size is a full estimate', async () => {
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(900), estimated: null })
            return { type: 'success', result: 'short' }
        }
        await sendUtility('p1', 'q1')
        await sendUtility('p1', 'q2')
        expect(utilityConversation.lastPrompt).not.toBeNull()

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(utilityConversation.lastPrompt).toBeNull()
    })
})

// #1270 H2b: workspace hook rules in a long conversation. The rules are written by the real H1 mutator on the plain `w1`
// record; a newer element is one mutator-written rule with a single element changed by plain reassignment. (R) rows
// fail on the base by assertion; (G) rows pass before and after.
const HOOK_HEAD = '\n\nWorkspace rules set by the user:\n'

function hookRules(): Array<Record<string, unknown>> {
    const workspace = (DBState.db.utilityWorkspaces as unknown as Array<{ id: string, config?: { hooks?: { rules?: unknown[] } } }>).find((item) => item.id === 'w1')!
    return (workspace.config?.hooks?.rules ?? []) as Array<Record<string, unknown>>
}

function addHook(input: HookRuleInput): void {
    expect(addHookRule('w1', input)).toEqual({ ok: true })
}

/** Writes a deny rule and changes its `on` to an event this build does not know, so the block is locked as newer. */
function lockHooks(): void {
    addHook({ label: 'Lock', on: 'before-send', do: 'deny', when: { textContains: ['x'] } })
    const workspace = (DBState.db.utilityWorkspaces as unknown as Array<{ id: string, config: { hooks: { rules: unknown[] } } }>).find((item) => item.id === 'w1')!
    const rules = hookRules()
    const last = rules.length - 1
    rules[last] = { ...rules[last], on: 'before-compaction' }
    workspace.config = { ...workspace.config, hooks: { ...workspace.config.hooks, rules } }
}

describe('H2b: after-reply context survives a send that ends before its main request', () => {
    test('(R) S8c the queued line rides the next send that does reach the model', async () => {
        setUtilityWorkspace('w1')
        await history(2)
        addHook({ label: 'After', on: 'after-reply', do: 'context', text: 'Recap.' })
        expect((await sendUtility('p1', 'q1')).status).toBe('sent')
        h.limit.mockReturnValue(1000)
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.summary = async () => {
            await gate
            return { type: 'success', result: 'LATE' }
        }
        const stopped = sendUtility('p1', 'q2')
        await vi.waitFor(() => expect(utilityConversation.compacting).toBe(true))
        stopUtility()
        release()
        await stopped
        h.limit.mockReturnValue(undefined)
        h.request.mockClear()

        await sendUtility('p1', 'q3')

        expect(argOf(mainCalls()[0]).formated[0].content.endsWith(`${HOOK_HEAD}- After: Recap.`)).toBe(true)
    })
})

describe('H2b: hook context changes the prompt, so the last prompt size is not reused', () => {
    test('(R) S9 leg 1 queued after-reply context: the next send is sized in full and stores no last prompt', async () => {
        setUtilityWorkspace('w1')
        addHook({ label: 'After', on: 'after-reply', do: 'context', text: 'Recap.' })
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(900), estimated: null })
            return { type: 'success', result: 'short' }
        }
        await sendUtility('p1', 'short question')
        h.request.mockClear()
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'next')

        expect(summaryCalls()).toHaveLength(0)
        expect(utilityConversation.lastPrompt).toBeNull()
        expect(readLastPrompt(getSavedConversation(openId())!)).toBeUndefined()
    })

    test('(R) S9 leg 2 before-send context: the same holds', async () => {
        setUtilityWorkspace('w1')
        h.script.main = async (arg) => {
            arg.usageSink?.({ modelKey: 'm', reported: tokens(900), estimated: null })
            return { type: 'success', result: 'short' }
        }
        await sendUtility('p1', 'short question')
        addHook({ label: 'Send', on: 'before-send', do: 'context', text: 'Careful.' })
        h.request.mockClear()
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'next')

        expect(summaryCalls()).toHaveLength(0)
        expect(utilityConversation.lastPrompt).toBeNull()
        expect(readLastPrompt(getSavedConversation(openId())!)).toBeUndefined()
    })
})

describe('H2b: Compact now is refused while the workspace rules are locked', () => {
    test('(R) S13 leg 1 compactUtilityNow refuses before any request and changes nothing', async () => {
        setUtilityWorkspace('w1')
        await history(2)
        lockHooks()

        expect(await compactUtilityNow('p1')).toBe('refused')

        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.compaction).toBeNull()
        expect(record().compaction).toBeUndefined()
        expect(utilityConversation.runId).toBeNull()
    })

    test('(R) S13 leg 2 the state says refused and the button is off', async () => {
        setUtilityWorkspace('w1')
        await history(2)
        lockHooks()

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'refused' })
    })

    test('(G) S14 leg 1 a readable context rule leaves Compact now available', async () => {
        setUtilityWorkspace('w1')
        await history(2)
        addHook({ label: 'Send', on: 'before-send', do: 'context', text: 'Careful.' })

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: true, compactNowReason: null })
        expect(await compactUtilityNow('p1')).toBe('stored')
    })

    test('(G) S14 leg 2 a workspace with no config leaves Compact now available', async () => {
        setUtilityWorkspace('w1')
        await history(2)

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: true, compactNowReason: null })
        expect(await compactUtilityNow('p1')).toBe('stored')
    })

    test('(G) S14 leg 3 a live run is reported as running, not refused, even when the rules lock', async () => {
        setUtilityWorkspace('w1')
        await history(2)
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.script.main = async () => {
            await gate
            return { type: 'success', result: 'late' }
        }
        const live = sendUtility('p1', 'hang')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        lockHooks()

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: false, compactNowReason: 'running' })

        release()
        await live
    })

    test('(G) S14 leg 4 a config with no hooks block leaves Compact now available', async () => {
        setUtilityWorkspace('w1')
        await history(2)
        const workspace = (DBState.db.utilityWorkspaces as unknown as Array<{ id: string, config?: unknown }>).find((item) => item.id === 'w1')!
        workspace.config = { v: 1, denyTools: 'x' }

        expect(getUtilityCompaction()).toMatchObject({ canCompactNow: true, compactNowReason: null })
        expect(await compactUtilityNow('p1')).toBe('stored')
    })
})

describe('T5: Compact now on a page that cannot save', () => {
    test('(R) T5 a parked page refuses Compact now before any request or write', async () => {
        await history(2)
        const before = JSON.stringify(getSavedConversation(openId()))
        h.parked = true

        expect(await compactUtilityNow('p1')).toBe('page-parked')

        expect(summaryCalls()).toHaveLength(0)
        expect(utilityConversation.compacting).toBe(false)
        expect(utilityConversation.runId).toBeNull()
        expect(JSON.stringify(getSavedConversation(openId()))).toBe(before)
    })

    test('(R) T5b a stopped page refuses with its own value, and stopped wins over parked', async () => {
        await history(2)
        h.stopped = true

        expect(await compactUtilityNow('p1')).toBe('saving-stopped')
        h.parked = true
        expect(await compactUtilityNow('p1')).toBe('saving-stopped')

        expect(summaryCalls()).toHaveLength(0)
    })

    test('(G) a page that can save still compacts', async () => {
        await history(2)

        expect(await compactUtilityNow('p1')).toBe('stored')
    })
})
