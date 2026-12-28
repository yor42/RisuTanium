// @vitest-environment jsdom

/**
 * A claimed run is not revoked by the content reconcile (#2424), end to end on the page side. REAL: the reconcile, the revocation
 * channel and its writer chain, the native claim port, the host bridge, the claim registry and poll, the commands, the list and
 * the state file over a memory byte store. FAKED: the host behind the bridge (its replies have the encoder's shapes: a row per
 * claim, a delete mark on a claimed row when a sync nulls its id, `claimState` answering the mark), the probe state, the
 * preparer (scripted to the refusal the real preparer gives a Once whose slot is claimed; schedulePrepareRefusals.test.ts pins
 * that input), the timers of the reconcile. A passing test says nothing about the native host. The mutants "the reconcile nulls a
 * claimed id", "the hold moves into the revocation channel (every cause)" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
import type { JsonObject } from 'src/ts/storage/blockFrame'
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
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => 'open',
    nativeSyncState: async () => 'open',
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
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { createNativeClaimPort, type NativeClaimPort } from '../nativeClaimPort'
import { deleteRun, setRunPaused, stopRun } from '../runCommands'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import type { ScheduleAbortCause, ScheduleOwner } from '../scheduleLedger'
import { createReconciler, type Reconciler } from '../scheduleReconcile'
import { registerReconcile, resetScheduleRevokeForTests, sentToken } from '../scheduleRevoke'
import { resetScheduleRunEventsForTests } from '../scheduleRunEvents'
import { scheduleRunModel } from '../scheduleRunTarget'
import { resetScheduleStateForTests, writeScheduleArm } from '../scheduleState'
import { createSchedule } from '../scheduleStore'
import type { PrepareDueEntry, PrepareResult } from '../scheduledRequestRest'
import { NOW, buildWorld, presetOf, putFile, runRaw, viewOf, type World } from './runCommandsFixture'

const OWNER: ScheduleOwner = { host: 'page', incarnation: 'a'.repeat(32), instance: 'page-instance' }
const SLOT = '2026-12-19T11:55'
const SLOT_AT = NOW - 5 * 60_000
const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

type HostRow = { key: string, id: string, slot: string, slotAt: number, state: string, cancel: string | null }
type SyncBody = { entries?: Record<string, unknown>, cancel?: string[] }

let world: World
let fake: HostChannelFake
let rows: HostRow[]
let syncs: SyncBody[]
let nativePort: NativeClaimPort
let reconciler: Reconciler
let answers: Map<string, PrepareResult>
let timers: Array<{ ms: number, fn: () => void, live: boolean }>

/** The null-carrying syncs the host received. */
const nulls = (): SyncBody[] => syncs.filter((body) => Object.values(body.entries ?? {}).some((value) => value === null))
const realWait = (ms = 60): Promise<void> => new Promise<void>((resolve) => { setTimeout(resolve, ms) })

function hostReply(method: string, args: unknown[]): Record<string, unknown> {
    switch (method) {
        case 'sync': {
            const body = JSON.parse(args[0] as string) as SyncBody
            syncs.push(body)
            for (const [id, value] of Object.entries(body.entries ?? {})) {
                if (value === null) {
                    rows.filter((row) => row.id === id && row.state === 'claimed').forEach((row) => { row.cancel = 'delete' })
                }
            }
            for (const id of body.cancel ?? []) {
                rows.filter((row) => row.id === id && row.state === 'claimed').forEach((row) => { row.cancel = 'user' })
            }
            return { ok: true, gen: syncs.length }
        }
        case 'snapshot': {
            const items = JSON.parse(args[0] as string) as { id: string }[]
            const views = items.map(({ id }) => {
                const own = rows.filter((row) => row.id === id).sort((a, b) => b.slotAt - a.slotAt)[0]
                return { id, arm: null, entry: own === undefined ? null : { slot: own.slot, slotAt: own.slotAt, state: own.state, at: own.slotAt + 1000 } }
            })
            return { ok: true, switchOn: true, caps: CAPS, views }
        }
        case 'claim': {
            const [, id, slot, slotAt] = args as [string, string, string, number]
            const row: HostRow = { key: `${id}|${slot}|${slotAt}`, id, slot, slotAt, state: 'claimed', cancel: null }
            rows.push(row)
            return { ok: true, claimKey: row.key, recordKey: 'rec' }
        }
        case 'claimState': {
            const row = rows.find((candidate) => candidate.key === args[0])
            return row === undefined ? { ok: false, code: 'not-owned' } : { ok: true, owned: true, state: row.state, cancel: row.cancel }
        }
        case 'settle': {
            const row = rows.find((candidate) => candidate.key === args[0])
            if (row === undefined) {
                return { ok: false, code: 'not-owned' }
            }
            row.state = args[2] as string
            return { ok: true }
        }
        default:
            return { ok: false, code: 'other' }
    }
}

async function storeRun(id: string): Promise<void> {
    expect(createSchedule(runRaw(id, 'c1')).ok).toBe(true)
    const raw = viewOf(id).raw as JsonObject
    const hash = await scheduleArmHash(raw, scheduleRunModel(DBState.db, presetOf('p1')))
    expect(hash).not.toBeNull()
    expect((await writeScheduleArm(id, makeArm(hash as string, NOW - 1000))).ok).toBe(true)
}

const prepare: PrepareDueEntry = async (item) =>
    answers.get(item.id) ?? { ok: true, entry: { v: 1, kind: 'run', id: item.id, rev: `tok-${item.id}` }, token: `tok-${item.id}` }

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    world = buildWorld()
    setPageStorageMode({ kind: 'store2' })
    resetScheduleRevokeForTests()
    resetScheduleRunEventsForTests()
    resetScheduleClaimsForTests()
    rows = []
    syncs = []
    answers = new Map()
    timers = []
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
        if (sent.bridge !== 'sched' || sent.id === undefined) {
            return
        }
        const reply = hostReply(sent.method, sent.args)
        queueMicrotask(() => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply })))
    })
    nativePort = createNativeClaimPort({ owner: OWNER })
    reconciler = createReconciler({
        prepare, marks: () => 0, startRunner: async () => true, now: () => NOW, zone: () => 'UTC', port: () => nativePort, gate: () => true,
        timers: {
            set: (fn, ms) => {
                const timer = { ms, fn, live: true }
                timers.push(timer)
                return timer as unknown as ReturnType<typeof setTimeout>
            },
            clear: (handle) => {
                ;(handle as unknown as { live: boolean }).live = false
            },
        },
    })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    reconciler.dispose()
    registerReconcile(null)
    resetScheduleStateForTests()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

/** A is armed, sent by a boot round, and claimed by the page on the host; the preparer then refuses it for good. */
async function claimedOnce(): Promise<{ abort: ReturnType<typeof vi.fn>, settle: () => Promise<unknown> }> {
    putFile(world, { v: 1, runs: { on: true } })
    await storeRun('A')
    await reconciler.reconcileContent('boot')
    expect(sentToken('A')).toBe('tok-A')
    const abort = vi.fn<(cause: ScheduleAbortCause) => void>()
    const granted = await nativePort.claim({ id: 'A', slot: SLOT, slotAt: SLOT_AT, armHash: 'H', abort })
    if (granted.ok === false) {
        throw new Error(`claim refused: ${granted.reason}`)
    }
    syncs.length = 0
    return { abort, settle: () => nativePort.settle(granted.ticket, () => ({ state: 'failed', reason: 'x', tokens: 0 })) }
}

describe('I1 a claimed run survives the content reconcile', () => {
    test('a final refusal while the run is claimed sends no null, so the poll never aborts it; the null follows the settle once', async () => {
        const { abort, settle } = await claimedOnce()
        answers.set('A', { ok: false, reason: 'no-slots' })

        await reconciler.reconcileContent('marks')
        await vi.advanceTimersByTimeAsync(2000)
        await realWait()

        expect(abort).not.toHaveBeenCalled()
        expect(rows.map((row) => row.cancel)).toEqual([null])
        expect(nulls()).toEqual([])
        expect(reconciler.owed()).toBe(true)

        await settle()
        await reconciler.reconcileContent('intake-settled')

        expect(nulls()).toEqual([{ entries: { A: null } }])
        expect(reconciler.owed()).toBe(false)
        expect(sentToken('A')).toBeUndefined()
    })
})

describe('G1 a person stops, deletes or pauses a running item: the host mark still aborts it', () => {
    const commands: [string, () => Promise<unknown>][] = [
        ['stop', () => stopRun('A')],
        ['delete', () => deleteRun(viewOf('A'))],
        ['pause', () => setRunPaused(viewOf('A'), true)],
    ]

    test.each(commands)('guard: %s of a claimed item ends the run with cancelled', async (_name, command) => {
        const { abort } = await claimedOnce()

        await command()
        await vi.advanceTimersByTimeAsync(2000)
        await realWait()

        expect(abort).toHaveBeenCalledWith('cancelled')
    })
})
