// @vitest-environment jsdom

/**
 * The summary a scheduled run makes of a conversation that is too long, through the runner. REAL: the runner, the claim port
 * over the state chain, the conversation engine and writer, the run registry. MOCKED: the byte store (memory), the model
 * request, the context window, the tokenizer of a typed send, `DBState`, the save loop and the clock. The token count of a run
 * is the length of its messages. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ window: 10_000 as number | undefined }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => hoisted.window,
}))
vi.mock('../../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))

import { DBState } from '../../../../stores.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { OpenAIChat } from '../../../index.svelte'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
import { interceptorGuardOf } from '../../../request/interceptorSuppression'
import { readCompaction } from '../../conversations/conversationModel'
import {
    appendUserTurn, conversationBytes, getSavedConversation, settleAssistantTurn, writeRecordField,
} from '../../conversations/conversationStore'
import { usedTokens, readUsage } from '../../conversations/conversationUsage'
import { LOOSE_TOOLS_KEY, resetLooseToolsForTests } from '../../library/looseTools.svelte'
import {
    continueUtility, deleteSavedConversation, openUtilityConversation, reloadOpenConversation, sendUtility, utilityConversation,
} from '../../utilityConversation.svelte'
import { COMPACTION_INSTRUCTIONS, SUMMARY_PREFIX } from '../../utilityPrompt'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { pageRunIdsFor, resetPageRunMirrorForTests } from '../pageRunMirror.svelte'
import { createScheduledRunner, type LoopRun } from '../scheduledRun'
import { abortScheduledRunsForRestore } from '../scheduleClaimRegistry'
import { capMinutesMs } from '../scheduleLedger'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { deleteSchedule, setSchedulePaused, updateSchedule } from '../scheduleStore'
import { ASSISTANT_ID, CONVERSATION_ID, ITEM_ID, NOW, setup, until, type Harness, type SetupOptions } from './scheduledRunHarness'

const SUMMARY = 'SUMMARY of the old talk'
const DAY = 86_400_000

type Arg = {
    formated: OpenAIChat[]
    maxTokens?: number
    usageSink?: (entry: UsageSinkEntry) => void
    [key: string]: unknown
}
type Result = Record<string, unknown>
type Answer = (arg: Arg, signal: AbortSignal) => Promise<Result>

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    hoisted.window = 10_000
    resetPageRunMirrorForTests()
    resetLooseToolsForTests()
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const entry = (tokens: number): UsageSinkEntry => ({ modelKey: 'gpt4o', reported: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
const say = (text: string, tokens = 0, extra: Result = {}): Answer => async (arg) => {
    if (tokens > 0) {
        arg.usageSink?.(entry(tokens))
    }
    return { type: 'success', result: text, ...extra }
}
const serverError = (tokens = 0): Answer => async (arg) => {
    if (tokens > 0) {
        arg.usageSink?.(entry(tokens))
    }
    return { type: 'fail', result: '500', failByServerError: true }
}

const isSummary = (arg: Arg): boolean => arg.formated[0].content === COMPACTION_INSTRUCTIONS
const calls = (): Array<[Arg, string, AbortSignal]> => rig.request.mock.calls as Array<[Arg, string, AbortSignal]>
const summaries = (): Arg[] => calls().map((call) => call[0]).filter(isSummary)
const replies = (): Arg[] => calls().map((call) => call[0]).filter((arg) => !isSummary(arg))

/** Answers each summary and each reply request in turn; the last answer repeats. */
function script(summary: Answer[] = [say(SUMMARY, 300)], reply: Answer[] = [say('Reply.', 200)]): void {
    let s = 0
    let r = 0
    rig.request.mockImplementation(async (arg: Arg, _mode: string, signal: AbortSignal) => isSummary(arg)
        ? await summary[Math.min(s++, summary.length - 1)](arg, signal)
        : await reply[Math.min(r++, reply.length - 1)](arg, signal))
}

/** A summary request held until `release`, after it has reported its usage. */
function heldSummary(tokens = 300) {
    let release: () => void = () => { }
    const wait = new Promise<void>((resolve) => { release = resolve })
    const answer: Answer = async (arg) => {
        arg.usageSink?.(entry(tokens))
        await wait
        return { type: 'success', result: SUMMARY }
    }
    return { answer, release: () => release() }
}

/** Adds one long exchange to the harness conversation. */
function grow(user = 4000, assistant = 4500): void {
    appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'u'.repeat(user), at: NOW - 80_000_000 }, null)
    settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'a'.repeat(assistant), at: NOW - 79_000_000, state: 'done' }, 100_000)
}

async function start(options: SetupOptions = {}, user?: number, assistant?: number): Promise<Harness> {
    h = await setup(options)
    grow(user, assistant)
    h.seams.estimate = async (messages) => messages.reduce((sum, message) => sum + message.content.length, 0)
    return h
}

const saved = () => getSavedConversation(CONVERSATION_ID)!
const turns = () => saved().turns
const compaction = () => readCompaction(saved())
const day = () => (h.file().day as { tokens: number } | undefined)?.tokens ?? 0
const chatTokens = () => usedTokens(readUsage(saved().record.usage))
const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const withoutUsage = (record: unknown): unknown => {
    const rest = copyOf(record) as Record<string, unknown>
    delete rest.usage
    return rest
}

function runView(): ScheduleView {
    const list = readSchedules(DBState.db.utilitySchedules)
    const view = list.kind === 'list' ? list.items.find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === ITEM_ID) : undefined
    if (view === undefined) {
        throw new Error('no schedule')
    }
    return view
}

describe('a run of a long chat summarizes before its message', () => {
    test('T1 the summary covers every stored turn and not the schedule\'s text, then the message and the reply', async () => {
        await start()
        const old = copyOf(turns())
        script()

        await h.runner.trigger()

        expect(calls()).toHaveLength(2)
        const transcript = summaries()[0].formated[1].content
        for (const turn of old) {
            expect(transcript).toContain(turn.content)
        }
        expect(transcript).not.toContain('good morning')
        expect(compaction()).toMatchObject({ summary: SUMMARY, through: 't4', modelKey: 'gpt4o' })
        const sent = replies()[0].formated.map((message) => message.content)
        expect(sent.some((content) => content.includes(SUMMARY_PREFIX) && content.includes(SUMMARY))).toBe(true)
        expect(sent).toContain('good morning')
        expect(sent.join('')).not.toContain('a'.repeat(100))
        expect(turns().slice(0, 4)).toEqual(old)
        expect(turns().slice(4).map((turn) => turn.content)).toEqual(['good morning', 'Reply.'])
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('T2 while the summary is pending nothing is added and the chat shows the run', async () => {
        await start()
        const held = heldSummary()
        script([held.answer])

        const passed = h.runner.trigger()
        await until(() => summaries().length === 1)

        expect(turns()).toHaveLength(4)
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([ITEM_ID])
        held.release()
        await passed
        expect(pageRunIdsFor(CONVERSATION_ID)).toEqual([])
    })

    test('T3 the summary request is the one a typed send makes in the same chat', async () => {
        await start()
        script()
        await h.runner.trigger()
        const scheduled = summaries()[0]
        h.runner.stop()

        await start()
        script()
        expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
        await sendUtility('p1', 'good morning')
        const typed = summaries()[0]

        const rest = (arg: Arg) => ({ ...arg, usageSink: undefined })
        expect(rest(scheduled)).toEqual(rest(typed))
        expect(scheduled.tools).toEqual([])
    })

    test('T25 at 80% with too little to take out the run sends without a summary', async () => {
        await start({ presetExtra: { instructions: 'i'.repeat(7_500) } }, 300, 400)
        script()

        await h.runner.trigger()

        expect(summaries()).toHaveLength(0)
        expect(replies()).toHaveLength(1)
        expect(turns().slice(4).map((turn) => turn.content)).toEqual(['good morning', 'Reply.'])
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('a summary that fails or is ended leaves the chat as it was', () => {
    test.each([
        ['refused', [async (arg: Arg) => { arg.usageSink?.(entry(10)); return { type: 'fail', result: 'no' } }] as Answer[], 1, 10],
        ['empty', [say('', 10)], 1, 10],
        ['over the byte limit', [say('x'.repeat(2_000), 10)], 1, 10],
        ['cut off at its length', [say(SUMMARY, 10, { finishReason: 'length' })], 1, 10],
        ['three server errors', [serverError(10)], 3, 30],
    ])('T4 %s', async (_name, answers, tries, tokens) => {
        await start()
        ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { summaryBytes: 1024 }
        const before = copyOf(saved())
        script(answers)

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'summary', attempts: tries })
        expect(withoutUsage(saved().record)).toEqual(withoutUsage(before.record))
        expect(turns()).toEqual(before.turns)
        expect(replies()).toHaveLength(0)
        expect(day()).toBe(tokens)
        expect(chatTokens()).toBe(tokens)
    })

    test('T5 a server error, then a summary', async () => {
        await start()
        script([serverError(10), say(SUMMARY, 300)])

        await h.runner.trigger()

        expect(h.sleeps).toEqual([20_000])
        expect(summaries()).toHaveLength(2)
        expect(compaction()?.summary).toBe(SUMMARY)
        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 3 })
        expect(day()).toBe(510)
    })

    test.each([
        ['a Stop', 'stopped'], ['the time limit', 'timeout'], ['a restore', 'interrupted'], ['the chat deleted', 'stopped'],
    ])('T6 %s during the summary', async (name, reason) => {
        await start()
        const held = heldSummary()
        script([held.answer])
        const timers = vi.spyOn(globalThis, 'setTimeout')

        const passed = h.runner.trigger()
        await until(() => summaries().length === 1)
        if (name === 'a Stop') {
            abortAllUtilityRuns()
        } else if (name === 'the time limit') {
            const limit = timers.mock.calls.find((call) => call[1] === capMinutesMs(5))
            ;(limit![0] as () => void)()
        } else if (name === 'a restore') {
            abortScheduledRunsForRestore()
        } else {
            await deleteSavedConversation(CONVERSATION_ID, async () => true)
        }
        held.release()
        await passed

        expect(h.ledger()).toMatchObject({ state: 'failed', reason })
        expect(replies()).toHaveLength(0)
        if (name !== 'the chat deleted') {
            expect(compaction()).toBeUndefined()
            expect(turns()).toHaveLength(4)
        }
    })

    test('a Stop while the ticked list is read sends nothing', async () => {
        await start()
        script()
        const read = h.store.read.bind(h.store)
        vi.spyOn(h.store, 'read').mockImplementation(async (key) => {
            if (key === LOOSE_TOOLS_KEY) {
                abortAllUtilityRuns()
            }
            return await read(key)
        })

        await h.runner.trigger()

        expect(calls()).toHaveLength(0)
        expect(turns()).toHaveLength(4)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('T7 a Stop while the day\'s count is written leaves one complete summary and no message', async () => {
        await start()
        script()
        h.seams.port = {
            ...h.port,
            noteAttempt: async (ticket, n, tokens) => {
                abortAllUtilityRuns()
                return await h.port.noteAttempt(ticket, n, tokens)
            },
        }

        await createScheduledRunner(h.seams).trigger()

        expect(compaction()).toMatchObject({ summary: SUMMARY, through: 't4' })
        expect(turns()).toHaveLength(4)
        expect(replies()).toHaveLength(0)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
        expect(day()).toBe(300)
    })
})

describe('tokens and limits', () => {
    test('T8 the summary and the reply are each counted once', async () => {
        await start()
        script()

        await h.runner.trigger()

        expect(day()).toBe(500)
        expect(chatTokens()).toBe(500)
        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 2 })
    })

    test('T8 a failed reply try after the summary is the third attempt', async () => {
        await start()
        script([say(SUMMARY, 300)], [serverError(10), say('Reply.', 200)])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 3 })
        expect(day()).toBe(510)
        expect(chatTokens()).toBe(510)
    })

    test('T9 a summary that reaches the day\'s limit is kept and no message follows', async () => {
        await start({ seed: { caps: { tokensPerDay: 1_000 } } })
        script([say(SUMMARY, 1_200)])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
        expect(day()).toBe(1_200)
        expect(compaction()?.summary).toBe(SUMMARY)
        expect(turns()).toHaveLength(4)
        expect(replies()).toHaveLength(0)
    })

    test('T10 all limits off runs to done', async () => {
        await start({ seed: { caps: { replyTokens: 0, minutes: 0, runsPerDay: 0, tokensPerDay: 0, maxSchedules: 0, lateMinutes: 15 } } })
        script()

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test.each([
        ['one try', () => [say(SUMMARY, 300)], 9_700],
        ['a failed try that used tokens', () => [serverError(10), say(SUMMARY, 300)], 9_690],
    ])('T10 the tool loop is given the day\'s rest less the summary: %s', async (_name, answers, rest) => {
        await start({ seed: { caps: { tokensPerDay: 10_000 } }, itemExtra: { tools: true }, auth: { tools: true, files: false } })
        script(answers())
        let left: number | null | undefined
        h.seams.loopFor = async (run: LoopRun) => {
            left = run.tokensLeft
            return null
        }

        await h.runner.trigger()

        expect(left).toBe(rest)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('T11 the reply limit holds the reply and not the summary', async () => {
        await start({ seed: { caps: { replyTokens: 1_000 } } })
        script()

        await h.runner.trigger()

        expect(summaries()[0].maxTokens).toBe(8192)
        expect(replies()[0].maxTokens).toBe(1_000)
    })

    test('T26 a summary that reaches the chat\'s token cap is kept and the run is skipped', async () => {
        await start()
        ;(saved().record as Record<string, unknown>).cap = { tokens: 250 }
        script()

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
        expect(compaction()?.summary).toBe(SUMMARY)
        expect(turns()).toHaveLength(4)
        expect(replies()).toHaveLength(0)
        expect(day()).toBe(300)
    })

    test('a summary that fills the conversation is kept and the run is skipped', async () => {
        hoisted.window = 70_000
        await start({}, 30_000, 30_000)
        const limit = 64 * 1024
        expect(conversationBytes(saved())).toBeLessThan(limit)
        ;(DBState.db as unknown as { utilityHistoryLimits: unknown }).utilityHistoryLimits = { conversationBytes: limit }
        script([say('S'.repeat(6_000), 300)])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-full' })
        expect(compaction()).toBeDefined()
        expect(turns()).toHaveLength(4)
        expect(day()).toBe(300)
    })
})

describe('no summary without need', () => {
    test('T12 the next day sends no second summary', async () => {
        await start()
        script()
        await h.runner.trigger()

        h.clock.now += DAY
        await h.runner.trigger()

        expect(summaries()).toHaveLength(1)
        expect(replies()).toHaveLength(2)
        expect(h.ledger()).toMatchObject({ state: 'done', slot: '2026-12-20T11:55' })
    })

    test('T14 still over the window after the summary: skipped, the summary kept, and no request the next day', async () => {
        await start({ presetExtra: { instructions: 'i'.repeat(10_500) } }, 1_500, 1_500)
        script()

        await h.runner.trigger()

        expect(calls()).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long' })
        expect(compaction()?.summary).toBe(SUMMARY)
        expect(turns()).toHaveLength(4)
        expect(day()).toBe(300)

        h.clock.now += DAY
        await h.runner.trigger()

        expect(calls()).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long', slot: '2026-12-20T11:55' })
    })
})

describe('the stored chat and the open view', () => {
    const viewMatchesStore = () => expect(utilityConversation.compaction).toEqual(compaction() ?? null)

    async function openRun(options: SetupOptions = {}) {
        await start(options)
        writeRecordField(CONVERSATION_ID, { key: 'lastPrompt', value: { tokens: 9, source: 'estimate' } })
        expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
    }

    test('T16 the open chat shows the summary that was stored', async () => {
        await openRun()
        script()

        await h.runner.trigger()

        expect(compaction()?.summary).toBe(SUMMARY)
        viewMatchesStore()
        expect(utilityConversation.lastPrompt).toBeNull()
    })

    test('T16 a summary written during the request stays, and its tokens are still counted', async () => {
        await openRun()
        const other = { summary: 'OTHER summary', through: 't2', createdAt: 1, modelKey: 'gpt4o' }
        script([async (arg) => {
            writeRecordField(CONVERSATION_ID, { key: 'compaction', value: other })
            reloadOpenConversation(CONVERSATION_ID)
            arg.usageSink?.(entry(300))
            return { type: 'success', result: SUMMARY }
        }])

        await h.runner.trigger()

        expect(compaction()).toEqual(other)
        viewMatchesStore()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(day()).toBe(500)
    })

    test('T16b the open chat shows the summary of a run that ends before its message', async () => {
        await openRun({ seed: { caps: { tokensPerDay: 1_000 } } })
        script([say(SUMMARY, 1_200)])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
        expect(compaction()?.summary).toBe(SUMMARY)
        viewMatchesStore()
        expect(utilityConversation.lastPrompt).toBeNull()
    })

    test.each([
        ['paused', () => setSchedulePaused(runView(), true), 'paused'],
        ['edited', () => updateSchedule(runView(), (copy) => { copy.text = 'edited' }, NOW), 'changed'],
        ['deleted', () => deleteSchedule(runView()), 'changed'],
    ])('T17 the schedule %s during the summary', async (_name, change, reason) => {
        await start()
        script([async (arg) => {
            expect(change()).toMatchObject({ ok: true })
            arg.usageSink?.(entry(300))
            return { type: 'success', result: SUMMARY }
        }])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'skipped', reason })
        expect(turns()).toHaveLength(4)
        expect(replies()).toHaveLength(0)
        expect(compaction()?.summary).toBe(SUMMARY)
    })

    test('T17 a page hidden during the summary goes on', async () => {
        await start()
        script([async () => {
            h.visible.value = false
            return { type: 'success', result: SUMMARY }
        }])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('T18 the plugin limits of the summary', () => {
    test.each([
        ['a Hybrid chat', { conversationExtra: { mode: 'hybrid' } }, false, 'allowed-only', 'allowed-only'],
        ['a bound chat', { conversationExtra: { assistantId: ASSISTANT_ID } }, false, 'allowed-only', 'allowed-only'],
        ['an unbound chat with a skill ticked', {}, true, 'allowed-only', null],
        ['a plain unbound chat', {}, false, null, null],
    ])('%s', async (_name, options, ticked, summary, reply) => {
        await start(options as SetupOptions)
        ;(DBState.db as unknown as { utilityAssistants: unknown[] }).utilityAssistants = [{ v: 1, id: ASSISTANT_ID, name: 'A', presetId: 'p1', memory: false }]
        if (ticked) {
            h.store.files.set(LOOSE_TOOLS_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, enabledSkills: [{ src: 'bundled', id: 'x', hash: 'h', at: 1 }] })))
        }
        const guards: Array<[boolean, unknown]> = []
        script([async (_arg, signal) => { guards.push([true, interceptorGuardOf(signal)]); return { type: 'success', result: SUMMARY } }],
            [async (_arg, signal) => { guards.push([false, interceptorGuardOf(signal)]); return { type: 'success', result: 'Reply.' } }])

        await h.runner.trigger()

        expect(guards).toEqual([[true, summary], [false, reply]])
    })
})

const FIRST = { summary: 'FIRST SUMMARY', through: 't2', createdAt: 1, modelKey: 'gpt4o' }

/** The harness chat with an earlier summary, one long exchange after it and a last reply that offers Continue. */
async function startCapped(options: SetupOptions = {}): Promise<Harness> {
    await start(options)
    writeRecordField(CONVERSATION_ID, { key: 'compaction', value: FIRST })
    appendUserTurn(CONVERSATION_ID, { id: 't5', role: 'user', content: 'q'.repeat(200), at: NOW - 70_000_000 }, null)
    settleAssistantTurn(CONVERSATION_ID, { id: 't6', role: 'assistant', content: 'c'.repeat(300), at: NOW - 69_000_000, state: 'failed', error: 'rounds', capped: 'rounds' }, 100_000)
    return h
}

describe('a last reply that offers Continue is not summarized', () => {
    test('Continue after a summary whose run ended before its message sends that summary', async () => {
        await startCapped({ seed: { caps: { tokensPerDay: 1_000 } } })
        script([say(SUMMARY, 1_200)])

        await h.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
        expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
        rig.request.mockClear()
        script()
        // No window: the send makes no summary of its own, so what it sends is what the run left.
        hoisted.window = undefined
        await continueUtility('p1')

        expect(summaries()).toHaveLength(0)

        const sent = replies()[0].formated.map((message) => message.content).join('\n')
        expect(sent).toContain(SUMMARY)
        expect(sent).not.toContain('u'.repeat(100))
        expect(sent).not.toContain('a'.repeat(100))
        expect(sent).toContain('q'.repeat(200))
        expect(compaction()).toMatchObject({ summary: SUMMARY, through: 't4' })
        expect(turns().map((turn) => turn.id)).toContain('t4')
        expect(turns().map((turn) => turn.id)).not.toContain('t6')
        expect(utilityConversation.compaction).toEqual(compaction())
        expect(utilityConversation.turnMeta.map((meta) => meta.id)).toEqual(turns().map((turn) => turn.id))
    })

    test('a run that goes through sends the pair in full beside the summary', async () => {
        await startCapped()
        script()

        await h.runner.trigger()

        const transcript = summaries()[0].formated[1].content
        expect(transcript).not.toContain('q'.repeat(100))
        const sent = replies()[0].formated.map((message) => message.content)
        expect(sent.some((content) => content.includes(SUMMARY))).toBe(true)
        expect(sent).toContain('q'.repeat(200))
        expect(sent.some((content) => content.includes('c'.repeat(300)))).toBe(true)
        expect(sent).toContain('good morning')
        expect(sent.join('')).not.toContain('a'.repeat(100))
        expect(compaction()).toMatchObject({ through: 't4' })
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('the summary request of a run', () => {
    test('a second summary folds in the first', async () => {
        await start()
        writeRecordField(CONVERSATION_ID, { key: 'compaction', value: FIRST })
        script()

        await h.runner.trigger()

        const request = JSON.stringify(summaries()[0].formated)
        expect(request).toContain('FIRST SUMMARY')
        expect(request).not.toContain('earlier question')
    })

    test('a Stop reaches the pending request', async () => {
        await start()
        let aborted = false
        let release: () => void = () => { }
        script([async (_arg, signal) => {
            signal.addEventListener('abort', () => { aborted = true })
            await new Promise<void>((resolve) => { release = resolve })
            return { type: 'success', result: SUMMARY }
        }])

        const passed = h.runner.trigger()
        await until(() => summaries().length === 1)
        abortAllUtilityRuns()
        const reached = aborted
        release()
        await passed

        expect(reached).toBe(true)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('a Stop while a failed try is counted counts its tokens once and asks no more', async () => {
        await start()
        script([serverError(10), say(SUMMARY, 300)])
        h.seams.port = {
            ...h.port,
            noteAttempt: async (ticket, n, tokens) => {
                abortAllUtilityRuns()
                return await h.port.noteAttempt(ticket, n, tokens)
            },
        }

        await createScheduledRunner(h.seams).trigger()

        expect(summaries()).toHaveLength(1)
        expect(day()).toBe(10)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('a failed usage meter marks the text as cut', async () => {
        await start()
        script([async (arg) => {
            arg.usageMeter = { failed: () => true }
            arg.usageSink?.(entry(10))
            return { type: 'success', result: SUMMARY }
        }])

        await h.runner.trigger()

        expect(compaction()).toBeUndefined()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'summary' })
    })
})
