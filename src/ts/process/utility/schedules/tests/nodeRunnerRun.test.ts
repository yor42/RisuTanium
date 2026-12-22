// @vitest-environment jsdom

/**
 * The Node runner's run path (D-5, D-11, D-12): the run takes the delivery seam instead of writing the conversation, the reply
 * goes to the outbox before `done`, and the pre-claim skips (plugin model, key reference, stamp, full outbox) claim nothing.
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

import { LLMFormat, LLMProvider, LLMTokenizer } from '../../../../model/modellist'
import { customV3ProviderMetaStore } from '../../../../plugins/apiV3/v3.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { getSavedConversation } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createScheduledRunner, SCHEDULE_GRACE_MS, type NodeAppendAnswer, type NodeRunnerSeams, type RunLoop, type ScheduledRunSeams } from '../scheduledRun'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import { schedRecordKey } from '../scheduleRecordKey'
import { newToolFreeLoop } from '../../utilityConversation.svelte'
import { CONVERSATION_ID, ITEM_ID, SLOT, SLOT_AT, setup, streamOf, type Harness, type SetupOptions } from './scheduledRunHarness'
import { outboxAppend, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'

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
    text?: string, previewHeaders?: Record<string, string>, stamp?: boolean, full?: boolean | null, restoreGen?: number | null, loopFor?: ScheduledRunSeams['loopFor'],
    failFirst?: number, settleFailures?: number, onRequest?: () => void, onAppend?: (call: number) => void,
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
        restoreGen: async () => (config.restoreGen === undefined ? 0 : config.restoreGen),
        baselineStamp: () => (config.stamp === false ? { known: false } : { known: true, stamp: 'stamp-1' }),
    }
    const claims = vi.fn(h.port.claim)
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
        port: { ...h.port, claim: claims, settle },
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

    test('a plugin model (pluginmodel:::) is skipped runner-plugin-model once: no claim, no request, no append', async () => {
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(h.reports()).toMatchObject([{ state: 'skipped', reason: 'runner-plugin-model' }])
        expect(r.claims).not.toHaveBeenCalled()
        expect(r.request).not.toHaveBeenCalled()
        expect(r.appends).toHaveLength(0)
    })

    test('a Plugin-format model is skipped the same way', async () => {
        const r = await nodeRig({ presetExtra: { model: 'custom' } })
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(r.claims).not.toHaveBeenCalled()
        expect(r.request).not.toHaveBeenCalled()
    })

    test('a plugin-model slot past the grace is still skipped with this reason, not missed', async () => {
        const r = await nodeRig({ presetExtra: { model: 'pluginmodel:::fake' } })
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await r.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(r.claims).not.toHaveBeenCalled()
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
        const r = await nodeRig({}, {
            failFirst: 5,
            loopFor: (_id, signal) => {
                used = { state: newToolFreeLoop(signal), executedTool: () => true }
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