// @vitest-environment jsdom

/**
 * The summary the Node runner makes of a conversation that is too long, through the runner. REAL: the runner, the claim port over
 * the state chain, the conversation engine and writer, the run registry, the reader of what waits on the server. MOCKED: the byte
 * store (memory), the model request, the context window, `DBState`, the save loop, the clock. The server's outbox is a map that
 * keeps the bytes the runner posted and serves them back to the reader. The token count of a run is the length of its messages.
 * Synthetic data only.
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

import { sha256Hex } from '../../../../assetHash'
import { DBState } from '../../../../stores.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { OpenAIChat } from '../../../index.svelte'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
import { readCompaction } from '../../conversations/conversationModel'
import { appendUserTurn, getSavedConversation, settleAssistantTurn, writeRecordField } from '../../conversations/conversationStore'
import { readUsage, usedTokens } from '../../conversations/conversationUsage'
import { continueUtility, openUtilityConversation } from '../../utilityConversation.svelte'
import { COMPACTION_INSTRUCTIONS, SUMMARY_PREFIX } from '../../utilityPrompt'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createScheduledRunner, type NodeAppendAnswer, type NodeRunnerSeams, type ScheduledRunSeams } from '../scheduledRun'
import { abortScheduledRunsForRestore } from '../scheduleClaimRegistry'
import { capMinutesMs } from '../scheduleLedger'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { schedRecordKey } from '../scheduleRecordKey'
import { setSchedulePaused } from '../scheduleStore'
import { createWaitingReplies } from '../waitingReplies'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT, setup, until, type Harness, type SetupOptions } from './scheduledRunHarness'

const SUMMARY = 'SUMMARY of the old talk'
const DAY = 86_400_000

type Arg = {
    formated: OpenAIChat[]
    previewBody?: boolean
    usageSink?: (entry: UsageSinkEntry) => void
}
type Result = Record<string, unknown>
type Answer = (arg: Arg, signal: AbortSignal) => Promise<Result>

type Post = { headerLine: string, header: Record<string, any>, body: Buffer }

let h: Harness
let runner: ReturnType<typeof createScheduledRunner>
let posts: Post[] = []
const outbox = new Map<string, Post>()
/** What the next appends answer; then every append stores. `throw` is no answer, kept while it is the last one. */
let answers: Array<NodeAppendAnswer | 'throw'> = []
let onStored: ((post: Post) => void) | null = null

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    hoisted.window = 10_000
    posts = []
    outbox.clear()
    answers = []
    onStored = null
})

afterEach(() => {
    runner?.stop()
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
const calls = (): Arg[] => (rig.request.mock.calls as unknown as Array<[Arg]>).map((call) => call[0]).filter((arg) => arg.previewBody !== true)
const summaries = (): Arg[] => calls().filter(isSummary)
const replies = (): Arg[] => calls().filter((arg) => !isSummary(arg))
/** What request `arg` says after the instructions. */
const sent = (arg: Arg): string[] => arg.formated.slice(1).map((message) => message.content)
const holdsSummary = (arg: Arg, text = SUMMARY): number => sent(arg).filter((content) => content.includes(SUMMARY_PREFIX) && content.includes(text)).length

function script(summary: Answer[] = [say(SUMMARY, 300)], reply: Answer[] = [say('Reply.', 200)]): void {
    let s = 0
    let r = 0
    rig.request.mockImplementation(async (arg: Arg, _mode: string, signal: AbortSignal) => {
        if (arg.previewBody === true) {
            return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
        }
        return isSummary(arg)
            ? await summary[Math.min(s++, summary.length - 1)](arg, signal)
            : await reply[Math.min(r++, reply.length - 1)](arg, signal)
    })
}

/** Adds one exchange to the harness conversation. */
function grow(user = 4000, assistant = 4500, ids: [string, string] = ['t3', 't4'], letters: [string, string] = ['u', 'a']): void {
    appendUserTurn(CONVERSATION_ID, { id: ids[0], role: 'user', content: letters[0].repeat(user), at: NOW - 80_000_000 }, null)
    settleAssistantTurn(CONVERSATION_ID, { id: ids[1], role: 'assistant', content: letters[1].repeat(assistant), at: NOW - 79_000_000, state: 'done' }, 100_000)
}

/** The Node runner over the harness conversation, grown by one exchange. */
async function start(options: SetupOptions = {}, user?: number, assistant?: number): Promise<void> {
    h = await setup(options)
    grow(user, assistant)
    const node: NodeRunnerSeams = {
        append: async (headerLine, body64) => {
            const post: Post = { headerLine, header: JSON.parse(headerLine) as Record<string, any>, body: Buffer.from(body64, 'base64') }
            posts.push(post)
            const answer = answers.length === 1 && answers[0] === 'throw' ? answers[0] : answers.shift()
            if (answer === 'throw') {
                throw new Error('network')
            }
            if (answer !== undefined && answer.status !== 200) {
                return answer
            }
            outbox.set(post.header.key as string, post)
            onStored?.(post)
            return answer ?? { status: 200, code: null }
        },
        outboxFull: async () => false,
        restoreGen: async () => 0,
        plugins: async () => 'go',
        baselineStamp: () => ({ known: true, stamp: 'stamp-1' }),
        waitingReplies: createWaitingReplies({
            list: async () => ({
                status: 200,
                body: { restoreGen: 0, next: null, items: [...outbox.values()].map(({ header }) => ({ key: header.key, class: 'deliver', header })) },
            }),
            body: async (key, offset, len) => {
                const body = outbox.get(key)!.body
                return { status: 200, body: { b64: body.subarray(offset, offset + len).toString('base64'), total: body.length } }
            },
            stamp: () => ({ known: true, stamp: 'stamp-1' }),
            runIds: () => new Set([ITEM_ID]),
            saved: getSavedConversation,
            currentTree: async (judge) => ({ current: true, value: judge() }),
            sleep: async () => { },
            now: () => h.clock.now,
        }),
    }
    const seams: ScheduledRunSeams = {
        ...h.seams,
        estimate: async (messages) => messages.reduce((sum, message) => sum + message.content.length, 0),
        nodeRunner: node,
        storeKind: async () => 'node',
        sleep: async (ms) => { h.sleeps.push(ms); h.clock.now += ms },
    }
    runner = createScheduledRunner(seams)
}

const saved = () => getSavedConversation(CONVERSATION_ID)!
const snapshot = (): string => JSON.stringify(saved())
const day = () => (h.file().day as { tokens: number } | undefined)?.tokens ?? 0
const chatTokens = () => usedTokens(readUsage(saved().record.usage))
const kinds = (): string[] => posts.map((post) => post.header.kind as string)
const summaryPost = (): Post => posts.find((post) => post.header.kind === 'summary')!
const nextDay = (): void => { h.clock.now += DAY }

function runView(): ScheduleView {
    const list = readSchedules(DBState.db.utilitySchedules)
    const view = list.kind === 'list' ? list.items.find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === ITEM_ID) : undefined
    if (view === undefined) {
        throw new Error('no schedule')
    }
    return view
}

/** The digest of what a summary that folds in nothing and covers `turns` read. */
const basisOfTurns = async (turns: Array<{ id: string, role: string, content: unknown, state?: string, error?: string }>): Promise<string> =>
    await sha256Hex(new TextEncoder().encode(JSON.stringify([null, turns.map((turn) => [turn.id, turn.role, turn.content, turn.state ?? null, turn.error ?? null])])))

describe('a run of a long chat on the Node runner', () => {
    test('R1 the summary is posted as a record of its own, then the reply over it, and the conversation is unchanged', async () => {
        await start()
        const before = snapshot()
        const covered = saved().turns.map(({ id, role, content, state, error }) => ({ id, role, content, state, error }))
        script()

        await runner.trigger()

        expect(kinds()).toEqual(['summary', 'reply'])
        const basis = await basisOfTurns(covered)
        const key = schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 9 as 1)
        expect(summaryPost().headerLine).toBe(`{"v":1,"kind":"summary","key":"${key}","restoreGen":0,"at":${NOW},"needs":["summary"],"bodyBytes":${SUMMARY.length},`
            + `"blob":{"kind":"sched-summary","v":1,"conversationId":"c1","through":"t4","basis":"${basis}","createdAt":${NOW},"modelKey":"gpt4o",`
            + '"usage":{"input":300,"output":0,"cacheRead":0,"cacheWrite":0}}}')
        expect(summaryPost().body.toString('utf8')).toBe(SUMMARY)
        expect(holdsSummary(replies()[0])).toBe(1)
        expect(sent(replies()[0]).join('')).not.toContain('a'.repeat(100))
        expect(sent(replies()[0])).toContain('good morning')
        expect(Object.keys(posts[1].header)).toEqual(['v', 'kind', 'key', 'restoreGen', 'at', 'bodyBytes', 'blob'])
        expect(Object.keys(posts[1].header.blob)).toEqual(['kind', 'v', 'id', 'slot', 'slotAt', 'conversationId', 'stamp', 'text', 'preset', 'format', 'readRule'])
        expect(posts[1].header.key).not.toBe(key)
        expect(snapshot()).toBe(before)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('R2 the next day reads the waiting summary and pays nothing for it', async () => {
        await start()
        script()
        await runner.trigger()

        nextDay()
        await runner.trigger()

        expect(summaries()).toHaveLength(1)
        expect(replies()).toHaveLength(2)
        expect(holdsSummary(replies()[1])).toBe(1)
        expect(sent(replies()[1]).slice(-3)).toEqual(['good morning', 'Reply.', 'good morning'])
        expect(sent(replies()[1]).join('')).not.toContain('a'.repeat(100))
        expect(h.ledger()).toMatchObject({ state: 'done', slot: '2026-12-20T11:55' })
    })

    test('R2b a second summary folds in the waiting one and covers only what came after it', async () => {
        await start()
        script([say(SUMMARY, 300), say('SECOND', 300)])
        await runner.trigger()
        grow(4000, 4500, ['t5', 't6'], ['q', 'c'])

        nextDay()
        await runner.trigger()

        expect(summaries()).toHaveLength(2)
        const request = JSON.stringify(summaries()[1].formated)
        expect(request).toContain(SUMMARY)
        expect(request).toContain('c'.repeat(100))
        expect(request).not.toContain('a'.repeat(100))
        expect(holdsSummary(replies()[1], 'SECOND')).toBe(1)
        expect(sent(replies()[1]).join('')).not.toContain('c'.repeat(100))
    })

    test('R3 a summary kept by a run that ended at the day\'s limit is used by the next one', async () => {
        await start({ seed: { caps: { tokensPerDay: 1_000 } } })
        script([say(SUMMARY, 1_200)])

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
        expect(kinds()).toEqual(['summary'])
        expect(replies()).toHaveLength(0)
        expect(day()).toBe(1_200)

        nextDay()
        await runner.trigger()

        expect(summaries()).toHaveLength(1)
        expect(holdsSummary(replies()[0])).toBe(1)
        expect(sent(replies()[0]).join('')).not.toContain('a'.repeat(100))
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('R4 waiting replies count toward the 80% test and are never covered', async () => {
        const reply = 'r'.repeat(4_000)
        await start({}, 2_500, 2_500)
        script([say(SUMMARY, 300)], [say(reply, 200), say('Reply.', 200)])
        await runner.trigger()
        expect(summaries()).toHaveLength(0)

        nextDay()
        await runner.trigger()

        expect(summaries()).toHaveLength(1)
        expect(summaryPost().header.blob.through).toBe('t4')
        expect(JSON.stringify(summaries()[0].formated)).not.toContain('r'.repeat(100))
        expect(holdsSummary(replies()[1])).toBe(1)
        expect(sent(replies()[1])).toContain(reply)
        expect(sent(replies()[1]).join('')).not.toContain('a'.repeat(100))
    })

    test('R5 a last pair that offers Continue stays out of the summary and goes with the request', async () => {
        await start()
        appendUserTurn(CONVERSATION_ID, { id: 't5', role: 'user', content: 'q'.repeat(200), at: NOW - 70_000_000 }, null)
        settleAssistantTurn(CONVERSATION_ID, { id: 't6', role: 'assistant', content: 'c'.repeat(300), at: NOW - 69_000_000, state: 'failed', error: 'rounds', capped: 'rounds' }, 100_000)
        script()

        await runner.trigger()

        expect(summaryPost().header.blob.through).toBe('t4')
        expect(JSON.stringify(summaries()[0].formated)).not.toContain('q'.repeat(100))
        expect(sent(replies()[0])).toContain('q'.repeat(200))
        expect(sent(replies()[0]).some((content) => content.includes('c'.repeat(300)))).toBe(true)
    })

    test('R13 a last user turn without a reply stays out of the summary, and Continue after it keeps the summary usable', async () => {
        await start()
        appendUserTurn(CONVERSATION_ID, { id: 't5', role: 'user', content: 'q'.repeat(200), at: NOW - 70_000_000 }, null)
        script()

        await runner.trigger()

        const blob = summaryPost().header.blob
        expect(blob.through).toBe('t4')
        expect(JSON.stringify(summaries()[0].formated)).not.toContain('q'.repeat(100))
        expect(sent(replies()[0])).toContain('q'.repeat(200))

        writeRecordField(CONVERSATION_ID, { key: 'compaction', value: { summary: SUMMARY, through: 't4', createdAt: blob.createdAt, modelKey: 'gpt4o' } })
        settleAssistantTurn(CONVERSATION_ID, { id: 't6', role: 'assistant', content: 'c'.repeat(300), at: NOW - 69_000_000, state: 'failed', error: 'rounds', capped: 'rounds' }, 100_000)
        expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
        rig.request.mockClear()
        script()
        // No window: the send makes no summary of its own.
        hoisted.window = undefined
        await continueUtility('p1')

        expect(holdsSummary(replies()[0])).toBe(1)
        expect(sent(replies()[0]).join('')).not.toContain('a'.repeat(100))
        expect(readCompaction(saved())).toMatchObject({ through: 't4' })
    })

    test('R13 a long unanswered turn does not make a summary worth it', async () => {
        await start({}, 300, 400)
        appendUserTurn(CONVERSATION_ID, { id: 't5', role: 'user', content: 'q'.repeat(8_000), at: NOW - 70_000_000 }, null)
        script()

        await runner.trigger()

        expect(summaries()).toHaveLength(0)
        expect(sent(replies()[0])).toContain('q'.repeat(8_000))
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test.each([
        ['stores it', true],
        ['drops it', false],
    ])('R14 a page %s between the post and the reply request', async (_name, stores) => {
        await start()
        script()
        onStored = (post) => {
            if (post.header.kind !== 'summary') {
                return
            }
            outbox.delete(post.header.key as string)
            if (stores) {
                writeRecordField(CONVERSATION_ID, { key: 'compaction', value: { summary: SUMMARY, through: 't4', createdAt: post.header.blob.createdAt, modelKey: 'gpt4o' } })
            } else {
                // The page dropped it: a covered turn is not what the summary read.
                saved().turns[3].content = 'z'.repeat(400)
            }
        }

        await runner.trigger()

        expect(holdsSummary(replies()[0])).toBe(stores ? 1 : 0)
        expect(sent(replies()[0]).join('').includes('a'.repeat(100))).toBe(false)
        expect(sent(replies()[0]).includes('z'.repeat(400))).toBe(!stores)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('a summary that fails or is ended sends no reply request', () => {
    test.each([
        ['refused', [async (arg: Arg) => { arg.usageSink?.(entry(10)); return { type: 'fail', result: 'no' } }] as Answer[], 1, 10],
        ['empty', [say('', 10)], 1, 10],
        ['cut off at its length', [say(SUMMARY, 10, { finishReason: 'length' })], 1, 10],
        ['three server errors', [serverError(10)], 3, 30],
    ])('R6 %s', async (_name, fails, tries, tokens) => {
        await start()
        const before = snapshot()
        script(fails)

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'summary', attempts: tries })
        expect(posts).toHaveLength(0)
        expect(replies()).toHaveLength(0)
        expect(day()).toBe(tokens)
        expect(snapshot()).toBe(before)
    })

    test.each([
        ['a Stop', 'stopped'], ['the time limit', 'timeout'], ['a restore', 'interrupted'],
    ])('R6 %s during the request', async (name, reason) => {
        await start()
        let release: () => void = () => { }
        script([async (arg) => {
            arg.usageSink?.(entry(10))
            await new Promise<void>((resolve) => { release = resolve })
            return { type: 'success', result: SUMMARY }
        }])
        const timers = vi.spyOn(globalThis, 'setTimeout')

        const passed = runner.trigger()
        await until(() => summaries().length === 1)
        if (name === 'a Stop') {
            abortAllUtilityRuns()
        } else if (name === 'the time limit') {
            const limit = timers.mock.calls.find((call) => call[1] === capMinutesMs(5))
            ;(limit![0] as () => void)()
        } else {
            abortScheduledRunsForRestore()
        }
        release()
        await passed

        expect(h.ledger()).toMatchObject({ state: 'failed', reason })
        expect(posts).toHaveLength(0)
        expect(replies()).toHaveLength(0)
        if (name !== 'a restore') {
            expect(day()).toBe(10)
        }
    })

    test.each([
        ['a full outbox', [{ status: 409, code: 'schedule-outbox-full' }], 'summary'],
        ['a refusal', [{ status: 400, code: null }], 'summary'],
        ['no answer before the window ends', ['throw'], 'summary'],
        ['a restore', [{ status: 409, code: 'schedule-outbox-stale' }], 'interrupted'],
    ] as const)('R7 %s of the record', async (_name, answered, reason) => {
        await start()
        answers = [...answered]
        script()

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason })
        expect(posts.length).toBeGreaterThan(0)
        expect(kinds().every((kind) => kind === 'summary')).toBe(true)
        expect(replies()).toHaveLength(0)
        expect(day()).toBe(300)
    })

    test.each([
        ['a server error, then stored', [{ status: 500, code: null }], 3],
        ['exists', [{ status: 200, code: null }], 2],
    ] as const)('R7 %s: the run goes on with the same bytes', async (_name, answered, appends) => {
        await start()
        answers = [...answered]
        script()

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(posts).toHaveLength(appends)
        const tries = posts.filter((post) => post.header.kind === 'summary')
        expect(new Set(tries.map((post) => post.headerLine + post.body.toString('base64'))).size).toBe(1)
        expect(replies()).toHaveLength(1)
    })
})

describe('tokens and limits of a summary on the Node runner', () => {
    test('R8 the summary and the reply are each counted once, each in its own record', async () => {
        await start()
        script()

        await runner.trigger()

        expect(day()).toBe(500)
        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 2 })
        expect(summaryPost().header.blob.usage.input).toBe(300)
        expect(posts[1].header.blob.readRule.usage.input).toBe(200)
        expect(chatTokens()).toBe(0)
    })

    test('R8 the tokens of a failed first try are in the summary\'s record too', async () => {
        await start()
        script([serverError(10), say(SUMMARY, 300)])

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 3 })
        expect(day()).toBe(510)
        expect(summaryPost().header.blob.usage.input).toBe(310)
        expect(posts[1].header.blob.readRule.usage.input).toBe(200)
    })

    test('E4 the reply record\'s delivery window ends where the run\'s own minutes do, the summary\'s time included', async () => {
        await start({ seed: { caps: { minutes: 1 } } })
        answers = [{ status: 200, code: null }, 'throw']
        script([async () => {
            h.clock.now += 50_000
            return { type: 'success', result: SUMMARY }
        }])

        await runner.trigger()

        expect(kinds()[0]).toBe('summary')
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(h.clock.now - NOW).toBeGreaterThanOrEqual(60_000)
        expect(h.clock.now - NOW).toBeLessThan(80_000)
    })

    test('R9 a summary that reaches the chat\'s token cap is kept and the run is skipped', async () => {
        await start()
        ;(saved().record as Record<string, unknown>).cap = { tokens: 250 }
        script()

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
        expect(kinds()).toEqual(['summary'])
        expect(replies()).toHaveLength(0)
        expect(day()).toBe(300)
    })

    test('R10 still over the window with the summary: skipped, the record kept, and no request the next day', async () => {
        await start({ presetExtra: { instructions: 'i'.repeat(10_500) } }, 1_500, 1_500)
        script()

        await runner.trigger()

        expect(calls()).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long' })
        expect(kinds()).toEqual(['summary'])
        expect(day()).toBe(300)

        nextDay()
        await runner.trigger()

        expect(calls()).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long', slot: '2026-12-20T11:55' })
        // Skipped before the claim: the waiting summary is not planned again.
        expect(h.ledger()).not.toHaveProperty('attempts')
    })

    test('R10 a schedule paused during the summary: skipped, the record kept', async () => {
        await start()
        script([async (arg) => {
            expect(setSchedulePaused(runView(), true)).toMatchObject({ ok: true })
            arg.usageSink?.(entry(300))
            return { type: 'success', result: SUMMARY }
        }])

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'paused' })
        expect(kinds()).toEqual(['summary'])
        expect(replies()).toHaveLength(0)
    })

    test('R11 at 80% with too little to take out the run sends without a summary', async () => {
        await start({ presetExtra: { instructions: 'i'.repeat(7_500) } }, 300, 400)
        script()

        await runner.trigger()

        expect(summaries()).toHaveLength(0)
        expect(replies()).toHaveLength(1)
        expect(kinds()).toEqual(['reply'])
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('G1 at the window with nothing to gain: skipped with no claim and no request', async () => {
        await start({ presetExtra: { instructions: 'i'.repeat(11_000) } }, 100, 100)
        script()

        await runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long' })
        expect(h.ledger()).not.toHaveProperty('attempts')
        expect(calls()).toHaveLength(0)
        expect(posts).toHaveLength(0)
    })
})
