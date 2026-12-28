// @vitest-environment jsdom

/**
 * The content reconcile (A2-T18, T20 to T24, T27, T28, T30 to T32, T21). REAL: the reconcile, the revocation channel, the
 * commands, the list and state-file writers and the conversation engine over a memory byte store. FAKED: the host's `sync` and
 * the probe state (the answers are those the host encoder gives), the preparer (scripted per id, because its own suite covers
 * it), the claim port the round reads (a map of merged ledger entries per requested id that records, and can fail, item reads), the timers and the runner start. Synthetic data only. The mutants
 * "a content patch nulls an id the round did not prepare", "a transient refusal revokes", "the discard check is removed", "no
 * bump at end()", "a failed sync schedules no backoff", "no runner start after a Gen", "the runner start is awaited inside the
 * round", "the sweep runs after the previews", "lastSent starts empty", "no owed event", "invalid-entry is not remembered", "the reconcile nulls a claimed id", "a failed hold read revokes or drops the hold", "no release on an accepted patch", "a refused release clears the hold" turn
 * these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { SchedSyncPatch, SchedSyncResult } from 'src/ts/android/schedHost'
import { rig } from './scheduledRunRig'

const host = vi.hoisted(() => ({
    state: 'open' as 'open' | 'dormant' | 'unavailable' | 'unknown' | 'pending',
    sync: undefined as unknown as (patch: unknown) => Promise<unknown>,
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => host.state,
    nativeSyncState: async () => (host.state === 'pending' ? 'open' : host.state),
    syncScheduledRuns: (patch: unknown) => host.sync(patch),
}))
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

import { DBState } from '../../../../stores.svelte'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { deleteConversation } from '../../conversations/conversationStore'
import { deleteRun, setScheduleSwitch } from '../runCommands'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import type { ScheduleClaimPort, ScheduleRunView, ScheduleSnapshotRead } from '../scheduleClaimPort'
import type { ScheduleRunEntry } from '../scheduleLedger'
import { createReconciler, type ReconcileDeps, type Reconciler } from '../scheduleReconcile'
import { UNKNOWN, beginCommand, capsAreSent, recordContentSent, registerReconcile, resetScheduleRevokeForTests, revoke, sentToken } from '../scheduleRevoke'
import { onRescanRequest } from '../remindRuntime'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'
import { scheduleRunModel } from '../scheduleRunTarget'
import { clearScheduleArmsForRestore, patchScheduleState, resetScheduleStateForTests, writeScheduleArm } from '../scheduleState'
import { createSchedule, deleteSchedule } from '../scheduleStore'
import type { PrepareDueEntry, PrepareResult } from '../scheduledRequestRest'
import { NOW, buildWorld, fileOf, presetOf, putFile, runRaw, viewOf, type RunRawOptions, type World } from './runCommandsFixture'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

type Timer = { ms: number, fn: () => void, live: boolean }
let world: World
let sent: SchedSyncPatch[]
let syncAnswers: SchedSyncResult[]
let events: ScheduleRunEvent[]
let timers: Timer[]
let answers: Map<string, PrepareResult>
let prepareCalls: string[]
let hold: Promise<void> | null
let startRunner: ReturnType<typeof vi.fn>
let reconciler: Reconciler
let marks: number

/** Lets the real asynchronous steps of a round (the arm hash digest) run. */
const settle = async (_times = 0): Promise<void> => {
    await new Promise<void>((resolve) => { setTimeout(resolve, 60) })
}

async function storeRun(id: string, options: RunRawOptions & { armed?: boolean } = {}): Promise<void> {
    const { armed, ...rawOptions } = options
    expect(createSchedule(runRaw(id, 'c1', rawOptions)).ok).toBe(true)
    if (armed === false) {
        return
    }
    const raw = viewOf(id).raw as JsonObject
    const hash = await scheduleArmHash(raw, scheduleRunModel(DBState.db, presetOf(rawOptions.presetId ?? 'p1')))
    expect(hash).not.toBeNull()
    expect((await writeScheduleArm(id, makeArm(hash as string, NOW - 1000))).ok).toBe(true)
}

const prepare: PrepareDueEntry = async (item) => {
    prepareCalls.push(item.id)
    if (hold !== null) {
        await hold
    }
    return answers.get(item.id) ?? { ok: true, entry: { v: 1, kind: 'run', id: item.id, rev: `tok-${item.id}` }, token: `tok-${item.id}` }
}

/** The merged ledger entry the stand-in answers per requested id; an id with no entry here has none. */
let ledgerViews: Map<string, ScheduleRunView['entry']>
/** The id list of every snapshot call that asked for items. */
let snapshotCalls: string[][]
/** Makes every snapshot call that asks for items fail, as an unreadable ledger would. */
let snapshotItemsFail: boolean

const portStandIn: Pick<ScheduleClaimPort, 'snapshot'> = {
    snapshot: async (items): Promise<ScheduleSnapshotRead> => {
        if (items.length > 0) {
            snapshotCalls.push(items.map(({ id }) => id))
            if (snapshotItemsFail) {
                return { ok: false, reason: 'failed' }
            }
        }
        return { ok: true, switchOn: false, caps: CAPS, views: new Map(items.map(({ id }) => [id, { arm: null, entry: ledgerViews.get(id) ?? null }])) }
    },
}

const runEntry = (state: ScheduleRunEntry['state']): ScheduleRunEntry => ({ slot: 'slot-1', slotAt: NOW - 1000, state, at: NOW - 1000, owner: null })
const claimedNow = (...ids: string[]): void => {
    for (const id of ids) {
        ledgerViews.set(id, runEntry('claimed'))
    }
}

function make(overrides: Partial<ReconcileDeps> = {}): Reconciler {
    reconciler = createReconciler({
        prepare, marks: () => marks, startRunner: startRunner as unknown as () => Promise<boolean>, now: () => NOW, zone: () => 'UTC',
        port: () => portStandIn, gate: () => true,
        timers: {
            set: (fn, ms) => {
                const timer: Timer = { ms, fn, live: true }
                timers.push(timer)
                return timer as unknown as ReturnType<typeof setTimeout>
            },
            clear: (handle) => {
                ;(handle as unknown as Timer).live = false
            },
        },
        ...overrides,
    })
    registerReconcile((trigger) => { void reconciler.reconcileContent(trigger) })
    return reconciler
}

const liveTimers = (): Timer[] => timers.filter((timer) => timer.live)
const nullCarrying = (): SchedSyncPatch[] => sent.filter((patch) => Object.values(patch.entries ?? {}).some((value) => value === null))
const entryIds = (patch: SchedSyncPatch): string[] => Object.keys(patch.entries ?? {}).filter((id) => patch.entries?.[id] !== null)

beforeEach(() => {
    world = buildWorld()
    setPageStorageMode({ kind: 'store2' })
    resetScheduleRevokeForTests()
    resetScheduleRunEventsForTests()
    sent = []
    syncAnswers = []
    events = []
    timers = []
    answers = new Map()
    prepareCalls = []
    hold = null
    marks = 0
    ledgerViews = new Map()
    snapshotCalls = []
    snapshotItemsFail = false
    startRunner = vi.fn(async () => true)
    host.state = 'open'
    host.sync = async (patch) => {
        sent.push(patch as SchedSyncPatch)
        return syncAnswers.shift() ?? { ok: true, gen: sent.length }
    }
    onScheduleRunEvent((event) => { events.push(event) })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    reconciler?.dispose()
    registerReconcile(null)
    resetScheduleStateForTests()
    vi.restoreAllMocks()
})

describe('A2-T32 the boot starts in the unknown state', () => {
    test('B (unarmed) is nulled, A (armed) is sent although a prior life may have sent its token, C (transient) is neither', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B', { armed: false })
        await storeRun('C')
        answers.set('C', { ok: false, reason: 'key-unavailable', transient: true })
        make()

        const result = await reconciler.reconcileContent('boot')

        expect(sent).toHaveLength(2)
        expect(sent[0]).toEqual({ entries: { B: null } })
        expect(entryIds(sent[1])).toEqual(['A'])
        expect(sent[1].switch).toEqual({ on: true })
        expect(sent[1].caps).toEqual(CAPS)
        expect(JSON.stringify(sent)).not.toContain('"C"')
        expect(result.kind).toBe('synced')
        expect(reconciler.owed()).toBe(true)
        expect(sentToken('C')).toBe(UNKNOWN)
        expect(sentToken('A')).toBe('tok-A')
        expect(sentToken('B')).toBeUndefined()
    })
})

describe('A2-T22 the sweep comes first', () => {
    test('an id the page no longer knows is nulled, with the switch off, before the first preview', async () => {
        await storeRun('A')
        recordContentSent({}, new Map([['Z', 'old']]))
        make()
        const seen: SchedSyncPatch[][] = []
        let release: () => void = () => { }
        hold = new Promise<void>((resolve) => { release = resolve })

        const running = reconciler.reconcileContent('visible')
        await vi.waitFor(() => expect(prepareCalls).toEqual(['A']))
        seen.push([...sent])
        expect(seen[0]).toEqual([{ entries: { Z: null }, switch: { on: false } }])
        release()
        await running
    })

    test('a run whose conversation is gone is swept before any preview', async () => {
        await storeRun('A')
        recordContentSent({}, new Map([['A', 'old']]))
        expect(deleteConversation('c1')).toBe(true)
        make()

        await reconciler.reconcileContent('visible')

        expect(sent[0]).toEqual({ entries: { A: null }, switch: { on: false } })
        expect(prepareCalls).toEqual([])
    })

    test('a paused run and a run whose arm no longer matches are swept too', async () => {
        await storeRun('A', { paused: true })
        await storeRun('B')
        // B's model changed after it was confirmed: its arm no longer matches the definition.
        ;(viewOf('B').raw as JsonObject).run = { presetId: 'p3' }
        recordContentSent({}, new Map([['A', 'old'], ['B', 'old']]))
        make()

        await reconciler.reconcileContent('visible')

        expect(sent[0]).toEqual({ entries: { A: null, B: null }, switch: { on: false } })
        expect(prepareCalls).toEqual([])
    })
})

describe('A2-T20 and A2-T21 refusals', () => {
    test('a final refusal nulls the id once, before the content patch, and is reported once', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        make()
        await reconciler.reconcileContent('visible')
        expect(sent).toHaveLength(1)
        sent.length = 0

        answers.set('A', { ok: false, reason: 'http' })
        marks += 1
        await reconciler.reconcileContent('marks')
        await reconciler.reconcileContent('marks')

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(events.filter((event) => event.kind === 'prepare-refused')).toEqual([{ kind: 'prepare-refused', id: 'A', reason: 'http' }])
        expect(sentToken('A')).toBeUndefined()
        expect(sentToken('B')).toBe('tok-B')
    })

    test('an invalid entry is revoked, the round is rebuilt without it, and it is not re-sent until its token changes', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'B' })
        make()

        const first = await reconciler.reconcileContent('visible')

        expect(first.kind).toBe('synced')
        expect(sent.map((patch) => JSON.stringify(Object.keys(patch.entries ?? {})))).toEqual(['["A","B"]', '["B"]', '["A"]'])
        expect(sent[1]).toEqual({ entries: { B: null } })
        expect(events).toContainEqual({ kind: 'prepare-refused', id: 'B', reason: 'invalid-entry' })
        sent.length = 0

        await reconciler.reconcileContent('visible')
        expect(sent).toEqual([])

        answers.set('B', { ok: true, entry: { v: 1, id: 'B' }, token: 'tok-B2' })
        await reconciler.reconcileContent('visible')
        expect(sent).toHaveLength(1)
        expect(entryIds(sent[0])).toEqual(['B'])
    })
})

describe('A2-T23 and A2-T31 only a revocation nulls', () => {
    test('a transient refusal three times sends no null, keeps the entry, stays owed and backs off 30 s, 2 min, 10 min', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        await reconciler.reconcileContent('boot')
        sent.length = 0
        answers.set('A', { ok: false, reason: 'key-unavailable', transient: true })

        for (const expected of [30_000, 120_000, 600_000]) {
            await reconciler.reconcileContent('visible')
            expect(reconciler.owed()).toBe(true)
            const [timer] = liveTimers()
            expect(timer.ms).toBe(expected)
            timer.fn()
            timer.live = false
            await settle()
        }
        await reconciler.reconcileContent('visible')

        expect(liveTimers()).toEqual([])
        expect(nullCarrying()).toEqual([])
        expect(sentToken('A')).toBe('tok-A')
    })

    test('a changed token, a discard, a failed sync and a hide send no null', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        await reconciler.reconcileContent('boot')

        answers.set('A', { ok: true, entry: { v: 1, id: 'A', n: 2 }, token: 'tok-A2' })
        syncAnswers.push({ ok: false, code: 'io' })
        await reconciler.reconcileContent('visible')
        marks += 1
        await reconciler.onHide()

        expect(nullCarrying()).toEqual([])
        expect(sentToken('A')).toBe('tok-A2')
    })
})

describe('A2-T18 and A2-T24 rounds', () => {
    test('two triggers with no change send one patch; the second sends nothing', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()

        await reconciler.reconcileContent('boot')
        const second = await reconciler.reconcileContent('visible')

        expect(sent).toHaveLength(1)
        expect(second).toEqual({ kind: 'empty', owed: false })
        expect(startRunner).toHaveBeenCalledTimes(1)
    })

    test('callers during a round get the result of one round that started after their call', async () => {
        await storeRun('A')
        make()
        let release: () => void = () => { }
        hold = new Promise<void>((resolve) => { release = resolve })

        const first = reconciler.reconcileContent('boot')
        await settle()
        const second = reconciler.reconcileContent('visible')
        const third = reconciler.reconcileContent('marks')
        expect(second).toBe(third)
        expect(second).not.toBe(first)
        release()
        await Promise.all([first, second])

        expect(prepareCalls).toEqual(['A', 'A'])
    })

    test('a closed gate reads nothing and sends nothing', async () => {
        await storeRun('A')
        make({ gate: () => false })
        expect(await reconciler.reconcileContent('boot')).toEqual({ kind: 'gated' })
        expect(sent).toEqual([])
        expect(prepareCalls).toEqual([])
    })

    test('a list that is not an array is a failed read: owed, nothing sent', async () => {
        ;(DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules = 'broken'
        make()
        expect(await reconciler.reconcileContent('boot')).toEqual({ kind: 'read-failed', code: 'list-unreadable' })
        expect(reconciler.owed()).toBe(true)
        expect(sent).toEqual([])
    })

    test('a preparer that throws is a final refusal of that id only', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        make({ prepare: async (item) => {
            if (item.id === 'A') {
                throw new Error('boom')
            }
            return { ok: true, entry: { v: 1, id: 'B' }, token: 'tok-B' }
        } })
        await reconciler.reconcileContent('boot')
        expect(entryIds(sent[sent.length - 1])).toEqual(['B'])
        expect(events).toContainEqual({ kind: 'prepare-refused', id: 'A', reason: 'prepare-threw' })
    })
})

describe('A2-T27 the command epoch', () => {
    test('(a) a delete of A and a switch-off during a round discard its patch; the re-run carries neither A nor the switch', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        make()
        let release: () => void = () => { }
        hold = new Promise<void>((resolve) => { release = resolve })

        const running = reconciler.reconcileContent('visible')
        await vi.waitFor(() => expect(prepareCalls).toEqual(['A']))
        expect((await deleteRun(viewOf('A'))).ok).toBe(true)
        expect((await setScheduleSwitch(false)).ok).toBe(true)
        hold = null
        release()
        const first = await running
        await settle()

        expect(first.kind).toBe('discarded')
        const content = sent.filter((patch) => patch.entries !== undefined && entryIds(patch).length > 0)
        expect(content).toHaveLength(1)
        expect(entryIds(content[0])).toEqual(['B'])
        expect(content[0].switch).toBeUndefined()
        expect(JSON.stringify(sent.filter((patch) => patch !== content[0]))).toBe(JSON.stringify([{ entries: { A: null } }, { switch: { on: false } }]))
    })

    test('(b) a round that started after a command began and read the state before its write is discarded at its end', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        const command = beginCommand()
        expect((await revoke({ switchOn: false }, 'command')).ok).toBe(true)
        let release: () => void = () => { }
        hold = new Promise<void>((resolve) => { release = resolve })

        const running = reconciler.reconcileContent('visible')
        await vi.waitFor(() => expect(prepareCalls).toEqual(['A']))
        await patchScheduleState(() => ({ patch: { set: { runs: { on: false } } }, result: null }))
        hold = null
        command.end()
        release()

        expect((await running).kind).toBe('discarded')
        await settle()
        expect(sent.some((patch) => patch.switch?.on === true)).toBe(false)
        expect(fileOf(world).runs).toEqual({ on: false })
    })

    test('a round that starts while a command is open sends nothing and is owed', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        const command = beginCommand()
        const result = await reconciler.reconcileContent('visible')
        expect(result.kind).toBe('discarded')
        expect(reconciler.owed()).toBe(true)
        expect(nullCarrying()).toEqual([])
        command.end()
        await settle()
        expect(sent.some((patch) => patch.entries !== undefined)).toBe(true)
    })
})

describe('A2-T28 convergence after a failed boot sync', () => {
    test('a timeout then a Gen with no other trigger: entries, switch and the runner start arrive, and the start comes from the backoff round', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        syncAnswers.push({ ok: false, code: 'timeout' })
        make()

        const boot = await reconciler.reconcileContent('boot')
        expect(boot).toEqual({ kind: 'refused', code: 'timeout' })
        expect(startRunner).not.toHaveBeenCalled()
        const [timer] = liveTimers()
        expect(timer.ms).toBe(30_000)
        expect(events).toContainEqual({ kind: 'sync-refused', code: 'timeout', channel: 'content' })

        timer.fn()
        timer.live = false
        await settle()

        expect(sent).toHaveLength(2)
        expect(entryIds(sent[1])).toEqual(['A'])
        expect(sent[1].switch).toEqual({ on: true })
        expect(startRunner).toHaveBeenCalledTimes(1)
        expect(reconciler.owed()).toBe(false)
        expect(liveTimers()).toEqual([])
    })

    test('a runner start that never settles does not hold a later round', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        startRunner = vi.fn(() => new Promise<boolean>(() => { }))
        make()

        await reconciler.reconcileContent('boot')
        expect(startRunner).toHaveBeenCalledTimes(1)
        answers.set('A', { ok: true, entry: { v: 1, id: 'A', n: 2 }, token: 'tok-A2' })
        const later = await Promise.race([reconciler.reconcileContent('visible'), new Promise<'held'>((resolve) => { setTimeout(() => resolve('held'), 1500) })])

        expect(later).not.toBe('held')
        expect(sentToken('A')).toBe('tok-A2')
    })
})

describe('A2-T30 the owed events', () => {
    test('a hide while owed emits the owed event once and the next clean round emits cleared once', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        syncAnswers.push({ ok: false, code: 'io' })
        make()
        await reconciler.reconcileContent('boot')
        expect(reconciler.owed()).toBe(true)

        await reconciler.onHide()
        expect(events.filter((event) => event.kind === 'sync-owed-at-hide')).toEqual([{ kind: 'sync-owed-at-hide', cause: 'owed' }])
        expect(events.filter((event) => event.kind === 'sync-owed-cleared')).toHaveLength(1)
        await reconciler.reconcileContent('visible')
        expect(events.filter((event) => event.kind === 'sync-owed-cleared')).toHaveLength(1)
    })

    test('a hide with the counter moved says changed; a hide with neither runs nothing', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        await reconciler.reconcileContent('boot')
        sent.length = 0
        prepareCalls.length = 0

        expect(await reconciler.onHide()).toBeNull()
        expect(prepareCalls).toEqual([])
        marks += 1
        await reconciler.onHide()
        expect(events).toContainEqual({ kind: 'sync-owed-at-hide', cause: 'changed' })
        expect(prepareCalls).toEqual(['A'])
        expect(sent).toEqual([])
    })
})

/** A preparer that reads its limits from the port the round hands it, as the real preparer does. */
const capsReadingPrepare: PrepareDueEntry = async (item, ctx) => {
    const read = await ctx.port.snapshot([])
    if (read.ok === false) {
        return { ok: false, reason: 'ledger-unreadable' }
    }
    const { replyTokens, runsPerDay, maxSchedules, lateMinutes } = read.caps
    const entry: JsonObject = { v: 1, kind: 'run', id: item.id, rev: `tok-${item.id}`, maxTokens: replyTokens, convAllowance: runsPerDay, bound: maxSchedules, late: lateMinutes }
    return { ok: true, entry, token: `tok-${item.id}` }
}

describe('the entries are prepared under the limits the same patch leaves on the host', () => {
    test('host limits 1000 / 10 / 20 / 15 and state limits 500 / 3 / 7 / 5: the first patch carries entries built under 500 / 3 / 7 / 5', async () => {
        putFile(world, { v: 1, runs: { on: true }, caps: { replyTokens: 500, runsPerDay: 3, maxSchedules: 7, lateMinutes: 5 } })
        await storeRun('A')
        make({ prepare: capsReadingPrepare })

        await reconciler.reconcileContent('boot')

        expect(sent).toHaveLength(1)
        expect(sent[0].caps).toMatchObject({ replyTokens: 500, runsPerDay: 3, maxSchedules: 7, lateMinutes: 5 })
        expect(sent[0].entries?.A).toMatchObject({ maxTokens: 500, convAllowance: 3, bound: 7, late: 5 })
    })

    test('a limit that is off on one side takes the other side\'s value', async () => {
        putFile(world, { v: 1, runs: { on: true }, caps: { replyTokens: 0, runsPerDay: 0, maxSchedules: 0, lateMinutes: 0 } })
        await storeRun('A')
        make({ prepare: capsReadingPrepare })

        await reconciler.reconcileContent('boot')

        expect(sent[0].entries?.A).toMatchObject({ maxTokens: 1000, convAllowance: 10, bound: 20, late: 15 })
        expect(sent[0].caps).toMatchObject({ replyTokens: 0, runsPerDay: 0, maxSchedules: 0, lateMinutes: 0 })
    })

    test('host limits below the state limits stay: the entry is built under the stricter of the two', async () => {
        putFile(world, { v: 1, runs: { on: true }, caps: { replyTokens: 5000, runsPerDay: 50, maxSchedules: 90, lateMinutes: 60 } })
        await storeRun('A')
        make({ prepare: capsReadingPrepare })

        await reconciler.reconcileContent('boot')

        expect(sent[0].entries?.A).toMatchObject({ maxTokens: 1000, convAllowance: 10, bound: 20, late: 15 })
    })

    test('a too-large refusal of the entry patch does not keep the limits off the host', async () => {
        putFile(world, { v: 1, runs: { on: true }, caps: { replyTokens: 500 } })
        await storeRun('A')
        syncAnswers.push({ ok: false, code: 'too-large' })
        make({ prepare: capsReadingPrepare })

        const result = await reconciler.reconcileContent('boot')

        expect(result).toEqual({ kind: 'refused', code: 'too-large' })
        expect(sent).toHaveLength(2)
        expect(entryIds(sent[0])).toEqual(['A'])
        expect(sent[1]).toEqual({ caps: expect.objectContaining({ replyTokens: 500 }) })
        expect(capsAreSent({ ...CAPS, replyTokens: 500 })).toBe(true)
        expect(reconciler.owed()).toBe(true)
    })

    test('a refusal other than too-large sends no limits on their own', async () => {
        putFile(world, { v: 1, runs: { on: true }, caps: { replyTokens: 500 } })
        await storeRun('A')
        syncAnswers.push({ ok: false, code: 'io' })
        make({ prepare: capsReadingPrepare })

        await reconciler.reconcileContent('boot')

        expect(sent).toHaveLength(1)
    })
})

describe('a restore that seals while a round previews', () => {
    afterEach(() => {
        resetRestoreInProgressForTests()
    })

    test('the production gate: a seal during the previews leaves the pre-restore entries unsent, and the round is gated and owed', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        make({
            gate: undefined,
            prepare: async (item) => {
                if (item.id === 'B') {
                    await clearScheduleArmsForRestore()
                }
                return { ok: true, entry: { v: 1, id: item.id }, token: `tok-${item.id}` }
            },
        })

        const result = await reconciler.reconcileContent('boot')

        expect(result).toEqual({ kind: 'gated' })
        expect(sent.filter((patch) => patch.entries !== undefined && Object.keys(patch.entries).length > 0)).toEqual([])
        expect(sent.some((patch) => patch.switch !== undefined)).toBe(false)
        expect(reconciler.owed()).toBe(true)
        expect(startRunner).not.toHaveBeenCalled()
    })

    test('the production gate: a restore under way during the previews leaves the entries unsent', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        make({
            gate: undefined,
            prepare: async (item) => {
                if (item.id === 'B') {
                    beginRestoreRun()
                }
                return { ok: true, entry: { v: 1, id: item.id }, token: `tok-${item.id}` }
            },
        })

        const result = await reconciler.reconcileContent('boot')

        expect(result).toEqual({ kind: 'gated' })
        expect(sent).toEqual([])
    })

    test('the production gate lets a round with no seal and no restore send', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make({ gate: undefined })

        expect((await reconciler.reconcileContent('boot')).kind).toBe('synced')
    })

    test('a seal that arrives after the patch was queued behind another write still stops it', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        let open = true
        let release: () => void = () => { }
        host.sync = async (patch) => {
            sent.push(patch as SchedSyncPatch)
            if (sent.length === 1) {
                await new Promise<void>((resolve) => { release = resolve })
            }
            return { ok: true, gen: sent.length }
        }
        make({ gate: () => open })
        const slow = revoke({ nulls: ['Z'] }, 'command')
        const running = reconciler.reconcileContent('boot')
        await vi.waitFor(() => expect(prepareCalls).toEqual(['A']))
        await settle()
        open = false
        release()
        await slow

        expect(await running).toEqual({ kind: 'gated' })
        expect(sent).toEqual([{ entries: { Z: null } }])
        expect(reconciler.owed()).toBe(true)
    })
})

/** A boot round that sends A (and B), then A becomes claimed and the preparer refuses it for good, as a past Once answers while its slot runs. */
async function sentThenRefusedWhileClaimed(): Promise<void> {
    putFile(world, { v: 1, runs: { on: true } })
    await storeRun('A')
    make()
    await reconciler.reconcileContent('boot')
    expect(sentToken('A')).toBe('tok-A')
    sent.length = 0
    claimedNow('A')
    answers.set('A', { ok: false, reason: 'no-slots' })
    marks += 1
}
const itemCalls = (): string[][] => snapshotCalls

describe('a claimed id is never revoked by the content reconcile (#2424)', () => {
    test('U1 a final refusal of a claimed id sends no null, stays owed and arms the backoff', async () => {
        await sentThenRefusedWhileClaimed()

        const result = await reconciler.reconcileContent('marks')

        expect(nullCarrying()).toEqual([])
        expect(sentToken('A')).toBe('tok-A')
        expect(result.kind).toBe('empty')
        expect(reconciler.owed()).toBe(true)
        expect(liveTimers().map((timer) => timer.ms)).toEqual([30_000])
    })

    test('U2 the first round after the entry turns terminal sends the null once, from intake-settled', async () => {
        await sentThenRefusedWhileClaimed()
        await reconciler.reconcileContent('marks')
        expect(nullCarrying()).toEqual([])

        ledgerViews.set('A', runEntry('failed'))
        await reconciler.reconcileContent('intake-settled')

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentToken('A')).toBeUndefined()
        expect(reconciler.owed()).toBe(false)
        expect(liveTimers()).toEqual([])
    })

    test('U2 the backoff timer alone releases the null', async () => {
        await sentThenRefusedWhileClaimed()
        await reconciler.reconcileContent('marks')
        expect(nullCarrying()).toEqual([])
        const [timer] = liveTimers()

        ledgerViews.set('A', runEntry('done'))
        timer.fn()
        timer.live = false
        await settle()

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(reconciler.owed()).toBe(false)
    })

    test.each<[string, ScheduleRunView['entry']]>([
        ['terminal', runEntry('failed')],
        ['absent', null],
        ['opaque', 'opaque'],
    ])('U3 guard: a final refusal of an id whose entry is %s is revoked in the same round', async (_name, entry) => {
        await sentThenRefusedWhileClaimed()
        ledgerViews.set('A', entry)

        await reconciler.reconcileContent('marks')

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(reconciler.owed()).toBe(false)
    })

    test('U4 a failed hold read sends no null and stays owed', async () => {
        await sentThenRefusedWhileClaimed()
        snapshotItemsFail = true

        await reconciler.reconcileContent('marks')

        expect(nullCarrying()).toEqual([])
        expect(sentToken('A')).toBe('tok-A')
        expect(reconciler.owed()).toBe(true)
    })

    test('U6 the hold read asks for exactly the candidate ids', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        make()
        await reconciler.reconcileContent('boot')
        claimedNow('A')
        answers.set('A', { ok: false, reason: 'no-slots' })
        marks += 1

        await reconciler.reconcileContent('marks')

        expect(itemCalls()).toEqual([['A']])
    })

    test('U5 an invalid entry of a claimed Daily is held, reported once, not re-sent, and nulled once the entry is terminal', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        await storeRun('B')
        claimedNow('A')
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'A' })
        make()

        await reconciler.reconcileContent('boot')

        expect(nullCarrying()).toEqual([])
        expect(sent.map((patch) => JSON.stringify(Object.keys(patch.entries ?? {})))).toEqual(['["A","B"]', '["B"]'])
        expect(sentToken('B')).toBe('tok-B')
        expect(reconciler.owed()).toBe(true)
        sent.length = 0

        marks += 1
        await reconciler.reconcileContent('marks')
        expect(sent).toEqual([])
        expect(reconciler.owed()).toBe(true)

        ledgerViews.set('A', runEntry('failed'))
        await reconciler.reconcileContent('intake-settled')
        expect(sent).toEqual([{ entries: { A: null } }])
        expect(reconciler.owed()).toBe(false)
        expect(events.filter((event) => event.kind === 'prepare-refused' && event.id === 'A')).toEqual([{ kind: 'prepare-refused', id: 'A', reason: 'invalid-entry' }])
    })

    test('U8 a patch carrying the held id that the host accepts releases the hold: no null follows', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        claimedNow('A')
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'A' })
        make()
        await reconciler.reconcileContent('boot')
        expect(nullCarrying()).toEqual([])
        expect(reconciler.owed()).toBe(true)
        sent.length = 0

        answers.set('A', { ok: true, entry: { v: 1, kind: 'run', id: 'A', rev: 'tok-A2' }, token: 'tok-A2' })
        marks += 1
        await reconciler.reconcileContent('marks')
        expect(entryIds(sent[0])).toEqual(['A'])
        sent.length = 0

        ledgerViews.set('A', runEntry('failed'))
        await reconciler.reconcileContent('intake-settled')

        expect(nullCarrying()).toEqual([])
        expect(sentToken('A')).toBe('tok-A2')
    })

    test('U9 guard: an invalid entry of an id that was never sent reads nothing and holds nothing', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        make()
        await reconciler.reconcileContent('boot')
        await storeRun('A')
        claimedNow('A')
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'A' })
        sent.length = 0

        await reconciler.reconcileContent('marks')

        expect(itemCalls()).toEqual([])
        expect(nullCarrying()).toEqual([])
        expect(reconciler.owed()).toBe(false)
    })

    test('U7 guard: the sweep still nulls a claimed id whose conversation was deleted, with no hold read', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        await reconciler.reconcileContent('boot')
        claimedNow('A')
        sent.length = 0
        expect(deleteConversation('c1')).toBe(true)

        await reconciler.reconcileContent('visible')

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentToken('A')).toBeUndefined()
        expect(itemCalls()).toEqual([])
    })

    test('a failed hold read after an invalid entry sends no null and stays owed; the first readable round that shows the entry terminal nulls it once', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        claimedNow('A')
        snapshotItemsFail = true
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'A' })
        make()

        await reconciler.reconcileContent('boot')

        expect(nullCarrying()).toEqual([])
        expect(sentToken('A')).toBeDefined()
        expect(reconciler.owed()).toBe(true)
        sent.length = 0

        snapshotItemsFail = false
        ledgerViews.set('A', runEntry('failed'))
        await reconciler.reconcileContent('intake-settled')

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(reconciler.owed()).toBe(false)
    })

    test('a refused release of a held invalid entry keeps the hold: the next round sends the null again', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        claimedNow('A')
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'A' })
        make()
        await reconciler.reconcileContent('boot')
        expect(nullCarrying()).toEqual([])
        sent.length = 0

        ledgerViews.set('A', runEntry('failed'))
        syncAnswers.push({ ok: false, code: 'other' })
        await reconciler.reconcileContent('intake-settled')
        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentToken('A')).toBeDefined()
        expect(reconciler.owed()).toBe(true)
        sent.length = 0

        await reconciler.reconcileContent('marks')
        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentToken('A')).toBeUndefined()
        expect(reconciler.owed()).toBe(false)
    })

    test('a refused revocation of an invalid entry that was not claimed is retried by the next round', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        syncAnswers.push({ ok: false, code: 'invalid-entry', entry: 'A' }, { ok: false, code: 'other' })
        make()
        await reconciler.reconcileContent('boot')
        expect(sentToken('A')).toBeDefined()
        expect(reconciler.owed()).toBe(true)
        sent.length = 0

        await reconciler.reconcileContent('marks')

        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentToken('A')).toBeUndefined()
        expect(reconciler.owed()).toBe(false)
    })

    test('N1 release path: a held id the sweep then removes is dropped from the hold, so nothing stays owed', async () => {
        await sentThenRefusedWhileClaimed()
        await reconciler.reconcileContent('marks')
        expect(sentToken('A')).toBeDefined()
        sent.length = 0
        snapshotCalls.length = 0
        expect(deleteConversation('c1')).toBe(true)

        await reconciler.reconcileContent('visible')
        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentToken('A')).toBeUndefined()
        sent.length = 0
        snapshotCalls.length = 0

        await reconciler.reconcileContent('visible')
        expect(sent).toEqual([])
        expect(itemCalls()).toEqual([])
        expect(reconciler.owed()).toBe(false)
    })
})

describe('the runner start', () => {
    test('a Gen starts the runner after the round released its serialization; an empty round does not', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()
        await reconciler.reconcileContent('boot')
        expect(startRunner).toHaveBeenCalledTimes(1)
        await reconciler.reconcileContent('visible')
        expect(startRunner).toHaveBeenCalledTimes(1)
    })
})

describe('a switch that reaches the host asks the page to read again', () => {
    let rescans: number
    let unlisten: () => void

    beforeEach(() => {
        rescans = 0
        unlisten = onRescanRequest(() => { rescans += 1 })
    })

    afterEach(() => {
        unlisten()
    })

    test('an accepted patch that carried the switch requests exactly one rescan', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make()

        await reconciler.reconcileContent('command')

        expect(sent.some((patch) => patch.switch?.on === true)).toBe(true)
        expect(rescans).toBe(1)
    })

    test('an accepted patch with entries but no switch requests none', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        recordContentSent({ switchOn: true }, new Map())
        make()

        await reconciler.reconcileContent('command')

        expect(sent.filter((patch) => entryIds(patch).length > 0)).toHaveLength(1)
        expect(sent.some((patch) => patch.switch !== undefined)).toBe(false)
        expect(rescans).toBe(0)
    })

    test('a refused switch patch requests none', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        syncAnswers.push({ ok: false, code: 'io' })
        make()

        await reconciler.reconcileContent('command')

        expect(sent.some((patch) => patch.switch?.on === true)).toBe(true)
        expect(rescans).toBe(0)
    })

    test('a gated round requests none and sends nothing', async () => {
        putFile(world, { v: 1, runs: { on: true } })
        await storeRun('A')
        make({ gate: () => false })

        await reconciler.reconcileContent('command')

        expect(sent).toEqual([])
        expect(rescans).toBe(0)
    })
})
