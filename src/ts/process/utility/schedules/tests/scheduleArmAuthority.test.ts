// @vitest-environment jsdom

/**
 * The arm authority and the flip ledger of the native claim port, through the real runner. The state file is the authority for a
 * view's `arm`: a state-file-armed id with no native entry is "entry owed" (claimed, answered `unarmed`, left due, recorded
 * `missed` only past the grace), a state-file-unarmed id is recorded `needs-confirmation` natively, and a sealed or unreadable
 * state file refuses the snapshot. The `last` of a view is the newer of the host's row and the state file's entry. REAL: the
 * runner, the native port, the bridge wrappers over a host fake that answers with the host encoder's reply shapes, the claim port
 * over the state chain, the conversation engine and writer. MOCKED: the byte store, the model request, `DBState`, the save loop,
 * the clock, zone and visibility (seams). The mutants "the host's armAt is the view's arm", "a state-file read failure is an empty
 * arm set" and "the entry comes from the host only" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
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
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { resetInFlightForTest } from '../../../inFlightWork'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createNativeClaimPort } from '../nativeClaimPort'
import { createScheduledRunner, type ScheduledRunner } from '../scheduledRun'
import { clearScheduleArmsForRestore } from '../scheduleState'
import { ITEM_ID, SLOT, SLOT_AT, flush, setup, type Harness } from './scheduledRunHarness'

const NATIVE_OWNER = { host: 'page', incarnation: 'b'.repeat(32), instance: 'page-instance' }
const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

let h: Harness
let fake: HostChannelFake
let handlers: Record<string, (args: unknown[]) => Record<string, unknown>>
let calls: Array<{ method: string, args: unknown[] }>
let runner: ScheduledRunner | null = null

const callsOf = (method: string) => calls.filter((call) => call.method === method).map((call) => call.args)

type HostView = { id: string, arm: { at: number } | null, entry: unknown }
/** The host's snapshot: the switch on and the views the test says the native due copy holds. */
const hostSnapshot = (views: HostView[]): void => {
    handlers.snapshot = () => ({ ok: true, switchOn: true, caps: CAPS, views })
}

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    calls = []
    handlers = { resolveAbandoned: () => ({ ok: true, rows: [] }) }
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
        if (sent.bridge !== 'sched') {
            return
        }
        calls.push({ method: sent.method, args: sent.args })
        if (sent.id === undefined) {
            return
        }
        const handler = handlers[sent.method]
        const reply = handler === undefined ? { ok: false, code: 'other' } : handler(sent.args)
        queueMicrotask(() => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply })))
    })
})

afterEach(() => {
    h?.runner.stop()
    runner?.stop()
    runner = null
    abortAllUtilityRuns()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

/** The runner over the harness seams with the native port; the clock stands `minutes` after the due slot. */
function nativeRunner(minutes: number): ScheduledRunner {
    h.clock.now = SLOT_AT + minutes * 60_000
    const port = createNativeClaimPort({ owner: NATIVE_OWNER })
    runner = createScheduledRunner({ ...h.seams, port })
    return runner
}

describe('A1-T15 arm authority', () => {
    test('a state-file-armed id with no native entry inside the grace: claimed, answered unarmed, nothing recorded', async () => {
        h = await setup()
        hostSnapshot([{ id: ITEM_ID, arm: null, entry: null }])
        handlers.claim = () => ({ ok: false, code: 'unarmed' })
        await nativeRunner(3).trigger()
        expect(callsOf('claim')).toHaveLength(1)
        expect(callsOf('recordOutcome')).toEqual([])
        expect(h.reports()).toEqual([])
        // The slot stays due: the next pass claims it again.
        await runner!.trigger()
        expect(callsOf('claim')).toHaveLength(2)
    })

    test('the same id past the grace is recorded missed, never needs-confirmation', async () => {
        h = await setup()
        hostSnapshot([{ id: ITEM_ID, arm: null, entry: null }])
        handlers.recordOutcome = () => ({ ok: true })
        await nativeRunner(16).trigger()
        expect(callsOf('claim')).toEqual([])
        expect(callsOf('recordOutcome')).toHaveLength(1)
        const [instance, id, slot, slotAt, state] = callsOf('recordOutcome')[0]
        expect([instance, id, slot, slotAt, state]).toEqual([NATIVE_OWNER.instance, ITEM_ID, SLOT, SLOT_AT, 'missed'])
    })

    test('a state-file-unarmed id with a stale native entry is recorded skipped needs-confirmation', async () => {
        h = await setup({ armed: false })
        hostSnapshot([{ id: ITEM_ID, arm: { at: SLOT_AT - 3_600_000 }, entry: null }])
        handlers.recordOutcome = () => ({ ok: true })
        await nativeRunner(3).trigger()
        expect(callsOf('claim')).toEqual([])
        expect(callsOf('recordOutcome').map((args) => [args[4], args[5]])).toEqual([['skipped', 'needs-confirmation']])
    })

    test('a sealed state file refuses the snapshot and nothing is recorded or claimed', async () => {
        h = await setup()
        hostSnapshot([{ id: ITEM_ID, arm: null, entry: null }])
        handlers.recordOutcome = () => ({ ok: true })
        handlers.claim = () => ({ ok: false, code: 'unarmed' })
        const clear = await clearScheduleArmsForRestore()
        const port = createNativeClaimPort({ owner: NATIVE_OWNER })
        await expect(port.snapshot([{ id: ITEM_ID, armHash: 'H' }])).resolves.toEqual({ ok: false, reason: 'sealed' })
        h.clock.now = SLOT_AT + 16 * 60_000
        runner = createScheduledRunner({ ...h.seams, port })
        await runner.trigger()
        expect(callsOf('recordOutcome')).toEqual([])
        expect(callsOf('claim')).toEqual([])
        expect(callsOf('snapshot')).toEqual([])
        if (clear.ok) {
            clear.release()
        }
    })

    test('an unreadable state file refuses the snapshot', async () => {
        h = await setup()
        h.store.files.set('consent/schedule-state.json', new TextEncoder().encode('not json'))
        const port = createNativeClaimPort({ owner: NATIVE_OWNER })
        await expect(port.snapshot([{ id: ITEM_ID, armHash: 'H' }])).resolves.toEqual({ ok: false, reason: 'unreadable' })
        expect(callsOf('snapshot')).toEqual([])
    })

    test('the view carries the state-file arm time, not the host one', async () => {
        h = await setup()
        const hash = (h.file().arms as Record<string, { hash: string, at: number }>)[ITEM_ID]
        hostSnapshot([{ id: ITEM_ID, arm: { at: 42 }, entry: null }])
        const port = createNativeClaimPort({ owner: NATIVE_OWNER })
        const read = await port.snapshot([{ id: ITEM_ID, armHash: hash.hash }])
        expect(read.ok && read.views.get(ITEM_ID)?.arm).toEqual({ at: hash.at })
    })
})

describe('A1-T16 the flip ledger', () => {
    async function ranOnStateFile(): Promise<void> {
        const arm = (h.file().arms as Record<string, { hash: string }>)[ITEM_ID]
        h.clock.now = SLOT_AT + 60_000
        const claimed = await h.port.claim({ id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, armHash: arm.hash })
        if (claimed.ok === false) {
            throw new Error(`claim refused: ${claimed.reason}`)
        }
        await h.port.settle(claimed.ticket, () => ({ state: 'done', tokens: 0 }))
    }

    test('a slot the state file ran is not due again and is never recorded missed', async () => {
        h = await setup()
        await ranOnStateFile()
        hostSnapshot([{ id: ITEM_ID, arm: null, entry: null }])
        handlers.recordOutcome = () => ({ ok: true })
        handlers.claim = () => ({ ok: false, code: 'unarmed' })
        await nativeRunner(20).trigger()
        expect(callsOf('recordOutcome')).toEqual([])
        expect(callsOf('claim')).toEqual([])
    })

    test('the newer of the two entries wins, and an opaque side makes the entry opaque', async () => {
        h = await setup()
        await ranOnStateFile()
        const arm = (h.file().arms as Record<string, { hash: string }>)[ITEM_ID]
        const port = createNativeClaimPort({ owner: NATIVE_OWNER })
        const hostRow = { slot: 'later', slotAt: SLOT_AT + 1000, state: 'done', at: SLOT_AT + 2000, owner: null }
        hostSnapshot([{ id: ITEM_ID, arm: null, entry: hostRow }])
        const newer = await port.snapshot([{ id: ITEM_ID, armHash: arm.hash }])
        expect(newer.ok && newer.views.get(ITEM_ID)?.entry).toMatchObject({ slot: 'later' })
        hostSnapshot([{ id: ITEM_ID, arm: null, entry: 'opaque' }])
        const opaque = await port.snapshot([{ id: ITEM_ID, armHash: arm.hash }])
        expect(opaque.ok && opaque.views.get(ITEM_ID)?.entry).toBe('opaque')
        await flush()
    })
})
