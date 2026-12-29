// @vitest-environment jsdom

/**
 * The Node runner's run path (D-5, D-11, D-12): the run takes the delivery seam instead of writing the conversation, the reply
 * goes to the outbox before `done`, and the pre-claim skips (a plugin model no allowed plugin answers, key reference, stamp, full outbox) claim nothing.
 * REAL: the runner, the claim port over the state chain, the conversation writer. FAKE: the model request (a seam), the outbox
 * (a recording `append`), the clock and the sleeps.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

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
// The server route of a picked MCP server is a scripted one; only the tests that open a run's servers reach it.
vi.mock('../../../../network/untrustedFetch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../network/untrustedFetch')>()),
    libraryNativeFetch: (await import('./runServicesRig')).fetchSeam,
    nodeLibraryCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0 }),
    nodeLibraryAvailable: async () => true,
}))

// The catalog is not loaded here; a window the runner knows lets a row find a request too long.
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))

import { LLMFormat, LLMProvider, LLMTokenizer } from '../../../../model/modellist'
import { customV3ProviderMetaStore } from '../../../../plugins/apiV3/v3.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { getSavedConversation, importScheduledPair } from '../../conversations/conversationStore'
import { addUsageTo } from '../../utilityConversation.svelte'
import { readBlob, scheduledPairOf } from '../scheduleIntake'
import { createWaitingReplies, type WaitingSeams } from '../waitingReplies'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createScheduledRunner, SCHEDULE_GRACE_MS, type NodeAppendAnswer, type NodeRunnerSeams, type RunLoop, type ScheduledRunSeams } from '../scheduledRun'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import { schedRecordKey } from '../scheduleRecordKey'
import { newToolFreeLoop } from '../../utilityConversation.svelte'
import { advertisedFor } from '../../advertisedFor'
import { newToolLoop } from '../../../request/toolLoop'
import type { LoopRun } from '../scheduledRun'
import { HEADER_LINE_BYTES, type ToolsReport } from '../schedTools'
import { CONVERSATION_ID, ITEM_ID, SLOT, SLOT_AT, setup, streamOf, type Harness, type SetupOptions } from './scheduledRunHarness'
import { outboxAppend, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { addHttp, armOf, originOf, resetWire, streamable, urlOf, wire } from './runServicesRig'
import { labelledTurn, promptTurnsAfter, shownTurnOf } from '../../utilityConversation.svelte'
import { DBState } from '../../../../stores.svelte'
import { forgetUnusableNodeCaps, setNodeCapsLimit, setNodeCapsSourceForTests } from '../../../../storage/nodeStorage'
import { createFolderBackend } from '../../../mcp/folder/folderBackend'
import { setNodeFolderRequestLimit, setNodeFolderSourceForTests } from '../../../mcp/folder/folderBackendNode'
import { resetFolderConsentForTests } from '../../../mcp/folder/folderConsent'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { scheduleRunModel } from '../scheduleRunTarget'
import { createSchedule } from '../scheduleStore'
import { unattendedLoopFor } from '../unattendedRun'

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    // The id shape and format a v3 ddProvider registers; an unregistered pluginmodel::: id ends the slot skipped: preset.
    customV3ProviderMetaStore.length = 0
    customV3ProviderMetaStore.push({
        id: 'pluginmodel:::fake', name: 'Fake', shortName: 'Fake', fullName: 'Fake', internalID: 'pluginmodel:::fake', provider: LLMProvider.AsIs,
        format: LLMFormat.Plugin, flags: [], parameters: [], tokenizer: LLMTokenizer.Unknown,
    })
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

type Rig = {
    runner: ReturnType<typeof createScheduledRunner>
    appends: Array<{ headerLine: string, body64: string, ledgerAtAppend: unknown }>
    answers: Array<NodeAppendAnswer | 'throw'>
    request: ReturnType<typeof vi.fn>
    claims: ReturnType<typeof vi.fn>
    previews: string[]
    node: NodeRunnerSeams
}

/** A Node runner over the harness: a recording outbox, a request seam that answers a preview with `previewHeaders` and a run with `text`. */
async function nodeRig(options: SetupOptions = {}, config: {
    text?: string, finishReason?: string, previewHeaders?: Record<string, string>, stamp?: boolean, full?: boolean | null, restoreGen?: number | null, loopFor?: ScheduledRunSeams['loopFor'],
    failFirst?: number, settleFailures?: number, onRequest?: () => void, onAppend?: (call: number) => void,
    noteAttemptFails?: boolean, armUnreadableAfterClaim?: boolean,
    plugins?: NodeRunnerSeams['plugins'], waiting?: NodeRunnerSeams['waitingReplies'], estimate?: ScheduledRunSeams['estimate'], onClaim?: () => void, restoreGenNow?: () => number,
} = {}): Promise<Rig> {
    h = await setup(options)
    const appends: Rig['appends'] = []
    const answers: Rig['answers'] = []
    const previews: string[] = []
    let runs = 0
    const request = vi.fn(async (_copy: unknown, rest: { previewBody?: boolean }) => {
        if (rest.previewBody === true) {
            const preview = JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: config.previewHeaders ?? { authorization: 'Bearer plain' }, body: {} })
            previews.push(preview)
            return { type: 'success', result: preview }
        }
        runs += 1
        config.onRequest?.()
        if (config.failFirst !== undefined && runs <= config.failFirst) {
            return { type: 'fail', result: 'boom', failByServerError: true }
        }
        if (config.finishReason !== undefined) {
            return { type: 'success', result: config.text ?? 'Good morning!', finishReason: config.finishReason }
        }
        return streamOf([config.text ?? 'Good morning!'])
    })
    const node: NodeRunnerSeams = {
        append: async (headerLine, body64) => {
            appends.push({ headerLine, body64, ledgerAtAppend: h.ledger() })
            config.onAppend?.(appends.length)
            const answer = answers.length === 0 ? { status: 200, code: null } : answers.shift()!
            if (answer === 'throw') {
                throw new Error('network')
            }
            return answer
        },
        outboxFull: async () => (config.full === undefined ? false : config.full),
        restoreGen: async () => config.restoreGenNow?.() ?? (config.restoreGen === undefined ? 0 : config.restoreGen),
        plugins: config.plugins ?? (async () => 'go'),
        ...(config.waiting === undefined ? {} : { waitingReplies: config.waiting }),
        baselineStamp: () => (config.stamp === false ? { known: false } : { known: true, stamp: 'stamp-1' }),
    }
    let claimed = false
    const claims = vi.fn(async (...args: Parameters<ScheduledRunSeams['port']['claim']>) => {
        const answer = await h.port.claim(...args)
        claimed = true
        config.onClaim?.()
        return answer
    })
    let settleFailures = config.settleFailures ?? 0
    // A settle the server could not take: the answer the port gives for a write that failed.
    const settle: ScheduledRunSeams['port']['settle'] = async (ticket, decide) => {
        if (settleFailures > 0) {
            settleFailures -= 1
            return { ok: false, reason: 'failed' } as Awaited<ReturnType<ScheduledRunSeams['port']['settle']>>
        }
        return h.port.settle(ticket, decide)
    }
    const seams: ScheduledRunSeams = {
        ...h.seams,
        ...(config.estimate === undefined ? {} : { estimate: config.estimate }),
        port: {
            ...h.port, claim: claims, settle,
            snapshot: async (...args) => config.armUnreadableAfterClaim && claimed ? { ok: false, reason: 'failed' } as Awaited<ReturnType<ScheduledRunSeams['port']['snapshot']>> : h.port.snapshot(...args),
            noteAttempt: async (...args) => {
                if (config.noteAttemptFails) {
                    throw new Error('ledger write failed')
                }
                return h.port.noteAttempt(...args)
            },
        },
        request: request as unknown as ScheduledRunSeams['request'],
        nodeRunner: node,
        storeKind: async () => 'node',
        loopFor: config.loopFor,
        sleep: async (ms) => { h.sleeps.push(ms); h.clock.now += ms },
    }
    return { runner: createScheduledRunner(seams), appends, answers, request, claims, previews, node }
}

const turnCount = (): number => getSavedConversation(CONVERSATION_ID)!.turns.length
const runRequests = (r: Rig): number => r.request.mock.calls.filter((call) => (call[1] as { previewBody?: boolean }).previewBody !== true).length

describe('T3-15: append, then settle', () => {
    test('a Node run appends one record and only then writes done; no turn, no usage, no store2 write', async () => {
        const r = await nodeRig()
        const before = turnCount()
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
        const header = JSON.parse(r.appends[0].headerLine) as Record<string, any>
        expect(header).toMatchObject({
            v: 1, kind: 'reply', key: schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 1), restoreGen: 0,
            blob: { kind: 'sched', v: 1, id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, conversationId: CONVERSATION_ID, stamp: 'stamp-1', text: 'good morning', readRule: { kind: 'node-text', v: 1, usage: null } },
        })
        const body = Buffer.from(r.appends[0].body64, 'base64')
        expect(body.toString('utf8')).toBe('Good morning!')
        expect(header.bodyBytes).toBe(body.length)
        // The ledger still said claimed when the record was posted, and says done after it.
        expect(r.appends[0].ledgerAtAppend).toMatchObject({ state: 'claimed' })
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(turnCount()).toBe(before)
        expect(getSavedConversation(CONVERSATION_ID)!.record.usage).toBeUndefined()
        expect(h.loop.marks).toBe(0)
    })

    test.each([['pause_turn', true], ['server_timeout', true], ['end_turn', undefined]])('a reply that ended with %s names itself unfinished in the record: %s', async (finishReason, unfinished) => {
        const r = await nodeRig({}, { finishReason })
        await r.runner.trigger()
        const { blob } = JSON.parse(r.appends[0].headerLine) as { blob: Record<string, unknown> }
        expect(blob.unfinished).toBe(unfinished)
        const read = readBlob(JSON.stringify(blob))!
        expect(scheduledPairOf('k', read, 'Good morning!', 1).assistant.state).toBe(unfinished ? 'stopped' : 'done')
    })

    test('every request of a Node run ends with the schedule\'s message, once, although no turn holds it', async () => {
        const r = await nodeRig({}, { failFirst: 1 })
        await r.runner.trigger()
        const sent = r.request.mock.calls
            .map((call) => call[1] as { previewBody?: boolean, formated: Array<{ content: string }> })
            .filter((rest) => rest.previewBody !== true)
        expect(sent).toHaveLength(2)
        for (const { formated } of sent) {
            expect(formated.slice(1).map((message) => message.content)).toEqual(['earlier question', 'earlier answer', 'good morning'])
        }
    })

    test('an append that fails leaves the claim and not done; a later 200 with the same bytes ends done', async () => {
        const r = await nodeRig()
        r.answers.push('throw', { status: 503, code: null }, { status: 409, code: 'schedule-rev' }, { status: 423, code: null })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(5)
        expect(new Set(r.appends.map((a) => a.headerLine)).size).toBe(1)
        expect(new Set(r.appends.map((a) => a.body64)).size).toBe(1)
        // `at` is fixed at the first build even though the clock moved between the tries.
        expect(r.appends.slice(0, 4).every((a) => a.ledgerAtAppend !== undefined && (a.ledgerAtAppend as { state: string }).state === 'claimed')).toBe(true)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('the window passing ends not-delivered and never done', async () => {
        const r = await nodeRig()
        for (let i = 0; i < 100; i++) {
            r.answers.push({ status: 503, code: null })
        }
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(r.appends.length).toBeGreaterThan(3)
        expect(new Set(r.appends.map((a) => a.headerLine)).size).toBe(1)
    })

    test('a 1 minute limit bounds the delivery wait: failed not-delivered, never past the minute', async () => {
        const r = await nodeRig({ seed: { caps: { minutes: 1 } } })
        for (let i = 0; i < 100; i++) {
            r.answers.push({ status: 503, code: null })
        }
        const startedAt = h.clock.now
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(r.appends.length).toBeGreaterThan(1)
        // The longest retry pause is 15 s, so the last try starts within the minute and the wait ends before a second one.
        expect(h.clock.now - startedAt).toBeLessThan(60_000 + 15_000)
        expect(r.answers.length).toBeGreaterThan(0)
        expect(new Set(r.appends.map((a) => a.headerLine)).size).toBe(1)
    })

    test('with no time limit a failed append is tried again, and neither the preview nor the run asks for a length of 0', async () => {
        const r = await nodeRig({ seed: { caps: { minutes: 0, replyTokens: 0 } } })
        r.answers.push({ status: 503, code: null }, { status: 503, code: null })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(3)
        expect(h.ledger()).toMatchObject({ state: 'done' })
        const asked = r.request.mock.calls.map((call) => call[1] as { previewBody?: boolean, maxTokens?: number })
        expect(asked.map((rest) => rest.previewBody === true)).toEqual([true, false])
        expect(asked.map((rest) => rest.maxTokens)).toEqual([undefined, undefined])
    })

    test('stale ends interrupted; unreadable, full, conflict and 413 end not-delivered', async () => {
        for (const [answer, reason] of [
            [{ status: 409, code: 'schedule-outbox-stale' }, 'interrupted'],
            [{ status: 409, code: 'schedule-unreadable' }, 'not-delivered'],
            [{ status: 409, code: 'schedule-outbox-full' }, 'not-delivered'],
            [{ status: 409, code: 'schedule-outbox-conflict' }, 'not-delivered'],
            [{ status: 413, code: 'schedule-outbox-too-large' }, 'not-delivered'],
        ] as Array<[NodeAppendAnswer, string]>) {
            const r = await nodeRig()
            r.answers.push(answer)
            await r.runner.trigger()
            expect(r.appends).toHaveLength(1)
            expect(h.ledger()).toMatchObject({ state: 'failed', reason })
            h.runner.stop()
            abortAllUtilityRuns()
        }
    })

    test('a provider-reported usage is carried in the record, summed over the attempts, and not added to the conversation', async () => {
        const r = await nodeRig()
        let call = 0
        r.request.mockImplementation(async (_copy: unknown, rest: { previewBody?: boolean }, _signal: unknown, observe?: (arg: unknown) => void) => {
            void observe
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1', headers: {}, body: {} }) }
            }
            call += 1
            return call === 1 ? { type: 'fail', result: 'x', failByServerError: true } : streamOf(['fine'])
        })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
        expect(JSON.parse(r.appends[0].headerLine).key).toBe(schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 2))
        expect(getSavedConversation(CONVERSATION_ID)!.record.usage).toBeUndefined()
    })

    test('a reply over the turn budget is cut to it', async () => {
        const r = await nodeRig({}, { text: 'x'.repeat(5 * 1024 * 1024) })
        await r.runner.trigger()
        const header = JSON.parse(r.appends[0].headerLine) as { bodyBytes: number }
        expect(header.bodyBytes).toBeLessThanOrEqual(4 * 1024 * 1024 - 64 * 1024)
        expect(header.bodyBytes).toBeGreaterThan(0)
    })
})

describe('T3-8: pre-claim skips on the Node runner', () => {
    test('a ${NAME} connection is skipped key-reference before the claim, with no run request', async () => {
        const r = await nodeRig({}, { previewHeaders: { authorization: 'Bearer ${OPENAI_KEY}' } })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'key-reference' })
        expect(r.claims).not.toHaveBeenCalled()
        expect(runRequests(r)).toBe(0)
        expect(r.appends).toHaveLength(0)
    })

    test('a plugin model no allowed plugin answers is skipped runner-plugin-model once: no claim, no request, no append', async () => {
        const plugins = vi.fn<NodeRunnerSeams['plugins']>(async () => 'refused')
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } }, { plugins })
        await r.runner.trigger()
        expect(plugins).toHaveBeenCalledWith('pluginmodel:::fake')
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(h.reports()).toMatchObject([{ state: 'skipped', reason: 'runner-plugin-model' }])
        expect(r.claims).not.toHaveBeenCalled()
        expect(r.request).not.toHaveBeenCalled()
        expect(r.appends).toHaveLength(0)
    })

    test('a Plugin-format model is asked about by its model id', async () => {
        const plugins = vi.fn<NodeRunnerSeams['plugins']>(async () => 'refused')
        const r = await nodeRig({ presetExtra: { model: 'custom' } }, { plugins })
        await r.runner.trigger()
        expect(plugins).toHaveBeenCalledWith('custom')
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(r.claims).not.toHaveBeenCalled()
    })

    test('an ordinary model is asked about as none and runs', async () => {
        const plugins = vi.fn<NodeRunnerSeams['plugins']>(async () => 'go')
        const r = await nodeRig({}, { plugins })
        await r.runner.trigger()
        expect(plugins).toHaveBeenCalledWith(null)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a plugin model an allowed plugin answers runs', async () => {
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(runRequests(r)).toBe(1)
        expect(r.appends).toHaveLength(1)
    })

    test('a refused plugin model past the grace is still skipped with this reason, not missed', async () => {
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } }, { plugins: async () => 'refused' })
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(r.claims).not.toHaveBeenCalled()
    })

    test('a slot left for later is not claimed or recorded, and a later pass runs it', async () => {
        let answer: 'go' | 'later' = 'later'
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } }, { plugins: async () => answer })
        await r.runner.trigger()
        expect(h.ledger()).toBeUndefined()
        expect(r.claims).not.toHaveBeenCalled()
        expect(r.request).not.toHaveBeenCalled()
        answer = 'go'
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a slot still left for later past the grace is missed, with no claim', async () => {
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } }, { plugins: async () => 'later' })
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'late' })
        expect(r.claims).not.toHaveBeenCalled()
        expect(r.request).not.toHaveBeenCalled()
    })

    test('a longer late start keeps a slot left for later waiting, and it is missed once that time is over', async () => {
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' }, seed: { caps: { lateMinutes: 60 } } }, { plugins: async () => 'later' })
        h.clock.now = SLOT_AT + 60 * 60_000
        await r.runner.trigger()
        expect(h.ledger()).toBeUndefined()
        expect(r.request).not.toHaveBeenCalled()
        h.clock.now += 1
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'late' })
        expect(r.request).not.toHaveBeenCalled()
    })

    test('a plugin model with tools on gets no tool loop, and its picked server reads not tried', async () => {
        const loop = fakeToolLoop()
        const r = await nodeRig({ ...TOOL_ITEM, presetExtra: { model: 'pluginmodel:::fake' } }, { loopFor: loop.loopFor })
        pickServer('s1', 'Search')
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(loop.runs).toEqual([])
        expect(headerAt(r, 0).blob.external).toEqual({ v: 1, servers: [{ name: 'Search', calls: 0, failed: 0, bytes: 0, why: 'not-tried' }] })
    })

    test('an unknown baseline stamp is skipped stamp-unknown; a full outbox is skipped outbox-full; neither claims', async () => {
        const stamp = await nodeRig({}, { stamp: false })
        await stamp.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'stamp-unknown' })
        expect(stamp.claims).not.toHaveBeenCalled()
        h.runner.stop()
        const full = await nodeRig({}, { full: true })
        await full.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'outbox-full' })
        expect(full.claims).not.toHaveBeenCalled()
        expect(runRequests(full)).toBe(0)
    })

    test('a restore generation that cannot be read claims nothing', async () => {
        const r = await nodeRig({}, { restoreGen: null })
        await r.runner.trigger()
        expect(r.claims).not.toHaveBeenCalled()
        expect(h.ledger()).toBeUndefined()
    })

    test('the record carries the restore generation read before the claim', async () => {
        const r = await nodeRig({}, { restoreGen: 3 })
        await r.runner.trigger()
        expect(JSON.parse(r.appends[0].headerLine).restoreGen).toBe(3)
    })
})

describe('G-2: off the Node runner a plugin model is still claimed and run (MC-14640)', () => {
    test('the page runner claims a pluginmodel::: slot and sends the request', async () => {
        h = await setup({ presetExtra: { model: 'pluginmodel:::fake' } })
        rig.request.mockImplementation(async () => streamOf(['ok']))
        const claims = vi.fn(h.port.claim)
        const runner = createScheduledRunner({ ...h.seams, port: { ...h.port, claim: claims } })
        await runner.trigger()
        runner.stop()
        expect(claims).toHaveBeenCalledTimes(1)
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()?.reason).not.toBe('runner-plugin-model')
    })
})

describe('N-8: the loop seam and the executed-tool gate', () => {
    test('the injected loop is the run\'s; a transient failure after a tool ran is not retried', async () => {
        let used: RunLoop | null = null
        const r = await nodeRig({ itemExtra: { tools: true } }, {
            failFirst: 5,
            loopFor: async (run) => {
                used = { state: newToolFreeLoop(run.signal), executedTool: () => true }
                return used
            },
        })
        await r.runner.trigger()
        expect(used).not.toBeNull()
        expect(runRequests(r)).toBe(1)
        expect(h.ledger()).toMatchObject({ state: 'failed' })
    })

    test('without a tool executed the same failure is retried', async () => {
        const r = await nodeRig({}, { failFirst: 1 })
        await r.runner.trigger()
        expect(runRequests(r)).toBe(2)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('T3-22: the Node run path writes no store2 unit', () => {
    test('the conversation, its usage and the save loop are untouched by a delivered run', async () => {
        const r = await nodeRig()
        const before = JSON.stringify(getSavedConversation(CONVERSATION_ID))
        await r.runner.trigger()
        expect(JSON.stringify(getSavedConversation(CONVERSATION_ID))).toBe(before)
        expect(h.loop.marks).toBe(0)
    })
})

/** What the real deliverNode posts for the harness run. nodeRunnerAppend.test.ts feeds the same two strings to the real server. */
const DELIVERED_HEADER_LINE = '{"v":1,"kind":"reply","key":"75ba2ecf-5f91-59b5-98ee-85d38b0236c5","restoreGen":0,"at":1797681600000,"bodyBytes":13,"blob":{"kind":"sched","v":1,"id":"r1","slot":"2026-12-19T11:55","slotAt":1797681300000,"conversationId":"c1","stamp":"stamp-1","text":"good morning","preset":{"id":"p1","name":"Fixer"},"format":"gpt4o","readRule":{"kind":"node-text","v":1,"usage":null}}}'
const DELIVERED_BODY64 = 'R29vZCBtb3JuaW5nIQ=='

describe('the append the real deliverNode builds', () => {
    test('the captured header line and body are exactly the pair the server test replays', async () => {
        const r = await nodeRig()
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
        expect(r.appends[0].headerLine).toBe(DELIVERED_HEADER_LINE)
        expect(r.appends[0].body64).toBe(DELIVERED_BODY64)
    })
})

describe('T3-10: a Stop after the reply text is complete does not prevent the append', () => {
    test('a cancel mark that lands between two append tries leaves the record posted and done written', async () => {
        const r = await nodeRig({}, { onAppend: (call) => { if (call === 1) { abortScheduledRuns('cancelled') } } })
        r.answers.push({ status: 503, code: null })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(2)
        expect(new Set(r.appends.map((a) => a.headerLine)).size).toBe(1)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a restore mark between two tries still refuses: the record is not posted again and the slot ends interrupted', async () => {
        const r = await nodeRig({}, { onAppend: (call) => { if (call === 1) { abortScheduledRuns('restore') } } })
        r.answers.push({ status: 503, code: null })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })
})

describe('T3-14: no holder for four minutes after the reply is complete', () => {
    test('the append lands after takeover and the settle, refused three times, lands inside the window: done', async () => {
        const r = await nodeRig({ seed: { caps: { minutes: 10 } } }, { settleFailures: 3 })
        for (let i = 0; i < 17; i++) {
            r.answers.push({ status: 423, code: null })
        }
        const startedAt = h.clock.now
        await r.runner.trigger()
        expect(r.appends).toHaveLength(18)
        expect(new Set(r.appends.map((a) => a.headerLine)).size).toBe(1)
        // 2 + 4 + 8 s, then fourteen pauses of 15 s: the append lands about 3.7 minutes in, the settle about 4 minutes in.
        expect(h.clock.now - startedAt).toBeGreaterThan(220_000)
        expect(h.clock.now - startedAt).toBeLessThan(240_000)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('T3-23: the park does not end a run, and a slot due while parked is not missed', () => {
    test('a run in flight when the park lands still appends and ends done', async () => {
        const r = await nodeRig({}, { onRequest: () => { rig.parked = true } })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a slot due while parked waits with no claim and no ledger entry, then runs once the page can save', async () => {
        const r = await nodeRig()
        rig.parked = true
        await r.runner.trigger()
        expect(r.claims).not.toHaveBeenCalled()
        expect(h.ledger()).toBeUndefined()
        expect(h.reports()).toEqual([])
        rig.parked = false
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(r.appends).toHaveLength(1)
    })
})
const PURE_TOOLS = advertisedFor({ mode: 'utility', workspace: null, pure: true }).tools

type ToolRunRequest = { previewBody?: boolean, tools?: unknown[], useStreaming?: boolean, forceStreaming?: boolean, toolLoop: { capped: boolean } }
const ROW: ToolsReport['rows'][number] = { tool: 'delete_all', cap: 'free', outcome: 'denied', reason: 'class', n: 2 }

/** A `loopFor` that answers a tool loop over the real pure tools, recording what the runner asked it. */
function fakeToolLoop(options: { rows?: ToolsReport['rows'], ran?: number, executed?: () => boolean, onRun?: (run: LoopRun) => void } = {}): { loopFor: NonNullable<ScheduledRunSeams['loopFor']>, runs: LoopRun[] } {
    const runs: LoopRun[] = []
    return {
        runs,
        loopFor: async (run) => {
            runs.push(run)
            options.onRun?.(run)
            return {
                state: newToolLoop(run.signal), executedTool: options.executed ?? (() => false), tools: PURE_TOOLS,
                report: () => ({ ran: options.ran ?? 0, policy: run.policy, rows: options.rows ?? [], overflow: 0, undo: null }),
            }
        },
    }
}

/** A model that answers whole when offered tools and, offered none, asks for a tool and so caps the tool-free loop. */
function modelWantingTools(r: Rig, text = 'done with tools'): void {
    r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
        if (rest.previewBody === true) {
            return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: { authorization: 'Bearer plain' }, body: {} }) }
        }
        if ((rest.tools?.length ?? 0) === 0) {
            rest.toolLoop.capped = true
            return { type: 'fail', result: 'tool request' }
        }
        return { type: 'success', result: text }
    })
}

const lastRunRest = (r: Rig): ToolRunRequest => r.request.mock.calls.filter((call) => (call[1] as ToolRunRequest).previewBody !== true).at(-1)![1] as ToolRunRequest

describe('T3b-31: a Node tools item runs a tool loop', () => {
    test('the usage of a sub-task counts for the day and travels in the record, and is not added to the conversation here', async () => {
        const loop = fakeToolLoop({ rows: [ROW], ran: 1, onRun: (run) => { run.usage(usageEntry(7)) } })
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        modelWantingTools(r)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect((h.file().day as { tokens: number }).tokens).toBeGreaterThanOrEqual(7)
        const header = JSON.parse(r.appends[0].headerLine) as { blob: { readRule: { usage: { input: number } | null } } }
        expect(header.blob.readRule.usage?.input).toBeGreaterThanOrEqual(7)
        expect(getSavedConversation(CONVERSATION_ID)!.record.usage).toBeUndefined()
    })

    test('the request advertises the loop\'s tools unstreamed, the run is told what it needs, and the record carries the tools member', async () => {
        const loop = fakeToolLoop({ rows: [ROW], ran: 2 })
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        modelWantingTools(r)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        const rest = lastRunRest(r)
        expect(rest.tools).toEqual(PURE_TOOLS)
        expect(rest.useStreaming).toBe(false)
        expect(rest.forceStreaming).toBeUndefined()
        expect(loop.runs).toHaveLength(1)
        expect(loop.runs[0]).toMatchObject({ id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, mode: 'utility', conversationId: CONVERSATION_ID, assistantId: null, policy: 'deny', tokensLeft: 100_000 })
        const header = JSON.parse(r.appends[0].headerLine) as { kind: string, needs?: string[], blob: { tools?: unknown } }
        expect(header.kind).toBe('reply')
        expect(header.needs).toEqual(['tool-outcomes'])
        expect(header.blob.tools).toEqual({ ran: 2, policy: 'deny', exceptions: [ROW] })
    })

    test('the preview of a tool item is the tool-free request and never asks for the tool loop', async () => {
        const loop = fakeToolLoop()
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        modelWantingTools(r)
        await r.runner.trigger()
        const preview = r.request.mock.calls.find((call) => (call[1] as ToolRunRequest).previewBody === true)![1] as ToolRunRequest
        expect(preview.tools).toEqual([])
        expect(preview.useStreaming).toBe(true)
        expect(loop.runs).toHaveLength(1)
    })

    test('an item with no tool authority runs tool-free: a tool request ends failed: tools requested', async () => {
        const r = await nodeRig({ itemExtra: { tools: true } }, { loopFor: async () => null })
        modelWantingTools(r)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'tools requested' })
        expect(r.appends).toHaveLength(0)
    })

    test('an item not marked tools never asks for a loop', async () => {
        const loop = fakeToolLoop()
        const r = await nodeRig({ auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        await r.runner.trigger()
        expect(loop.runs).toHaveLength(0)
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(JSON.parse(r.appends[0].headerLine)).not.toHaveProperty('needs')
    })

    test('a capped tool loop ends failed: rounds', async () => {
        const loop = fakeToolLoop()
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            rest.toolLoop.capped = true
            return { type: 'fail', result: 'cap' }
        })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'rounds' })
    })

    test('a tool loop that hit the consecutive-error cap ends failed: tool errors, not rounds', async () => {
        const loop = fakeToolLoop()
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest & { toolLoop: { errorCapped?: boolean } }) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            rest.toolLoop.capped = true
            rest.toolLoop.errorCapped = true
            return { type: 'fail', result: 'cap' }
        })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'tool errors' })
    })
})

describe('T3b-26: the run reads its authority fresh', () => {
    test('readAuth answers the arm\'s authority at the moment it is asked, and off once the arm no longer holds it', async () => {
        const seen: unknown[] = []
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: true } }, {
            loopFor: async (run) => {
                seen.push(await run.readAuth())
                const file = h.file()
                const arms = file.arms as Record<string, Record<string, unknown>>
                delete arms[ITEM_ID].auth
                h.put(file)
                seen.push(await run.readAuth())
                return null
            },
        })
        await r.runner.trigger()
        expect(seen).toEqual([{ tools: true, files: true }, { tools: false, files: false }])
    })

    test('a switch that is off or an unreadable state reads as no authority', async () => {
        const seen: unknown[] = []
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, {
            loopFor: async (run) => {
                const file = h.file()
                h.put({ ...file, runs: { on: false } })
                seen.push(await run.readAuth())
                return null
            },
        })
        await r.runner.trigger()
        expect(seen).toEqual([null])
    })
})

describe('T3b-28: tool runs and retries, the day limit, a loop that cannot be built', () => {
    test('a run that executed no tool is retried; one that dispatched a call is not', async () => {
        const refusedOnly = fakeToolLoop({ rows: [ROW], executed: () => false })
        const first = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { failFirst: 1, loopFor: refusedOnly.loopFor })
        modelWantingTools(first)
        let calls = 0
        first.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            calls += 1
            return calls === 1 ? { type: 'fail', result: 'x', failByServerError: true } : { type: 'success', result: 'fine' }
        })
        await first.runner.trigger()
        expect(calls).toBe(2)
        expect(h.ledger()).toMatchObject({ state: 'done' })
        h.runner.stop()
        const dispatched = fakeToolLoop({ ran: 1, executed: () => true })
        const second = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: dispatched.loopFor })
        let again = 0
        second.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            again += 1
            return { type: 'fail', result: 'x', failByServerError: true }
        })
        await second.runner.trigger()
        expect(again).toBe(1)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
    })

    test('the day\'s token limit ends the run keeping its work: failed cap-tokens, never a Stop', async () => {
        let end: LoopRun['end'] | null = null
        const loop = fakeToolLoop({ onRun: (run) => { end = run.end } })
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: loop.loopFor })
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            end!('day-tokens')
            return { type: 'fail', result: 'stopped' }
        })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
    })

    test('a loop that cannot be built settles failed: request failed at once: no request, no record, no fall back to the tool-free loop', async () => {
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, { loopFor: async () => { throw new Error('boom') } })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'request failed' })
        expect(runRequests(r)).toBe(0)
        expect(r.appends).toHaveLength(0)
    })

    test('a Stop while the loop is built reads stopped, not a failure to build', async () => {
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: false } }, {
            loopFor: async () => { abortScheduledRuns('cancelled'); throw new Error('boom') },
        })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
        expect(runRequests(r)).toBe(0)
    })
})

describe('T3b-37: a run without a reply tells the page what it refused', () => {
    const failing = (r: Rig, order: Array<'transient' | 'plain'> = ['plain']): void => {
        let call = 0
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            const kind = order[Math.min(call, order.length - 1)]
            call += 1
            return kind === 'transient' ? { type: 'fail', result: 'x', failByServerError: true } : { type: 'fail', result: 'x' }
        })
    }
    const toolOptions = (extra: Record<string, unknown> = {}): SetupOptions => ({ itemExtra: { tools: true, ...extra }, auth: { tools: true, files: false } })

    test('one exception-report keyed like the reply, with the tools member and no body; the run still ends failed', async () => {
        const loop = fakeToolLoop({ rows: [ROW], ran: 1 })
        const r = await nodeRig(toolOptions(), { loopFor: loop.loopFor })
        failing(r)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
        expect(r.appends).toHaveLength(1)
        const header = JSON.parse(r.appends[0].headerLine) as Record<string, unknown> & { blob: Record<string, unknown> }
        expect(header).toMatchObject({ v: 1, kind: 'exception-report', key: schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 1), restoreGen: 0, needs: ['tool-outcomes'], bodyBytes: 0 })
        expect(header.blob).toMatchObject({ kind: 'sched', id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, conversationId: CONVERSATION_ID, stamp: 'stamp-1', tools: { ran: 1, policy: 'deny', exceptions: [ROW] } })
        expect(r.appends[0].body64).toBe('')
    })

    test('the key is the final attempt\'s', async () => {
        const loop = fakeToolLoop({ rows: [ROW] })
        const r = await nodeRig(toolOptions(), { loopFor: loop.loopFor })
        failing(r, ['transient', 'plain'])
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
        expect(JSON.parse(r.appends[0].headerLine).key).toBe(schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 2))
    })

    test('a policy of skip, no refused call, or a delivered reply sends no exception-report', async () => {
        const skip = await nodeRig(toolOptions({ onException: 'skip' }), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        failing(skip)
        await skip.runner.trigger()
        expect(skip.appends).toHaveLength(0)
        h.runner.stop()
        const none = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ ran: 1 }).loopFor })
        failing(none)
        await none.runner.trigger()
        expect(none.appends).toHaveLength(0)
        h.runner.stop()
        const delivered = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        modelWantingTools(delivered)
        await delivered.runner.trigger()
        expect(delivered.appends).toHaveLength(1)
        expect(JSON.parse(delivered.appends[0].headerLine).kind).toBe('reply')
    })

    test('a locked or failing server is tried three times at 0, 2 and 6 seconds; a first 423 then 200 is two appends', async () => {
        const retried = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        failing(retried)
        retried.answers.push({ status: 423, code: null })
        await retried.runner.trigger()
        expect(retried.appends).toHaveLength(2)
        expect(new Set(retried.appends.map((a) => a.headerLine)).size).toBe(1)
        expect(h.sleeps).toEqual([2000])
        h.runner.stop()
        const lost = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        failing(lost)
        for (let i = 0; i < 5; i++) {
            lost.answers.push({ status: 503, code: null })
        }
        await lost.runner.trigger()
        expect(lost.appends).toHaveLength(3)
        expect(h.sleeps).toEqual([2000, 4000])
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
    })

    test('a reply that reached delivery and then fails to append sends no exception-report beside it', async () => {
        const r = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        modelWantingTools(r)
        r.answers.push({ status: 409, code: 'schedule-outbox-conflict' })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(r.appends).toHaveLength(1)
        expect(JSON.parse(r.appends[0].headerLine).kind).toBe('reply')
    })

    test('an exception-report append that throws on the first try is tried again', async () => {
        const r = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        failing(r)
        r.answers.push('throw')
        await r.runner.trigger()
        expect(r.appends).toHaveLength(2)
        expect(new Set(r.appends.map((a) => a.headerLine)).size).toBe(1)
        expect(JSON.parse(r.appends[1].headerLine).kind).toBe('exception-report')
    })

    test('a different record already under the key (409 conflict) ends the tries after one', async () => {
        const r = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor })
        failing(r)
        r.answers.push({ status: 409, code: 'schedule-outbox-conflict' })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
    })

    test('a restore between two tries ends the tries', async () => {
        const r = await nodeRig(toolOptions(), { loopFor: fakeToolLoop({ rows: [ROW] }).loopFor, onAppend: (call) => { if (call === 1) { abortScheduledRuns('restore') } } })
        failing(r)
        r.answers.push({ status: 503, code: null })
        await r.runner.trigger()
        expect(r.appends).toHaveLength(1)
    })
})

/** Puts an HTTP server in the library and picks it on the item's arm, as a tick on the card does. */
function pickServer(id: string, name: string): void {
    addHttp(id, name)
    const file = h.file()
    const arms = file.arms as Record<string, Record<string, unknown>>
    arms[ITEM_ID].auth = armOf(id)
    h.put(file)
}

/** A provider that fails every run request for good, so the run ends with no reply. */
function failingProvider(r: Rig): void {
    r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
        if (rest.previewBody === true) {
            return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
        }
        return { type: 'fail', result: 'x' }
    })
}

const TOOL_ITEM: SetupOptions = { itemExtra: { tools: true }, auth: { tools: true, files: false } }
const headerAt = (r: Rig, index: number): Record<string, unknown> & { needs?: string[], blob: Record<string, unknown> } => JSON.parse(r.appends[index].headerLine)

describe('T2 a run with picked servers that ends without a reply', () => {
    test('under skip with no refused call, one exception-report carries both tokens and the server row', async () => {
        const r = await nodeRig({ ...TOOL_ITEM, itemExtra: { tools: true, onException: 'skip' } }, { loopFor: fakeToolLoop().loopFor })
        pickServer('s1', 'Search')
        failingProvider(r)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
        expect(r.appends).toHaveLength(1)
        const header = headerAt(r, 0)
        expect(header.kind).toBe('exception-report')
        expect(header.needs).toEqual(['tool-outcomes', 'external-transfer'])
        expect(header.blob.external).toEqual({ v: 1, servers: [{ name: 'Search', calls: 0, failed: 0, bytes: 0, why: 'not-tried' }] })
    })
})

describe('T24 a loop that cannot be built still reports the picked servers', () => {
    test('loopFor rejects before the servers are opened: one report naming every pick', async () => {
        const r = await nodeRig(TOOL_ITEM, { loopFor: async () => { throw new Error('boom') } })
        pickServer('s1', 'Search')
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'request failed' })
        expect(r.appends).toHaveLength(1)
        expect(headerAt(r, 0).blob.external).toEqual({ v: 1, servers: [{ name: 'Search', calls: 0, failed: 0, bytes: 0, why: 'not-tried' }] })
    })

    test('loopFor rejects after a server connected: the report names it and its connection is closed', async () => {
        resetWire()
        wire.handlers.set(originOf('s1'), streamable())
        let services: LoopRun['services']
        let readyAfterOpen = false
        const r = await nodeRig(TOOL_ITEM, {
            loopFor: async (run) => {
                services = run.services
                await run.services!.open(run.readAuth)
                readyAfterOpen = run.services!.ready(urlOf('s1'))
                throw new Error('boom')
            },
        })
        pickServer('s1', 'Search')
        await r.runner.trigger()
        expect(readyAfterOpen).toBe(true)
        expect(r.appends).toHaveLength(1)
        expect(headerAt(r, 0).blob.external).toMatchObject({ servers: [{ name: 'Search', why: 'not-needed' }] })
        expect(services!.ready(urlOf('s1'))).toBe(false)
    })
})

describe('T25 permissions that can never be read', () => {
    test('a reply carries unread and no servers, and names external-transfer', async () => {
        const r = await nodeRig(TOOL_ITEM, { loopFor: async (run) => { await run.readAuth(); return null }, armUnreadableAfterClaim: true })
        pickServer('s1', 'Search')
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        const header = headerAt(r, 0)
        expect(header.kind).toBe('reply')
        expect(header.needs).toEqual(['external-transfer'])
        expect(header.blob.external).toEqual({ v: 1, servers: [], unread: true })
    })
})

describe('T27 the connections are closed before anything is delivered', () => {
    async function openedRun(config: Parameters<typeof nodeRig>[1], seen: boolean[]): Promise<{ r: Rig, services: () => NonNullable<LoopRun['services']> }> {
        resetWire()
        wire.handlers.set(originOf('s1'), streamable())
        let services: LoopRun['services']
        const r = await nodeRig(TOOL_ITEM, {
            ...config,
            loopFor: async (run) => {
                services = run.services
                await run.services!.open(run.readAuth)
                return { state: newToolFreeLoop(run.signal), executedTool: () => false }
            },
            onAppend: () => { seen.push(services!.ready(urlOf('s1'))) },
        })
        pickServer('s1', 'Search')
        return { r, services: () => services! }
    }

    test('a reply: closed before the append starts', async () => {
        const seen: boolean[] = []
        const { r } = await openedRun({}, seen)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(seen).toEqual([false])
    })

    test('a failure: closed before the report is appended', async () => {
        const seen: boolean[] = []
        const { r } = await openedRun({}, seen)
        failingProvider(r)
        await r.runner.trigger()
        expect(headerAt(r, 0).kind).toBe('exception-report')
        expect(seen).toEqual([false])
    })

    test('a run whose own steps throw still closes the connections', async () => {
        const seen: boolean[] = []
        const { r, services } = await openedRun({ noteAttemptFails: true }, seen)
        vi.spyOn(console, 'error').mockImplementation(() => { })
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            return { type: 'fail', result: 'x', failByServerError: true }
        })
        await r.runner.trigger()
        expect(services().ready(urlOf('s1'))).toBe(false)
    })
})

describe('a later authority read of the run turns its servers off', () => {
    const WAYS: Array<[string, (file: Record<string, unknown>) => void]> = [
        ['the pick is removed', (file) => { (file.arms as Record<string, Record<string, unknown>>)[ITEM_ID].auth = { tools: true, files: false } }],
        ['the device switch is turned off', (file) => { file.runs = { on: false } }],
    ]

    test.each(WAYS)('%s: the open server is no longer ready', async (_label, take) => {
        resetWire()
        wire.handlers.set(originOf('s1'), streamable())
        const ready: boolean[] = []
        const r = await nodeRig(TOOL_ITEM, {
            loopFor: async (run) => {
                await run.services!.open(run.readAuth)
                ready.push(run.services!.ready(urlOf('s1')))
                const file = h.file()
                take(file)
                h.put(file)
                await run.readAuth()
                ready.push(run.services!.ready(urlOf('s1')))
                return { state: newToolFreeLoop(run.signal), executedTool: () => false }
            },
        })
        pickServer('s1', 'Search')

        await r.runner.trigger()

        expect(ready).toEqual([true, false])
    })
})

describe('a reply whose server report cannot fit', () => {
    test('is still delivered, with its whole header and no server report', async () => {
        const probe = await nodeRig(TOOL_ITEM, { loopFor: fakeToolLoop().loopFor })
        await probe.runner.trigger()
        const base = probe.appends[0].headerLine
        probe.runner.stop()
        abortAllUtilityRuns()
        h.runner.stop()

        const r = await nodeRig(TOOL_ITEM, { loopFor: fakeToolLoop().loopFor })
        pickServer('s1', 'Search')
        // 'stamp-1' is replaced by a stamp that leaves 20 bytes of the header limit, too few for any server report.
        const stamp = 's'.repeat(HEADER_LINE_BYTES - 20 - new TextEncoder().encode(base).length + 'stamp-1'.length)
        r.node.baselineStamp = () => ({ known: true, stamp })

        await r.runner.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(r.appends).toHaveLength(1)
        const header = headerAt(r, 0)
        expect(header.kind).toBe('reply')
        expect(header.blob.stamp).toBe(stamp)
        expect(header.blob.external).toBeUndefined()
        expect(header.needs).toBeUndefined()
    })
})

describe('T32 the report on a saved reply stays out of the next prompt', () => {
    test('a stored reply with a member shows its text only', () => {
        const stored = { id: 'a', role: 'assistant', content: 'pong', at: 1, state: 'done', external: { v: 1, servers: [{ name: 'Marker-server-name', calls: 1, failed: 0, bytes: 1 }] } }
        const prompt = promptTurnsAfter([stored].map(shownTurnOf).map(labelledTurn), ['a'], null)
        expect(prompt).toEqual([{ role: 'assistant', content: 'pong' }])
        expect(JSON.stringify(prompt)).not.toContain('Marker-server-name')
    })
})

describe('#2940: a folder that never answers ends its own run only', () => {
    const ASSISTANT = 'aaaaaaaa-1111-4111-8111-11111111111a'
    const SECOND = 'r2'
    const LIMIT = 40
    const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 })
    /** The folder routes that never answer; every other one does. */
    let silent: Set<string>
    let caps: () => Promise<Response>

    beforeEach(() => {
        silent = new Set()
        caps = async () => json({ workspace: 1 })
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        setNodeCapsSourceForTests({ fetch: () => caps(), authHeader: async () => 't' })
        setNodeCapsLimit(LIMIT)
        setNodeFolderRequestLimit(LIMIT)
        setNodeFolderSourceForTests({
            authHeader: async () => 't',
            fetch: async (url) => {
                const route = url.split('/').at(-1) as string
                return silent.has(route) ? await new Promise<Response>(() => { }) : json(route === 'bound' ? { on: [ASSISTANT] } : { ok: true })
            },
        })
    })

    afterEach(() => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        setNodeCapsSourceForTests()
        setNodeCapsLimit(null)
        setNodeFolderSourceForTests()
        setNodeFolderRequestLimit(null)
    })

    /** Two due file items of one assistant's conversation, over the production loop as the runner page starts it. */
    async function twoItems(): Promise<{ r: Rig, offered: string[][] }> {
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: true }, conversationExtra: { assistantId: ASSISTANT } }, {
            loopFor: async (run) => {
                forgetUnusableNodeCaps()
                return await unattendedLoopFor(run)
            },
        })
        const db = DBState.db
        db.utilityAssistants = [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Iris' }] as unknown as typeof db.utilityAssistants
        const [first] = db.utilitySchedules as unknown as Array<Record<string, unknown>>
        const made = createSchedule({ ...JSON.parse(JSON.stringify(first)) as typeof first, id: SECOND } as unknown as Parameters<typeof createSchedule>[0])
        expect(made.ok).toBe(true)
        const model = scheduleRunModel(db, db.taskPresets[0])
        const arms: Record<string, unknown> = {}
        for (const item of db.utilitySchedules as unknown as Array<Record<string, unknown>>) {
            arms[item.id as string] = makeArm(await scheduleArmHash(item, model) as string, SLOT_AT - 3_600_000, { tools: true, files: true })
        }
        h.put({ v: 1, runs: { on: true }, arms })
        const offered: string[][] = []
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            offered.push((rest.tools as Array<{ name: string }>).map((tool) => tool.name))
            return { type: 'success', result: 'done' }
        })
        return { r, offered }
    }
    const ended = (id: string): unknown => (h.file().ledger as Record<string, unknown> | undefined)?.[id]
    const withFolder = (names: string[]): boolean => names.includes('folder_read')

    test('control: with an answering folder both runs are offered its tools', async () => {
        const { r, offered } = await twoItems()
        await r.runner.trigger()
        expect(offered.map(withFolder)).toEqual([true, true])
        expect(ended(ITEM_ID)).toMatchObject({ state: 'done' })
        expect(ended(SECOND)).toMatchObject({ state: 'done' })
    })

    test.each(['bound', 'check'])('a silent %s route as the run starts: the run goes on without the folder, and the other schedule runs', async (route) => {
        const { r, offered } = await twoItems()
        silent.add(route)
        await r.runner.trigger()
        expect(offered.map(withFolder)).toEqual([false, false])
        expect(ended(ITEM_ID)).toMatchObject({ state: 'done' })
        expect(ended(SECOND)).toMatchObject({ state: 'done' })
    })

    test('a folder that falls silent within a run: a Stop ends that run with its reason, and the other schedule runs', async () => {
        const { r } = await twoItems()
        const answer = r.request.getMockImplementation() as (...args: unknown[]) => Promise<unknown>
        let calls = 0
        const reads: unknown[] = []
        r.request.mockImplementation(async (...args: unknown[]) => {
            if ((args[1] as ToolRunRequest).previewBody !== true && calls++ === 0) {
                silent.add('list')
                const read = createFolderBackend().list(`node-workspace:${ASSISTANT}`, '', 10)
                abortScheduledRuns('cancelled')
                reads.push(await read)
            }
            return await answer(...args)
        })
        await r.runner.trigger()
        expect(reads).toEqual([{ ok: false, code: 'io' }])
        expect(ended(ITEM_ID)).toMatchObject({ state: 'failed', reason: 'stopped' })
        expect(ended(SECOND)).toMatchObject({ state: 'done' })
    })

    test('one capabilities read that fails or never answers takes the folder tools from its own run only', async () => {
        for (const bad of [async (): Promise<Response> => { throw new TypeError('down') }, () => new Promise<Response>(() => { })]) {
            const { r, offered } = await twoItems()
            setNodeCapsLimit(LIMIT)
            let calls = 0
            caps = () => (calls++ === 0 ? bad() : Promise.resolve(json({ workspace: 1 })))
            await r.runner.trigger()
            expect(offered.map(withFolder)).toEqual([false, true])
            expect(calls).toBe(2)
            r.runner.stop()
            abortAllUtilityRuns()
        }
    })
})

describe('the row of a run whose folder could not be had at its start (real loop)', () => {
    const ASSISTANT = 'aaaaaaaa-1111-4111-8111-11111111111a'
    const START_ROW = { tool: 'folder', cap: null, outcome: 'denied', reason: 'folder-missing', n: 1 }
    let asked: string[] = []

    beforeEach(() => {
        asked = []
        resetFolderConsentForTests()
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status })
        setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1 }), authHeader: async () => 't' })
        setNodeFolderSourceForTests({
            authHeader: async () => 't', fetch: async (url) => {
                const route = url.split('/').at(-1) as string
                asked.push(route)
                return route === 'check' ? json({ ok: false, code: 'io' }, 409) : json({ ok: true, on: [ASSISTANT] })
            },
        })
    })

    afterEach(() => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        setNodeCapsSourceForTests()
        setNodeFolderSourceForTests()
    })

    /** A tools run of a conversation bound to an assistant, with file use on its arm; the provider answers `order` call by call. */
    async function startRun(order: Array<'transient' | 'plain' | 'ok'>): Promise<Rig> {
        const r = await nodeRig({ itemExtra: { tools: true }, auth: { tools: true, files: true }, conversationExtra: { assistantId: ASSISTANT } }, { loopFor: unattendedLoopFor })
        const db = DBState.db
        db.utilityAssistants = [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Iris' }] as unknown as typeof db.utilityAssistants
        const model = scheduleRunModel(db, db.taskPresets[0])
        const arms: Record<string, unknown> = {}
        for (const item of db.utilitySchedules as unknown as Array<Record<string, unknown>>) {
            arms[item.id as string] = makeArm(await scheduleArmHash(item, model) as string, SLOT_AT - 3_600_000, { tools: true, files: true })
        }
        h.put({ v: 1, runs: { on: true }, arms })
        let call = 0
        r.request.mockImplementation(async (_copy: unknown, rest: ToolRunRequest) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            const kind = order[Math.min(call++, order.length - 1)]
            return kind === 'ok' ? { type: 'success', result: 'done' } : { type: 'fail', result: 'x', failByServerError: kind === 'transient' }
        })
        await r.runner.trigger()
        return r
    }

    test('(NR) a run without a reply sends one exception-report holding the start row', async () => {
        const r = await startRun(['plain'])

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
        expect(r.appends).toHaveLength(1)
        const header = headerAt(r, 0)
        expect(header.kind).toBe('exception-report')
        expect(header.blob.tools).toEqual({ ran: 0, policy: 'deny', exceptions: [START_ROW] })
    })

    test('(NR) the row is added once across a retry', async () => {
        const r = await startRun(['transient', 'ok'])

        expect(r.appends).toHaveLength(1)
        const header = headerAt(r, 0)
        expect(header.kind).toBe('reply')
        expect(header.blob.tools).toEqual({ ran: 0, policy: 'deny', exceptions: [START_ROW] })
        expect(asked.filter((route) => route === 'bound')).toHaveLength(2)
    })
})

const DAY = 86_400_000
const bytesOf = (text: string): Buffer => Buffer.from(text, 'utf8')

type Waiting = { key: string, header: Record<string, unknown> & { bodyBytes: number, blob: Record<string, unknown> }, text: string }

/** A reply that waits since `n` days before the slot under test, from the line `deliverNode` posts. */
function waitingRecord(n: number, usage: number, text = `reply ${n}`): Waiting {
    const base = JSON.parse(DELIVERED_HEADER_LINE) as Waiting['header']
    const slot = `2026-12-${19 - n}T11:55`
    const key = schedRecordKey(ITEM_ID, slot, SLOT_AT - n * DAY, 1)
    const readRule = { kind: 'node-text', v: 1, usage: { input: usage, output: 0, cacheRead: 0, cacheWrite: 0 } }
    return { key, text, header: { ...base, key, bodyBytes: bytesOf(text).length, blob: { ...base.blob, slot, slotAt: SLOT_AT - n * DAY, text: `message ${n}`, readRule } } }
}

/** The real reader over a scripted server; `faults` break one of its three steps. */
function waitingServer(records: Waiting[] = []) {
    const faults: { list?: number | 'throw', body?: number, tree?: boolean, onBody?: (record: Waiting) => number | undefined, onProof?: () => void } = {}
    const count = { lists: 0, proofs: 0 }
    const seams: WaitingSeams = {
        list: async () => {
            count.lists += 1
            if (faults.list === 'throw') {
                throw new Error('timeout')
            }
            if (faults.list !== undefined) {
                return { status: faults.list, body: faults.list === 403 ? { code: 'schedule-runner-refused' } : null }
            }
            return { status: 200, body: { restoreGen: 0, next: null, items: records.map(({ key, header }) => ({ key, class: 'deliver', header })) } }
        },
        body: async (key) => {
            const record = records.find((each) => each.key === key)!
            const status = faults.onBody?.(record) ?? faults.body
            const bytes = bytesOf(record.text)
            return status === undefined ? { status: 200, body: { b64: bytes.toString('base64'), total: bytes.length } } : { status, body: null }
        },
        stamp: () => ({ known: true, stamp: 'stamp-1' }),
        runIds: () => new Set([ITEM_ID]),
        saved: getSavedConversation,
        currentTree: async (judge) => {
            count.proofs += 1
            faults.onProof?.()
            return faults.tree === false ? { current: false } : { current: true, value: judge() }
        },
        sleep: async () => { },
        now: () => 0,
    }
    return { faults, count, read: createWaitingReplies(seams) }
}

const usageEntry = (input: number) => ({ modelKey: 'm', reported: { input, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
const spend = (input: number): void => { addUsageTo(CONVERSATION_ID, usageEntry(input)) }
const capAt = (tokens: number): void => { (getSavedConversation(CONVERSATION_ID)!.record as Record<string, unknown>).cap = { tokens } }

/** What a page's import does to the conversation: the two turns and the usage, in one step. */
function importRecord(record: Waiting, usage: number): void {
    const { user, assistant } = scheduledPairOf(record.key, readBlob(JSON.stringify(record.header.blob))!, record.text, 0)
    expect(importScheduledPair(CONVERSATION_ID, user, assistant, null, 100_000)).toEqual({ ok: true })
    spend(usage)
}

const sentContents = (r: Rig): string[][] => r.request.mock.calls
    .map((call) => call[1] as { previewBody?: boolean, formated: Array<{ content: string }> })
    .filter((rest) => rest.previewBody !== true)
    .map((rest) => rest.formated.slice(1).map((message) => message.content))

describe('T19 no clear answer about the waiting replies: the slot waits', () => {
    const faults = [
        ['the list answers 500', { list: 500 }], ['the list times out', { list: 'throw' }], ['a body answers 500', { body: 500 }], ['the tree is not current', { tree: false }],
    ] as const

    test.each(faults)('%s: no claim and no request, and a later pass runs it', async (_name, fault) => {
        const server = waitingServer([waitingRecord(1, 0)])
        Object.assign(server.faults, fault)
        const r = await nodeRig({}, { waiting: server.read })
        await r.runner.trigger()
        expect(r.claims).not.toHaveBeenCalled()
        expect(runRequests(r)).toBe(0)
        expect(h.ledger()).toBeUndefined()
        Object.assign(server.faults, { list: undefined, body: undefined, tree: undefined })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('after the grace it reads missed', async () => {
        const server = waitingServer()
        server.faults.list = 500
        const r = await nodeRig({}, { waiting: server.read })
        await r.runner.trigger()
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'late' })
        expect(r.claims).not.toHaveBeenCalled()
    })

    test('T20 a server that refuses the runner the list: the run goes ahead with no proof asked', async () => {
        const server = waitingServer()
        server.faults.list = 403
        const r = await nodeRig({}, { waiting: server.read })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(server.count.proofs).toBe(0)
    })

    test('a restore while the replies are read leaves the record on the generation before it', async () => {
        let gen = 0
        const server = waitingServer()
        server.faults.onProof = () => { gen = 1 }
        const r = await nodeRig({}, { waiting: server.read, restoreGenNow: () => gen })
        await r.runner.trigger()
        expect(JSON.parse(r.appends[0].headerLine).restoreGen).toBe(0)
    })
})

describe('T21 waiting replies too long for the model together', () => {
    const tooMany: ScheduledRunSeams['estimate'] = async (messages) => (messages.filter((message) => message.content.startsWith('reply ')).length > 2 ? 10_000_000 : 0)

    test('the newest stay, nothing in the request says so, and every attempt sends the same', async () => {
        const server = waitingServer([1, 2, 3, 4, 5].map((n) => waitingRecord(n, 0)))
        const r = await nodeRig({}, { waiting: server.read, estimate: tooMany, failFirst: 1 })
        await r.runner.trigger()
        const expected = ['earlier question', 'earlier answer', 'message 2', 'reply 2', 'message 1', 'reply 1', 'good morning']
        expect(sentContents(r)).toEqual([expected, expected])
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('saved turns that are too long by themselves skip the slot before any claim', async () => {
        const server = waitingServer([waitingRecord(1, 0)])
        const r = await nodeRig({}, { waiting: server.read, estimate: async () => 10_000_000 })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long' })
        expect(server.count.lists).toBe(1)
        expect(r.claims).not.toHaveBeenCalled()
    })
})

describe('the token cap counts waiting replies', () => {
    test('T22 saved usage under the cap and waiting usage that reaches it: skipped conversation-cap with no claim', async () => {
        const server = waitingServer([waitingRecord(1, 600)])
        const r = await nodeRig({}, { waiting: server.read })
        spend(400)
        capAt(1000)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
        expect(r.claims).not.toHaveBeenCalled()
        expect(runRequests(r)).toBe(0)
    })

    test('T27 a reply whose text is left unread counts', async () => {
        const server = waitingServer([waitingRecord(1, 0, 'x'.repeat(2 * 1024 * 1024)), waitingRecord(2, 1000)])
        const r = await nodeRig({}, { waiting: server.read })
        capAt(1000)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
        expect(r.claims).not.toHaveBeenCalled()
    })

    test('T28a a page imported the reply that reaches the cap while its body was read: skipped with no claim', async () => {
        const record = waitingRecord(1, 600)
        const server = waitingServer([record])
        const r = await nodeRig({}, { waiting: server.read })
        spend(400)
        capAt(1000)
        server.faults.onBody = () => {
            importRecord(record, 600)
            capAt(1000)
            return 404
        }
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
        expect(r.claims).not.toHaveBeenCalled()
    })

    test('T28b usage that lands during the claim on top of a waiting reply: the stretch skips', async () => {
        const server = waitingServer([waitingRecord(1, 500)])
        const r = await nodeRig({}, { waiting: server.read, onClaim: () => { spend(500) } })
        capAt(1000)
        await r.runner.trigger()
        expect(r.claims).toHaveBeenCalled()
        expect(runRequests(r)).toBe(0)
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
    })

    test('T28c a reply imported during the claim is counted once: just under the cap the run goes ahead', async () => {
        const record = waitingRecord(1, 600)
        const server = waitingServer([record])
        const r = await nodeRig({}, { waiting: server.read, onClaim: () => { importRecord(record, 600); capAt(1001) } })
        spend(400)
        capAt(1001)
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(sentContents(r)[0]).toEqual(['earlier question', 'earlier answer', 'message 1', 'reply 1', 'good morning'])
    })
})
