// @vitest-environment jsdom

/**
 * The page runner of scheduled runs, the claim and start side. REAL: the runner, the claim port over the state chain, the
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
import { getSavedConversation } from '../../conversations/conversationStore'
import { beginRestoreRun } from '../../../../drive/restoreInProgress'
import { abortAllUtilityRuns, startUtilityRun, utilityRunLive } from '../../utilityRuns.svelte'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { setSchedulePaused, updateSchedule } from '../scheduleStore'
import { createScheduledRunner, SCHEDULE_GRACE_MS, type ScheduledRunSeams } from '../scheduledRun'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { DBState } from '../../../../stores.svelte'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT, flush, setup, until, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const turns = () => getSavedConversation(CONVERSATION_ID)!.turns

describe('AS1: a due, armed, idle slot runs once', () => {
    test('one sched user turn, one streamed reply, done after the commit', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['Good ', 'morning!']))

        await h.runner.trigger()

        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(rig.outer).not.toHaveBeenCalled()
        const stored = turns()
        expect(stored.map((turn) => turn.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
        expect(stored[2].content).toBe('good morning')
        expect(stored[2].sched).toEqual({ id: ITEM_ID, slot: SLOT })
        expect(stored[3].content).toBe('Good morning!')
        expect(h.ledger()).toMatchObject({ state: 'done', slot: SLOT, slotAt: SLOT_AT })
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
        expect(h.reports()).toEqual([])
    })
})

/** A reply stream that never produces anything, until it is cancelled. */
const hang = () => ({ type: 'streaming', result: new ReadableStream<Record<string, string>>({ pull: () => new Promise<void>(() => { }) }) })
const reply = (text = 'ok') => rig.request.mockImplementation(async () => streamOf([text]))
const writesToState = () => (h.store.writes as string[]).filter((key) => key.includes('schedule-state')).length

describe('T7: one slot, one run', () => {
    test('two triggers during one pass give one request', async () => {
        h = await setup()
        reply()
        await Promise.all([h.runner.trigger(), h.runner.trigger()])
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a resolved slot gives no second run', async () => {
        h = await setup()
        reply()
        await h.runner.trigger()
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(turns()).toHaveLength(4)
    })

    test('a claim another owner already holds gives no request and no turn', async () => {
        h = await setup()
        reply()
        const held = await h.port.claim({ id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, armHash: (h.file().arms as Record<string, { hash: string }>)[ITEM_ID].hash, abort: () => { } })
        expect(held.ok).toBe(true)
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(turns()).toHaveLength(2)
    })
})

describe('T10-T13: static preconditions, grace and waits', () => {
    test('a paused item is skipped: paused, with no request', async () => {
        h = await setup({ paused: true })
        reply()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'paused' })
        expect(h.reports()).toMatchObject([{ state: 'skipped', reason: 'paused' }])
    })

    test('an unarmed item is skipped: needs-confirmation', async () => {
        h = await setup({ armed: false })
        reply()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'needs-confirmation' })
    })

    test('a paused and an unarmed item stay skipped past the grace, not missed', async () => {
        h = await setup({ paused: true })
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'paused' })
        h.runner.stop()
        h = await setup({ armed: false })
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'needs-confirmation' })
    })

    test('T3b-10 an armed tools item is skipped tools-marked at its slot before the claim and reported; the same item without tools runs', async () => {
        h = await setup({ itemExtra: { tools: true, onException: 'deny' } })
        reply()
        const claim = vi.spyOn(h.port, 'claim')
        await h.runner.trigger()
        expect(claim).not.toHaveBeenCalled()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'tools-marked' })
        expect(h.reports()).toMatchObject([{ state: 'skipped', reason: 'tools-marked' }])
        h.runner.stop()
        h = await setup()
        reply()
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('T3b-10 an unarmed tools item reports tools-marked, not needs-confirmation, and stays skipped past the grace', async () => {
        h = await setup({ armed: false, itemExtra: { tools: true } })
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 60_000
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'tools-marked' })
    })

    test('T3b-10 a runner with the server runner seam does not skip a tools item as tools-marked', async () => {
        h = await setup({ itemExtra: { tools: true } })
        reply()
        const node: NonNullable<ScheduledRunSeams['nodeRunner']> = {
            append: async () => ({ status: 200, code: null }),
            outboxFull: async () => false,
            restoreGen: async () => 0,
            plugins: async () => 'go',
            baselineStamp: () => ({ known: true, stamp: 'stamp-1' }),
        }
        const runner = createScheduledRunner({ ...h.seams, nodeRunner: node, storeKind: async () => 'node' })
        await runner.trigger()
        runner.stop()
        expect(h.ledger()?.reason).not.toBe('tools-marked')
    })

    test('a conversation that is gone is skipped: conversation', async () => {
        h = await setup({ itemExtra: { target: { kind: 'utility', conversationId: 'gone' } } })
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation' })
    })

    test('a stopped save loop is skipped: saving-stopped', async () => {
        h = await setup()
        rig.stopped = true
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'saving-stopped' })
    })

    test('a parked page waits within the grace and is missed past it with the wait reason', async () => {
        h = await setup()
        rig.parked = true
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toBeUndefined()
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 1
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'cannot-save' })
    })

    test('a busy conversation waits and is missed past the grace with reason busy', async () => {
        h = await setup()
        const foreign = startUtilityRun(CONVERSATION_ID)
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toBeUndefined()
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 1
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'busy' })
        foreign?.end()
    })

    test('the wait ends with the foreign run: the slot runs once it ends', async () => {
        h = await setup()
        reply()
        const foreign = startUtilityRun(CONVERSATION_ID)
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        foreign?.end()
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a restore under way waits, and the slot is missed with reason restore past the grace', async () => {
        h = await setup()
        const restore = beginRestoreRun()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 1
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'restore' })
        restore.end('canceled')
    })

    test('an unwaited slot past the grace is missed: late', async () => {
        h = await setup()
        h.clock.now = SLOT_AT + SCHEDULE_GRACE_MS + 1
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'late' })
    })

    test('a hidden page makes no pass: no request and no state write', async () => {
        h = await setup()
        h.visible.value = false
        const before = writesToState()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(writesToState()).toBe(before)
    })

    test('the switch off gives no request and no state write', async () => {
        h = await setup({ seed: { runs: { on: false } } })
        const before = writesToState()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(writesToState()).toBe(before)
    })
})

/** The live view of the schedule item, as the writers take it. */
function viewOfItem(): ScheduleView {
    const list = readSchedules(DBState.db.utilitySchedules)
    const view = list.kind === 'list' ? list.items.find((candidate) => candidate.status === 'readable' && candidate.envelope.id === ITEM_ID) : undefined
    if (view === undefined) {
        throw new Error('item missing')
    }
    return view
}

describe('T12: the synchronous stretch re-checks what the claim could not', () => {
    const wrapClaim = (after: () => void) => createScheduledRunner({
        ...h.seams,
        port: { ...h.port, claim: async (args) => { const result = await h.port.claim(args); after(); return result } },
    })

    test('an item edited after the claim is skipped: changed, the claim settles and nothing is requested', async () => {
        h = await setup()
        reply()
        const runner = wrapClaim(() => {
            expect(updateSchedule(viewOfItem(), (copy) => { copy.text = 'edited' }, NOW)).toEqual({ ok: true })
        })
        await runner.trigger()
        runner.stop()
        expect(rig.request).not.toHaveBeenCalled()
        expect(turns()).toHaveLength(2)
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'changed' })
    })

    test('an item paused after the claim is skipped: paused', async () => {
        h = await setup()
        const runner = wrapClaim(() => {
            expect(setSchedulePaused(viewOfItem(), true)).toEqual({ ok: true })
        })
        await runner.trigger()
        runner.stop()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'paused' })
    })

    test('a run another owner starts after the claim is missed: busy, with no turn appended', async () => {
        h = await setup()
        let foreign: ReturnType<typeof startUtilityRun> = null
        const runner = wrapClaim(() => { foreign = startUtilityRun(CONVERSATION_ID) })
        await runner.trigger()
        runner.stop()
        expect(rig.request).not.toHaveBeenCalled()
        expect(turns()).toHaveLength(2)
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'busy' })
        ;(foreign as { end(): void } | null)?.end()
    })

    test('a save loop that parks after the claim is missed: cannot-save', async () => {
        h = await setup()
        const runner = wrapClaim(() => { rig.parked = true })
        await runner.trigger()
        runner.stop()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'cannot-save' })
    })

    test('the page hidden after the claim is missed: hidden', async () => {
        h = await setup()
        const runner = wrapClaim(() => { h.visible.value = false })
        await runner.trigger()
        runner.stop()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'hidden' })
    })

    test('a restore that starts after the claim is missed: restore', async () => {
        h = await setup()
        let restore: ReturnType<typeof beginRestoreRun> | null = null
        const runner = wrapClaim(() => { restore = beginRestoreRun() })
        await runner.trigger()
        runner.stop()
        expect(h.ledger()).toMatchObject({ state: 'missed', reason: 'restore' })
        ;(restore as { end(o: 'canceled'): void } | null)?.end('canceled')
    })
})

describe('T13: the caps refuse a claim and the slot is skipped', () => {
    test('the runs cap gives skipped cap-runs with no request', async () => {
        h = await setup({ seed: { day: { date: '2026-12-19', runs: 1, tokens: 0 }, caps: { runsPerDay: 1 } } })
        reply()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'cap-runs' })
        expect(h.reports()).toMatchObject([{ state: 'skipped', reason: 'cap-runs' }])
    })

    test('the token cap gives skipped cap-tokens with no request', async () => {
        h = await setup({ seed: { day: { date: '2026-12-19', runs: 0, tokens: 5000 }, caps: { tokensPerDay: 1000 } } })
        reply()
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'cap-tokens' })
    })
})

describe('T18: the minutes cap', () => {
    test('a reply still pending when the minutes run out ends failed timeout, with the run ended', async () => {
        h = await setup({ seed: { caps: { minutes: 1 } } })
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            rig.request.mockImplementation(async () => hang())
            const running = h.runner.trigger()
            // The pass reaches the request through real store I/O; waitFor polls on real time and steps the fake clock.
            await vi.waitFor(() => expect(rig.request).toHaveBeenCalledTimes(1), { timeout: 10_000, interval: 5 })
            expect(rig.request).toHaveBeenCalledTimes(1)
            await vi.advanceTimersByTimeAsync(60_000)
            await running
        } finally {
            vi.useRealTimers()
        }
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'timeout' })
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
        expect(turns()).toHaveLength(3)
    })

    test('with no time limit a pending reply is not ended by time; Stop ends it and frees the run', async () => {
        h = await setup({ seed: { caps: { minutes: 0 } } })
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            rig.request.mockImplementation(async () => hang())
            const running = h.runner.trigger()
            await vi.waitFor(() => expect(rig.request).toHaveBeenCalledTimes(1), { timeout: 10_000, interval: 5 })
            await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
            expect(utilityRunLive(CONVERSATION_ID)).toBe(true)
            expect(h.ledger()).toMatchObject({ state: 'claimed' })
            abortAllUtilityRuns()
            await running
        } finally {
            vi.useRealTimers()
        }
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
    })
})

describe('T7: passes do not overlap', () => {
    test('three triggers during one pass run at most two passes: the later ones join into one more', async () => {
        h = await setup()
        reply()
        let snapshots = 0
        const runner = createScheduledRunner({ ...h.seams, port: { ...h.port, snapshot: async (items) => { snapshots += 1; return await h.port.snapshot(items) } } })
        await Promise.all([runner.trigger(), runner.trigger(), runner.trigger()])
        runner.stop()
        expect(snapshots).toBeLessThanOrEqual(2)
    })
})

describe('T20: the Node store', () => {
    test('gives no request and no state write', async () => {
        h = await setup()
        rig.kind = 'node'
        const before = writesToState()
        h.store.reads.length = 0
        await h.runner.trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(writesToState()).toBe(before)
        expect(h.store.reads).toEqual([])
    })
})

describe('T18: the open conversation is rebuilt around a run', () => {
    test('a scheduled run in the open conversation shows both turns and leaves it idle', async () => {
        h = await setup()
        reply('hello')
        const { utilityConversation, openUtilityConversation } = await import('../../utilityConversation.svelte')
        await openUtilityConversation(CONVERSATION_ID, async () => true)
        await h.runner.trigger()
        expect(utilityConversation.turns.map((turn) => turn.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
        expect(utilityConversation.turns[3].content).toBe('hello')
        expect(utilityConversation.runId).toBeNull()
        expect(utilityConversation.preparing).toBe(false)
    })
})

describe('T19: a restore disarms an in-flight run', () => {
    test('the claim is aborted, the run ends and the entry reads failed interrupted', async () => {
        h = await setup()
        h.loop.auto = false
        let release!: () => void
        rig.request.mockImplementation(async () => {
            await new Promise<void>((resolve) => { release = resolve })
            return streamOf(['late'])
        })
        const running = h.runner.trigger()
        await until(() => release !== undefined)
        expect(utilityRunLive(CONVERSATION_ID)).toBe(true)
        const clear = await disarmSchedulesForRestore()
        release()
        await running
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
        expect(turns().map((turn) => turn.role)).toEqual(['user', 'assistant', 'user'])
        if (clear.ok) {
            clear.release()
        }
        await flush()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })
})