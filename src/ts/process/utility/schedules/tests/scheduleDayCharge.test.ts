/**
 * `chargeScheduleDay`, the day tokens of a run that goes on after an answer, over the real state chain with a memory byte store.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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

import { chargeScheduleDay } from '../scheduleClaimPort'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const TICKET = { id: 'r1', slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const LEDGER = { r1: { slot: '2026-12-19T12:00', slotAt: NOW, state: 'claimed', at: NOW } }
const DAY = { date: '2026-12-19', runs: 3, tokens: 100 }
const CAPS = { tokensPerDay: 1000 }
const MARK = { slot: TICKET.slot, slotAt: TICKET.slotAt }

let store: MemoryByteStore

const file = () => JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as Record<string, unknown>
const seed = (extra: Record<string, unknown> = {}) => {
    store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, ledger: LEDGER, caps: CAPS, day: DAY, ...extra })))
}
const charge = (tokens: number, last = false, at = NOW) => chargeScheduleDay(TICKET, tokens, last, () => at)

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    resetScheduleStateForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    resetScheduleStateForTests()
})

describe('T17a the day tokens of a run that goes on', () => {
    test('adds the tokens to the day and answers what is left; the run is not counted again', async () => {
        seed()

        expect(await charge(0)).toEqual({ ok: true, tokensLeft: 900 })
        expect(await charge(50)).toEqual({ ok: true, tokensLeft: 850 })

        expect(file().day).toEqual({ date: '2026-12-19', runs: 3, tokens: 150 })
        expect(file().ledger).toEqual(LEDGER)
    })

    test('rolls the day before it adds', async () => {
        seed()

        expect(await charge(20, false, NOW + 24 * 60 * 60 * 1000)).toEqual({ ok: true, tokensLeft: 980 })

        expect(file().day).toEqual({ date: '2026-12-20', runs: 0, tokens: 20 })
    })

    test('says cap-tokens when none are left, and keeps what it added', async () => {
        seed()

        expect(await charge(900)).toEqual({ ok: false, reason: 'cap-tokens' })
        expect((file().day as { tokens: number }).tokens).toBe(1000)
    })

    test('keeps a Stop mark on a call that is not the last, and removes only its own on the last', async () => {
        const other = { slot: 'x', slotAt: 5 }
        seed({ cancels: { r1: MARK, r2: other } })

        await charge(0)
        expect(file().cancels).toEqual({ r1: MARK, r2: other })

        await charge(1, true)
        expect(file().cancels).toEqual({ r2: other })
    })

    test('leaves a mark of another slot', async () => {
        const later = { slot: TICKET.slot, slotAt: TICKET.slotAt + 1 }
        seed({ cancels: { r1: later } })

        await charge(1, true)

        expect(file().cancels).toEqual({ r1: later })
    })

    test('an unreadable day is its own result and is kept; the last call still removes its mark', async () => {
        seed({ day: 'broken', cancels: { r1: MARK } })

        expect(await charge(5)).toEqual({ ok: false, reason: 'day-unreadable' })
        expect(file().cancels).toEqual({ r1: MARK })
        expect(store.writes).toEqual([])

        expect(await charge(5, true)).toEqual({ ok: false, reason: 'day-unreadable' })
        expect(file().day).toBe('broken')
        expect(file()).not.toHaveProperty('cancels')
    })

    test('a seal is its own result and writes nothing', async () => {
        seed()
        await clearScheduleArmsForRestore()
        const writes = store.writes.length

        expect(await charge(5)).toEqual({ ok: false, reason: 'sealed' })
        expect(await charge(5, true)).toEqual({ ok: false, reason: 'sealed' })
        expect(store.writes).toHaveLength(writes)
    })

    test('a failed write is its own result', async () => {
        seed()
        store.failWrite = () => new Error('disk full')

        expect(await charge(5)).toEqual({ ok: false, reason: 'failed' })
        expect(await charge(5, true)).toEqual({ ok: false, reason: 'failed' })
    })
})
