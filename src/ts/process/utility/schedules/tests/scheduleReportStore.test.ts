/**
 * The state-file report store and its drain: the order show then mark, the compare-and-set of the mark, the ids that bound a
 * listing, and the seal. REAL: the store over the state chain, the claim port, the claim registry and the report door. MOCKED:
 * the byte store (a memory store). Mocked storage says nothing about a native directory flush.
 *
 * The mutants this file kills: a mark that ignores `at` or the state, a mark written under a seal, a drain that marks without
 * showing or does not mark an already shown report, a listing that ignores the ids or skips `prior`, a prior displaced although
 * shown, an entry that keeps the mark across a new outcome, claim or settle.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown, kind: 'tauri' as 'tauri' | 'node' }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})

import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import { leaveInFlight, resetScheduleClaimsForTests, ticketKey } from '../scheduleClaimRegistry'
import type { ScheduleOutcomeReport, ScheduleOwner } from '../scheduleLedger'
import { createStateFileReportStore, drainStoredReports, type ScheduleReportStore } from '../scheduleReportStore'
import { resetScheduleRunEventsForTests, showReport, type ScheduleRunEvent } from '../scheduleRunEvents'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

/** A Node page whose server has no schedule state: the Node backend answers `unsupported` and a Node restore clear has nothing to clear. */
const NO_SCHEDULE_SERVER = { fetch: async () => new Response('{}', { status: 200 }), authHeader: async () => 'auth', sleep: async () => { } }

const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const SLOT = '2026-12-19T11:59'
const SLOT_AT = NOW - 60_000
const SLOT2 = '2026-12-19T11:59:30'
const SLOT2_AT = NOW - 30_000
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
const FAILED = { slot: 'old', slotAt: 1, state: 'failed', reason: 'late', at: 3 }
const FAILED_REPORT: ScheduleOutcomeReport = { id: 'r1', slot: 'old', slotAt: 1, state: 'failed', reason: 'late', at: 3 }

let store: MemoryByteStore
let clock: number
let port: ScheduleClaimPort
let reports: ScheduleReportStore
let events: ScheduleRunEvent[]
let listening: boolean

const enc = (text: string) => new TextEncoder().encode(text)
type StoredEntry = Record<string, unknown> & { prior?: Record<string, unknown> }
const file = () => JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as { ledger: Record<string, StoredEntry> } & Record<string, unknown>
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, enc(JSON.stringify(value)))
const seed = (ledger: Record<string, unknown>, extra: Record<string, unknown> = {}) => put({ v: 1, arms: { r1: ARM }, runs: { on: true }, ledger, ...extra })
const notify = (event: ScheduleRunEvent): boolean => {
    if (listening) {
        events.push(event)
    }
    return listening
}
const show = (report: ScheduleOutcomeReport) => showReport(report, notify)
const drain = (ids: string[] = ['r1']) => drainStoredReports(reports, ids, show)
const listed = async (ids: string[] = ['r1']): Promise<ScheduleOutcomeReport[]> => {
    const read = await reports.unreported(ids)
    return read.ok ? read.reports : []
}
const args = { id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H' }

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    clock = NOW
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests(NO_SCHEDULE_SERVER)
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    port = createStateFileClaimPort({ now: () => clock, owner: ME })
    reports = createStateFileReportStore()
    events = []
    listening = true
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('unreported', () => {
    test('T10: it lists only the requested ids; a reminder entry, an orphan run entry and a claim are never listed', async () => {
        seed({
            r1: FAILED,
            gone: { ...FAILED, slot: 'g' },
            rem: { slot: 'x', slotAt: 1, state: 'missed', at: 1, rev: 'r' },
            note: { slot: 'y', slotAt: 1, state: 'notified', at: 1, rev: 'r' },
            live: { slot: 'z', slotAt: 1, state: 'claimed', at: 1, owner: ME, attempts: 1 },
        })
        expect(await listed(['r1'])).toEqual([FAILED_REPORT])
        expect(await listed(['r1', 'live'])).toEqual([FAILED_REPORT])
        expect(await listed([])).toEqual([])
        await drain(['r1'])
        expect(events).toHaveLength(1)
        expect(file().ledger.gone.reported).toBeUndefined()
    })

    test('it lists the unshown prior before the entry, skips a shown prior and a done entry, and reads nothing it cannot read', async () => {
        const older = { slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 }
        seed({ r1: { ...FAILED, prior: older } })
        expect((await listed()).map((report) => report.slot)).toEqual(['older', 'old'])
        seed({ r1: { ...FAILED, prior: { ...older, reported: true } } })
        expect((await listed()).map((report) => report.slot)).toEqual(['old'])
        seed({ r1: { ...FAILED, state: 'done', prior: older } })
        expect((await listed()).map((report) => report.slot)).toEqual(['older'])
        seed({ r1: 'x' })
        expect(await listed()).toEqual([])
        put({ v: 1, ledger: 'x' })
        expect(await reports.unreported(['r1'])).toEqual({ ok: true, reports: [] })
    })

    test('it writes nothing and answers a refusal for the Node store and an unreadable file', async () => {
        seed({ r1: FAILED })
        rig.kind = 'node'
        expect(await reports.unreported(['r1'])).toEqual({ ok: false, reason: 'unsupported' })
        rig.kind = 'tauri'
        store.files.set(SCHEDULE_STATE_KEY, enc('{broken'))
        expect(await reports.unreported(['r1'])).toEqual({ ok: false, reason: 'unreadable' })
        expect(store.writes).toEqual([])
    })
})

describe('ackReport', () => {
    test('it marks the entry with a copy and keeps every other member', async () => {
        seed({ r1: { ...FAILED, mystery: 1 } })
        expect(await reports.ackReport(FAILED_REPORT)).toEqual({ acked: true })
        expect(file().ledger.r1).toEqual({ ...FAILED, mystery: 1, reported: true })
    })

    test('T11: a stale time, state, slot or instant answers acked:false and writes nothing', async () => {
        seed({ r1: FAILED })
        const writes = store.writes.length
        for (const stale of [{ at: 4 }, { state: 'missed' as const }, { slot: 'other' }, { slotAt: 2 }, { id: 'nobody' }]) {
            expect(await reports.ackReport({ ...FAILED_REPORT, ...stale })).toEqual({ acked: false })
        }
        expect(store.writes).toHaveLength(writes)
        expect(file().ledger.r1.reported).toBeUndefined()
    })

    test('T11: the mark goes to the entry or to the prior, whichever the report equals', async () => {
        const older = { slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 }
        seed({ r1: { ...FAILED, prior: older } })
        expect(await reports.ackReport({ id: 'r1', slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 })).toEqual({ acked: true })
        expect(file().ledger.r1.prior).toEqual({ ...older, reported: true })
        expect(file().ledger.r1.reported).toBeUndefined()
        expect(await reports.ackReport(FAILED_REPORT)).toEqual({ acked: true })
        expect(file().ledger.r1.reported).toBe(true)
    })

    test('T11: a report that is no longer reportable, an unreadable ledger and the Node store are acked:false', async () => {
        seed({ r1: { ...FAILED, state: 'done' } })
        expect(await reports.ackReport({ ...FAILED_REPORT, state: 'done' })).toEqual({ acked: false })
        put({ v: 1, ledger: 'x' })
        expect(await reports.ackReport(FAILED_REPORT)).toEqual({ acked: false })
        seed({ r1: FAILED })
        rig.kind = 'node'
        expect(await reports.ackReport(FAILED_REPORT)).toEqual({ acked: false })
    })

    test('T11: under a seal it writes nothing, before and after the read', async () => {
        seed({ r1: FAILED })
        const cleared = await clearScheduleArmsForRestore()
        const writes = store.writes.length
        expect(await reports.ackReport(FAILED_REPORT)).toEqual({ acked: false })
        expect(store.writes).toHaveLength(writes)
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('T11: a seal that lands during the read writes nothing', async () => {
        seed({ r1: FAILED })
        const baseRead = store.read.bind(store)
        let clearing: ReturnType<typeof clearScheduleArmsForRestore> | null = null
        store.read = async (key) => {
            const answer = await baseRead(key)
            // The seal is set synchronously; the clear itself queues behind this step.
            clearing = clearScheduleArmsForRestore()
            return answer
        }
        const writes = store.writes.length
        expect(await reports.ackReport(FAILED_REPORT)).toEqual({ acked: false })
        expect(store.writes).toHaveLength(writes)
        const cleared = await clearing!
        expect(file().ledger.r1.reported).toBeUndefined()
        if (cleared.ok) {
            cleared.release()
        }
    })
})

describe('drainStoredReports', () => {
    test('T4: a stored outcome is shown once and marked; the next page life shows nothing', async () => {
        seed({ r1: FAILED })
        await drain()
        expect(events).toEqual([{ kind: 'outcome', report: FAILED_REPORT }])
        expect(file().ledger.r1.reported).toBe(true)
        resetScheduleRunEventsForTests()
        events = []
        await drain()
        expect(events).toEqual([])
    })

    test('T2: with no listener the report stays unmarked, and a listener that attaches later gets it once', async () => {
        seed({ r1: FAILED })
        listening = false
        await drain()
        expect(events).toEqual([])
        expect(file().ledger.r1.reported).toBeUndefined()
        listening = true
        await drain()
        await drain()
        expect(events).toEqual([{ kind: 'outcome', report: FAILED_REPORT }])
        expect(file().ledger.r1.reported).toBe(true)
    })

    test('T5: a sealed listing offers nothing, and a refused mark (write failure) leaves the entry unmarked: no repeat in this page life, one on the next', async () => {
        seed({ r1: FAILED })
        const cleared = await clearScheduleArmsForRestore()
        const before = store.writes.length
        await drain()
        expect(events).toEqual([])
        expect(store.writes).toHaveLength(before)
        if (cleared.ok) {
            cleared.release()
        }
        // The seal made the listing itself refuse; the report was never offered. Offer it, then refuse only the mark.
        const baseWrite = store.write.bind(store)
        store.write = async () => { throw new Error('disk') }
        await drain()
        expect(events).toHaveLength(1)
        expect(file().ledger.r1.reported).toBeUndefined()
        await drain()
        expect(events).toHaveLength(1)
        store.write = baseWrite
        resetScheduleRunEventsForTests()
        await drain()
        expect(events).toHaveLength(2)
        expect(file().ledger.r1.reported).toBe(true)
    })

    test('a drain that is refused or whose show throws never rejects', async () => {
        seed({ r1: FAILED })
        rig.kind = 'node'
        await expect(drain()).resolves.toBeUndefined()
        rig.kind = 'tauri'
        await expect(drainStoredReports(reports, ['r1'], () => { throw new Error('boom') })).resolves.toBeUndefined()
        expect(file().ledger.r1.reported).toBeUndefined()
    })

    test('a not-reportable answer marks nothing', async () => {
        seed({ r1: FAILED })
        await drainStoredReports(reports, ['r1'], () => 'not-reportable')
        expect(file().ledger.r1.reported).toBeUndefined()
    })
})

describe('the mark never hides the next outcome', () => {
    test('T24: an outcome written over a marked entry is listed and carries no mark', async () => {
        seed({ r1: FAILED })
        await reports.ackReport(FAILED_REPORT)
        expect(await port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'missed', reason: 'late' })).toEqual({ ok: true, reports: [] })
        expect(file().ledger.r1.reported).toBeUndefined()
        expect(await listed()).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'missed', reason: 'late', at: NOW }])
    })

    test('T8: a claim over a marked entry, then a failed settle, is listed', async () => {
        seed({ r1: FAILED })
        await reports.ackReport(FAILED_REPORT)
        const claim = await port.claim(args)
        if (!claim.ok) {
            throw new Error('claim refused')
        }
        expect(await listed()).toEqual([])
        await port.settle(claim.ticket, () => ({ state: 'failed', reason: 'provider', tokens: 0 }))
        expect(await listed()).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'provider', at: NOW }])
    })

    test('T7: a shown prior is not displaced by a third outcome', async () => {
        const older = { slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 }
        seed({ r1: { ...FAILED, prior: older } })
        await reports.ackReport({ id: 'r1', slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 })
        expect(await port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'skipped', reason: 'paused' })).toEqual({ ok: true, reports: [] })
        expect((await listed()).map((report) => report.slot)).toEqual(['old', SLOT])
    })

    test('T25: a stranded conversion shown from the claim reports is marked by the drain without a second event', async () => {
        seed({ r1: { slot: SLOT, slotAt: SLOT_AT, state: 'claimed', at: 1, attempts: 1, owner: { ...ME, incarnation: 'earlier' } } })
        const claim = await port.claim({ ...args, slot: SLOT2, slotAt: SLOT2_AT })
        if (!claim.ok) {
            throw new Error('claim refused')
        }
        expect(claim.reports).toHaveLength(1)
        for (const report of claim.reports) {
            show(report)
        }
        await drain()
        expect(events).toHaveLength(1)
        expect(file().ledger.r1.prior).toMatchObject({ slot: SLOT, state: 'failed', reason: 'interrupted', reported: true })
        await drain()
        expect(events).toHaveLength(1)
        leaveInFlight(ticketKey(claim.ticket))
    })
})