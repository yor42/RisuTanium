// @vitest-environment jsdom

/**
 * The page runner of scheduled runs, the settle side. REAL: the runner, the claim port over the state chain, the
 * conversation engine and writer, the run registry. MOCKED: the byte store (a memory store), the model request, `DBState`
 * (a plain object), the save loop (a fake) and the clock, zone and visibility (seams).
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

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { abortScheduledRunsForRestore } from '../scheduleClaimRegistry'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { getSavedConversation, setConversationWriterParams } from '../../conversations/conversationStore'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { abortAllUtilityRuns, utilityRunLive } from '../../utilityRuns.svelte'
import { createScheduledRunner } from '../scheduledRun'
import { CONVERSATION_ID, ITEM_ID, OWNER, SLOT, SLOT_AT, flush, setup, streamOf, until, type Harness } from './scheduledRunHarness'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const turns = () => getSavedConversation(CONVERSATION_ID)!.turns
type Arg = { usageSink?: (entry: UsageSinkEntry) => void }
const spend = (arg: Arg, tokens: number): void => {
    arg.usageSink?.({ modelKey: 'm', reported: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
}
const dayTokens = () => (h.file().day as { tokens: number } | undefined)?.tokens

describe('a reply the provider ended before it was finished', () => {
    const streamed = (reason: string) => ({
        type: 'streaming', result: new ReadableStream<Record<string, string>>({
            start(controller) {
                controller.enqueue({ '0': 'wor' })
                controller.enqueue({ '0': 'words', __finish_reason: reason })
                controller.close()
            },
        }),
    })
    const whole = (finishReason: string) => ({ type: 'success', result: 'words', finishReason })

    test.each([
        ['streamed pause_turn', () => streamed('pause_turn'), 'stopped'],
        ['streamed server_timeout', () => streamed('server_timeout'), 'stopped'],
        ['whole pause_turn', () => whole('pause_turn'), 'stopped'],
        ['whole server_timeout', () => whole('server_timeout'), 'stopped'],
        ['guard: streamed end_turn', () => streamed('end_turn'), 'done'],
        ['guard: whole max_tokens', () => whole('max_tokens'), 'done'],
    ])('%s is stored as %s', async (_label, answer, state) => {
        h = await setup()
        rig.request.mockImplementation(async () => answer())
        await h.runner.trigger()
        expect(turns().at(-1)).toMatchObject({ role: 'assistant', content: 'words', state })
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})

describe('T22: done only after a covering commit', () => {
    test('a held commit leaves the entry claimed with the run already ended; the commit makes it done', async () => {
        h = await setup()
        h.loop.auto = false
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const running = h.runner.trigger()
        await until(() => turns().length === 4 && h.loop.waiters.length > 0)
        expect(h.ledger()).toMatchObject({ state: 'claimed' })
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
        h.loop.commit()
        await running
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a save loop that stops during the wait gives failed not-saved', async () => {
        h = await setup()
        h.loop.auto = false
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const running = h.runner.trigger()
        await until(() => turns().length === 4 && h.loop.waiters.length > 0)
        h.loop.stop()
        await running
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-saved' })
        expect(turns()[3].content).toBe('reply')
    })

    test('a loop that adds no mark gives failed not-saved', async () => {
        h = await setup()
        h.loop.live = false
        rig.request.mockImplementation(async () => streamOf(['reply']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-saved' })
    })

    test('a commit that never comes gives failed not-saved at the ceiling', async () => {
        h = await setup()
        h.loop.auto = false
        h.loop.deps.setTimer = (fn) => window.setTimeout(fn, 0)
        rig.request.mockImplementation(async () => streamOf(['reply']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-saved' })
    })

    test('a reply over the turn bound gives failed not-stored with no wait for a commit', async () => {
        h = await setup()
        h.loop.auto = false
        rig.request.mockImplementation(async () => {
            setConversationWriterParams({ maxPages: 0 })
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-stored' })
        expect(turns()).toHaveLength(3)
        expect(h.loop.waiters).toHaveLength(0)
    })

    test('a save loop stopped before the reply is stored gives failed not-saved and stores nothing', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => {
            rig.parked = true
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'not-saved' })
        expect(turns()).toHaveLength(3)
    })

    test('a restore during the commit wait gives failed interrupted, with the reply kept', async () => {
        h = await setup()
        h.loop.auto = false
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const running = h.runner.trigger()
        await until(() => turns().length === 4 && h.loop.waiters.length > 0)
        const clear = await disarmSchedulesForRestore()
        await running
        if (clear.ok) {
            clear.release()
        }
        await flush()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(turns()[3].content).toBe('reply')
    })

    test('a restore that is only asking does not delay the settle of a run that already ended', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const { beginRestoreRun } = await import('../../../../drive/restoreInProgress')
        let restore: ReturnType<typeof beginRestoreRun> | null = null
        rig.request.mockImplementation(async () => {
            restore = beginRestoreRun()
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        ;(restore as { end(o: 'canceled'): void } | null)?.end('canceled')
    })
})

describe('E3/E2: a restore whose seal is lifted before the run settles', () => {
    test('a restore that ends while the request is still pending records failed interrupted, not stopped', async () => {
        h = await setup()
        let release!: () => void
        rig.request.mockImplementation(async () => {
            await new Promise<void>((resolve) => { release = resolve })
            return streamOf(['late'])
        })
        const running = h.runner.trigger()
        await until(() => release !== undefined)
        const clear = await disarmSchedulesForRestore()
        if (clear.ok) {
            clear.release()
        }
        release()
        await running
        await flush()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('a restore abort during the commit wait records failed interrupted, not not-saved', async () => {
        h = await setup()
        h.loop.auto = false
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const running = h.runner.trigger()
        await until(() => turns().length === 4 && h.loop.waiters.length > 0)
        // The abort alone, with no seal held: the run's own verdict is what the ledger reads.
        abortScheduledRunsForRestore()
        await running
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('a run that spent tokens while the seal was held adds none to the day', async () => {
        h = await setup()
        let release!: () => void
        rig.request.mockImplementation(async (arg: Arg) => {
            await new Promise<void>((resolve) => { release = resolve })
            spend(arg, 700)
            return streamOf(['late'])
        })
        const running = h.runner.trigger()
        await until(() => release !== undefined)
        const clear = await disarmSchedulesForRestore()
        release()
        await running
        if (clear.ok) {
            clear.release()
        }
        await flush()
        expect(dayTokens() ?? 0).toBe(0)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })
})

describe('T23: the report rule', () => {
    test('a done run is not reported; a failed one is reported once', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        await h.runner.trigger()
        expect(h.reports()).toEqual([])
        h.runner.stop()
        h = await setup()
        rig.request.mockImplementation(async () => ({ type: 'fail', result: 'nope' }))
        await h.runner.trigger()
        await h.runner.trigger()
        expect(h.reports()).toMatchObject([{ id: ITEM_ID, slot: SLOT, state: 'failed', reason: 'provider error' }])
    })

    test('a failed run with no listener leaves the report unremembered, so a listener added later still gets the next offer', async () => {
        h = await setup({ listener: false })
        rig.request.mockImplementation(async () => ({ type: 'fail', result: 'nope' }))
        await h.runner.trigger()
        expect(h.reports()).toEqual([])
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
    })
})

describe('T25: the tokens a run adds to the day', () => {
    test('a single attempt adds what it spent', async () => {
        h = await setup()
        rig.request.mockImplementation(async (arg: Arg) => {
            spend(arg, 500)
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(dayTokens()).toBe(500)
    })

    test('a retry carries the earlier attempt through noteAttempt and settles only the last attempt', async () => {
        h = await setup()
        let calls = 0
        rig.request.mockImplementation(async (arg: Arg) => {
            calls += 1
            if (calls === 1) {
                spend(arg, 100)
                return { type: 'fail', result: 'x', failByServerError: true }
            }
            spend(arg, 200)
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(calls).toBe(2)
        expect(h.sleeps).toEqual([20_000])
        expect(dayTokens()).toBe(300)
        expect(h.ledger()).toMatchObject({ state: 'done', attempts: 2 })
    })

    test('a token cap met while noting a retry ends the run failed cap-tokens and carries nothing more', async () => {
        h = await setup({ seed: { caps: { tokensPerDay: 1000 } } })
        rig.request.mockImplementation(async (arg: Arg) => {
            spend(arg, 5000)
            return { type: 'fail', result: 'x', failByServerError: true }
        })
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
        expect(dayTokens()).toBe(5000)
    })
})
describe('E4: the run, its timer and its keep-alive end on every path', () => {
    const paths: Array<[string, () => void, string]> = [
        ['done', () => { rig.request.mockImplementation(async () => streamOf(['reply'])) }, 'done'],
        ['a provider failure', () => { rig.request.mockImplementation(async () => ({ type: 'fail', result: 'x' })) }, 'failed'],
        ['a loop that adds no mark', () => { h.loop.live = false; rig.request.mockImplementation(async () => streamOf(['reply'])) }, 'failed'],
        ['a reply the writer refuses', () => {
            rig.request.mockImplementation(async () => {
                setConversationWriterParams({ maxPages: 0 })
                return streamOf(['reply'])
            })
        }, 'failed'],
    ]
    test.each(paths)('%s', async (_label, arrange, state) => {
        h = await setup()
        arrange()
        const during: string[][] = []
        const request = rig.request.getMockImplementation()
        rig.request.mockImplementation(async (arg: unknown) => {
            during.push(inFlightKinds())
            return await request?.(arg)
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state })
        expect(during[0]).toContain('utility')
        expect(inFlightKinds()).not.toContain('utility')
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
    })
})

describe('T15: a report equals the stored entry', () => {
    test('a skipped slot is reported with the time the ledger holds, not the runner clock', async () => {
        h = await setup({ paused: true, portSkewMs: 5 })
        await h.runner.trigger()
        await flush()
        const stored = h.ledger()
        expect(stored).toMatchObject({ state: 'skipped', reason: 'paused' })
        expect(h.reports()).toHaveLength(1)
        expect(h.reports()[0].at).toBe(stored!.at)
        expect(h.reports()[0].slotAt).toBe(stored!.slotAt)
    })

    test('a failed settle is reported with the time the ledger holds', async () => {
        h = await setup({ portSkewMs: 7 })
        rig.request.mockImplementation(async () => ({ type: 'fail', result: 'x' }))
        await h.runner.trigger()
        await flush()
        const stored = h.ledger()
        expect(stored).toMatchObject({ state: 'failed' })
        expect(h.reports()).toHaveLength(1)
        expect(h.reports()[0].at).toBe(stored!.at)
    })
})

describe('T28: a claim\'s own reports never delay its run', () => {
    test('an outcomes seam that never resolves still lets a claim with reports reach the run', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        // A claim that answers with a displaced report, as one over a stranded claim does; the order's outcomes never settle.
        const stranded = { id: ITEM_ID, slot: 'earlier', slotAt: 1, state: 'failed' as const, reason: 'interrupted', at: 2 }
        const port = { ...h.port, claim: async (args: Parameters<typeof h.port.claim>[0]) => {
            const claim = await h.port.claim(args)
            return { ...claim, reports: [stranded] }
        } }
        const orders: Array<readonly string[] | null> = []
        const runner = createScheduledRunner({ ...h.seams, port, outcomes: (ids) => { orders.push(ids); return new Promise<void>(() => { }) } })
        void runner.trigger()
        await until(() => turns().length >= 3)
        expect(turns()[2].content).toBe('good morning')
        expect(orders).toEqual([[ITEM_ID]])
        runner.stop()
    })
})