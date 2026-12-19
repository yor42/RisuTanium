/**
 * T7: the restore step with the claim registry: the abort right after the seal, the seal-first `release()` and the conversion of
 * claims whose run could not finish, over the real `disarmSchedulesForRestore`, the real state chain and a memory store. Mocked
 * storage says nothing about a native directory flush. The mutants "release writes or reads with no grant", "the conversion
 * skips the seal re-check", "the seal is lifted inside the conversion step", "no abort, or the abort before the seal", "a failed
 * clear does not queue the conversion" and "the conversion converts an in-flight claim" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { isInFlight, resetScheduleClaimsForTests, setStrandedClaimListener, ticketKey, type ScheduleClaimTicket } from '../scheduleClaimRegistry'
import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import type { ScheduleAbortCause, ScheduleOutcomeReport, ScheduleOwner } from '../scheduleLedger'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const SLOT = '2026-12-19T11:59'
const SLOT_AT = NOW - 60_000
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }

let store: MemoryByteStore
let port: ScheduleClaimPort
const ticketHolder: { ticket: ScheduleClaimTicket | null } = { ticket: null }
const reported: ScheduleOutcomeReport[][] = []

type StoredState = { ledger?: Record<string, Record<string, unknown>> } & Record<string, unknown>
const file = () => JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as StoredState
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify(value)))
const seed = () => put({ v: 1, arms: { r1: ARM, r2: ARM }, runs: { on: true } })
const settleAll = async () => { for (let i = 0; i < 30; i++) { await Promise.resolve() } }

async function live(abort?: (cause: ScheduleAbortCause) => void): Promise<ScheduleClaimTicket> {
    const result = await port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H', abort })
    if (result.ok === false) {
        throw new Error(`claim refused: ${result.reason}`)
    }
    return result.ticket
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    reported.length = 0
    setStrandedClaimListener((reports) => reported.push(reports))
    port = createStateFileClaimPort({ now: () => NOW, owner: ME })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

describe('the abort', () => {
    test('a run in flight is aborted synchronously, after the seal, with the cause restore', async () => {
        seed()
        const seen: Array<{ cause: ScheduleAbortCause, sealed: boolean }> = []
        await live((cause) => seen.push({ cause, sealed: scheduleStateSealed() }))
        const pending = disarmSchedulesForRestore()
        expect(seen).toEqual([{ cause: 'restore', sealed: true }])
        const cleared = await pending
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a throwing abort callback is logged and the others still run', async () => {
        seed()
        const second = vi.fn()
        await live(() => { throw new Error('boom') })
        expect((await port.claim({ id: 'r2', slot: SLOT, slotAt: SLOT_AT, armHash: 'H', abort: second })).ok).toBe(true)
        const cleared = await disarmSchedulesForRestore()
        expect(cleared.ok).toBe(true)
        expect(second).toHaveBeenCalledWith('restore')
        expect(console.error).toHaveBeenCalled()
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a settle an abort callback starts meets the seal and writes nothing', async () => {
        seed()
        let settled: Promise<unknown> | null = null
        const ticket = await live(() => { settled = port.settle(ticketHolder.ticket!, () => ({ state: 'failed', reason: 'aborted', tokens: 0 })) })
        ticketHolder.ticket = ticket
        const before = file()
        const cleared = await disarmSchedulesForRestore()
        expect(await settled).toEqual({ ok: false, reason: 'sealed' })
        expect(file().ledger).toEqual(before.ledger)
        expect(cleared.ok).toBe(true)
        expect(file().ledger.r1.state).toBe('claimed')
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
        expect(reported[0]).toHaveLength(1)
    })
})

describe('release', () => {
    test('it lifts the seal synchronously, before the conversion step runs', async () => {
        seed()
        const ticket = await live()
        const cleared = await disarmSchedulesForRestore()
        if (!cleared.ok) {
            throw new Error('clear failed')
        }
        expect(scheduleStateSealed()).toBe(true)
        cleared.release()
        expect(scheduleStateSealed()).toBe(false)
        void ticket
        await settleAll()
        await port.caps()
    })

    test('a declined restore leaves a live run in place and its settle writes once', async () => {
        seed()
        const abort = vi.fn()
        const ticket = await live(abort)
        const cleared = await disarmSchedulesForRestore()
        expect(abort).toHaveBeenCalledWith('restore')
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(isInFlight(ticketKey(ticket))).toBe(true)
        expect(file().ledger.r1.state).toBe('claimed')
        expect(await port.settle(ticket, () => ({ state: 'done', tokens: 3 }))).toEqual({ ok: true })
        expect(file().ledger.r1.state).toBe('done')
        expect(reported).toEqual([])
    })

    test('a settle that met the seal leaves its claim to the next release, which records failed: interrupted once', async () => {
        seed()
        const ticket = await live()
        const first = await disarmSchedulesForRestore()
        expect(await port.settle(ticket, () => ({ state: 'done', tokens: 0 }))).toEqual({ ok: false, reason: 'sealed' })
        if (first.ok) {
            first.release()
        }
        await settleAll()
        await port.caps()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
        const writes = store.writes.length
        const second = await disarmSchedulesForRestore()
        if (second.ok) {
            second.release()
        }
        await settleAll()
        await port.caps()
        expect(reported).toHaveLength(1)
        expect(file().ledger.r1.state).toBe('failed')
        expect(store.writes.length).toBe(writes + 1)
    })

    test('a page that never claimed reads and writes nothing more than the clear itself', async () => {
        seed()
        const cleared = await disarmSchedulesForRestore()
        const reads = store.reads.length
        const writes = store.writes.length
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(store.reads.length).toBe(reads + 1)
        expect(store.writes).toHaveLength(writes)
    })

    test('a newer clear before the conversion step makes it write nothing, and the next lift converts', async () => {
        seed()
        await live()
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey({ id: 'r1', slot: SLOT, slotAt: SLOT_AT }))
        const first = await disarmSchedulesForRestore()
        if (!first.ok) {
            throw new Error('clear failed')
        }
        const claimedBytes = JSON.stringify(file().ledger)
        first.release()
        const secondPending = disarmSchedulesForRestore()
        expect(scheduleStateSealed()).toBe(true)
        const second = await secondPending
        expect(JSON.stringify(file().ledger)).toBe(claimedBytes)
        expect(reported).toEqual([])
        if (second.ok) {
            second.release()
        }
        await settleAll()
        await port.caps()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
    })

    test('a seal that arrives while the conversion reads keeps the claim and reports nothing until the next lift', async () => {
        seed()
        const ticket = await live()
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        const first = await disarmSchedulesForRestore()
        if (!first.ok) {
            throw new Error('clear failed')
        }
        let open!: () => void
        let reached!: () => void
        const held = new Promise<void>((resolve) => { open = resolve })
        const hit = new Promise<void>((resolve) => { reached = resolve })
        const baseRead = store.read
        store.read = async (key) => {
            reached()
            await held
            return await baseRead(key)
        }
        first.release()
        await hit
        store.read = baseRead
        const second = disarmSchedulesForRestore()
        open()
        const cleared = await second
        expect(reported).toEqual([])
        expect(file().ledger.r1.state).toBe('claimed')
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
    })

    test('a clear that fails releases itself and still queues the conversion', async () => {
        seed()
        const ticket = await live()
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        store.failRead = () => {
            store.failRead = null
            return new Error('disk')
        }
        const result = await disarmSchedulesForRestore()
        expect(result.ok).toBe(false)
        expect(scheduleStateSealed()).toBe(false)
        await settleAll()
        await port.caps()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
    })

    test('an in-flight claim is never converted', async () => {
        seed()
        const ticket = await live()
        const cleared = await disarmSchedulesForRestore()
        const reads = store.reads.length
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(isInFlight(ticketKey(ticket))).toBe(true)
        expect(file().ledger.r1.state).toBe('claimed')
        expect(store.reads.length).toBe(reads + 1)
    })

    test('a restore replacing the file leaves nothing to convert: the ticket is forgotten, no entry is invented', async () => {
        seed()
        const ticket = await live()
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        const cleared = await disarmSchedulesForRestore()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: {} })))
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(file()).toEqual({ v: 1, arms: {} })
        expect(reported).toEqual([])
    })
})
