/**
 * T2 to T10: the state-file side of "Done (by you)", `resolveByYouInStateFile` and the port's `resolveByYou`, over the real state
 * chain, `decode` and write with the page's byte store module replaced by a memory store (the `scheduleClaimPort.test.ts` pattern).
 * The ledger is written by the real `recordOutcome` and `claim`; the shown mark is planted by hand, and the real report store
 * supplies only the unreported reading. These are new tests: they
 * fail before the change only because the API is absent, and the mutants decide their worth. Mocked storage says nothing about a
 * native directory flush.
 *
 * The mutants this file kills: no CAS on state and reason (M1), no `slotAt >` comparison (M2), a deleted `prior` (M3a), a
 * `newEntry` write that moves the entry to `prior` (M3b), no seal check at the start or after the read (M4), no busy refusal (M5),
 * no `already` answer (M6), no allowlist check or `conversation` offered (M7), a switch check or a `day` write (M8).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    kind: 'tauri' as 'tauri' | 'node',
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})

import { createStateFileClaimPort, resolveByYouInStateFile, type ScheduleClaimPort } from '../scheduleClaimPort'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { BY_YOU_REASON, readRunEntry, type ScheduleOwner } from '../scheduleLedger'
import { createStateFileReportStore } from '../scheduleReportStore'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

/** A Node page whose server has no schedule state: the Node backend answers `unsupported` and a Node restore clear has nothing to clear. */
const NO_SCHEDULE_SERVER = { fetch: async () => new Response('{}', { status: 200 }), authHeader: async () => 'auth', sleep: async () => { } }

const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const S0 = { slot: '2026-12-19T11:58', slotAt: NOW - 120_000 }
const S1 = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const S2 = { slot: '2026-12-19T11:59:30', slotAt: NOW - 30_000 }
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
const DAY = { date: '2026-12-19', runs: 3, tokens: 77 }

let store: MemoryByteStore
let port: ScheduleClaimPort
const gates = { read: null as null | Promise<void>, reads: 0 }

const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
type StoredEntry = Record<string, unknown> & { prior?: Record<string, unknown> }
type StoredState = { ledger?: Record<string, StoredEntry>, day?: Record<string, unknown>, runs?: Record<string, unknown> } & Record<string, unknown>
const file = () => JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? 'null') as StoredState
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, enc(typeof value === 'string' ? value : JSON.stringify(value)))
const writes = () => store.writes.filter((key) => key === SCHEDULE_STATE_KEY).length
const rawText = () => dec(store.files.get(SCHEDULE_STATE_KEY))

function gate(): { promise: Promise<void>, open: () => void } {
    let open!: () => void
    const promise = new Promise<void>((resolve) => { open = resolve })
    return { promise, open }
}
const settleAll = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve() } }

const resolveArgs = (slotRef: { slot: string, slotAt: number }, extra: Record<string, unknown> = {}) =>
    ({ id: 'r1', ...slotRef, state: 'missed' as 'missed' | 'skipped', reason: 'late' as string | null, ...extra })

function seed(extra: Record<string, unknown> = {}): void {
    put({ v: 1, arms: { r1: ARM }, runs: { on: true }, day: DAY, ...extra })
}

async function recorded(slotRef: { slot: string, slotAt: number }, state: 'missed' | 'skipped' = 'missed', reason = 'late'): Promise<void> {
    const result = await port.recordOutcome({ id: 'r1', ...slotRef, state, reason })
    if (result.ok === false) {
        throw new Error(`recordOutcome refused: ${result.reason}`)
    }
}

afterEach(() => {
    resetNodeScheduleForTests()
})

beforeEach(() => {
    store = createMemoryByteStore()
    const baseRead = store.read.bind(store)
    store.read = async (key) => {
        gates.reads += 1
        if (gates.read !== null) {
            await gates.read
        }
        return await baseRead(key)
    }
    gates.read = null
    gates.reads = 0
    rig.store = store
    rig.kind = 'tauri'
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests(NO_SCHEDULE_SERVER)
    resetScheduleClaimsForTests()
    port = createStateFileClaimPort({ now: () => NOW, owner: ME })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

describe('the transition: missed or skipped becomes done by-you in one write', () => {
    test('T2 the newest entry becomes done by-you; prior, day, arms and the other members stay, with the switch off', async () => {
        seed()
        await recorded(S0)
        await recorded(S1)
        const before = file()
        before.runs = { on: false, future: 'kept' }
        put(before)
        const priorBefore = JSON.stringify(file().ledger!.r1.prior)
        const dayBefore = JSON.stringify(file().day)
        const armsBefore = JSON.stringify(file().arms)
        const writesBefore = writes()

        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: true, already: false })

        const after = file()
        expect(writes()).toBe(writesBefore + 1)
        expect(after.ledger!.r1).toMatchObject({ slot: S1.slot, slotAt: S1.slotAt, state: 'done', reason: BY_YOU_REASON, at: NOW })
        expect(JSON.stringify(after.ledger!.r1.prior)).toBe(priorBefore)
        expect(JSON.stringify(after.day)).toBe(dayBefore)
        expect(JSON.stringify(after.arms)).toBe(armsBefore)
        expect(after.runs).toEqual({ on: false, future: 'kept' })
    })

    test('T2 a skipped entry with an allowlisted reason resolves too, and a missing day member stays missing', async () => {
        put({ v: 1, arms: { r1: ARM }, runs: { on: true } })
        await recorded(S1, 'skipped', 'paused')
        await expect(port.resolveByYou(resolveArgs(S1, { state: 'skipped', reason: 'paused' }))).resolves.toEqual({ ok: true, already: false })
        expect(file().ledger!.r1).toMatchObject({ state: 'done', reason: BY_YOU_REASON })
        expect(file()).not.toHaveProperty('day')
    })

    test('T2 the shown mark of the replaced outcome is dropped and every other stored member is kept', async () => {
        seed()
        await recorded(S1)
        const state = file()
        state.ledger!.r1 = { ...state.ledger!.r1, reported: true, note: 'unknown member' }
        put(state)
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: true, already: false })
        const entry = file().ledger!.r1
        expect(entry).not.toHaveProperty('reported')
        expect(entry.note).toBe('unknown member')
    })

    test('T3 an unshown earlier outcome is still reported after the newest slot is resolved, and the resolved slot is not', async () => {
        seed()
        await recorded(S1)
        await recorded(S2)
        await expect(port.resolveByYou(resolveArgs(S2))).resolves.toEqual({ ok: true, already: false })
        const reports = await createStateFileReportStore().unreported(['r1'])
        expect(reports).toEqual({ ok: true, reports: [expect.objectContaining({ id: 'r1', slot: S1.slot, slotAt: S1.slotAt, state: 'missed' })] })
        expect((file().ledger!.r1.prior as Record<string, unknown>).slot).toBe(S1.slot)
    })

    test('T3 the entry stays at its place: a write never moves it to prior', async () => {
        seed()
        await recorded(S1)
        await port.resolveByYou(resolveArgs(S1))
        expect(file().ledger!.r1).not.toHaveProperty('prior')
    })

    test('T10 guard (passes before and after): the written entry reads as a run, is done, and the file is still v1', async () => {
        seed()
        await recorded(S1)
        await port.resolveByYou(resolveArgs(S1))
        const state = file()
        expect(state.v).toBe(1)
        const read = readRunEntry(state.ledger!.r1)
        expect(read.kind).toBe('run')
        expect(read.kind === 'run' && read.entry.state).toBe('done')
        const snapshot = await port.snapshot([{ id: 'r1', armHash: 'H' }])
        expect(snapshot.ok && snapshot.views.get('r1')?.entry).toMatchObject({ state: 'done', reason: BY_YOU_REASON })
    })

    test('the exported step is the one the port runs', async () => {
        seed()
        await recorded(S1)
        await expect(resolveByYouInStateFile(resolveArgs(S1), () => NOW)).resolves.toEqual({ ok: true, already: false })
        expect(file().ledger!.r1).toMatchObject({ state: 'done', reason: BY_YOU_REASON, at: NOW })
    })
})

describe('what the step refuses and writes nothing for', () => {
    test('T4 a newer slot is on the entry: resolved, no write', async () => {
        seed()
        await recorded(S1)
        await recorded(S2)
        const writesBefore = writes()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'resolved' })
        expect(writes()).toBe(writesBefore)
        expect(file().ledger!.r1).toMatchObject({ slot: S2.slot, state: 'missed' })
    })

    test('an older slot or another slot at the same instant is absent', async () => {
        seed()
        await recorded(S1)
        const writesBefore = writes()
        await expect(port.resolveByYou(resolveArgs(S2))).resolves.toEqual({ ok: false, reason: 'absent' })
        await expect(port.resolveByYou(resolveArgs({ slot: 'other', slotAt: S1.slotAt }))).resolves.toEqual({ ok: false, reason: 'absent' })
        expect(writes()).toBe(writesBefore)
    })

    test('no ledger, no entry of the id: absent, nothing written', async () => {
        seed()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'absent' })
        seed({ ledger: { other: { slot: 's', slotAt: 1, state: 'missed', at: 1 } } })
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'absent' })
        expect(writes()).toBe(0)
    })

    test('a ledger that is not an object and an entry that is not a run entry are unreadable and kept', async () => {
        put({ v: 1, ledger: 5 })
        const first = rawText()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'unreadable' })
        expect(rawText()).toBe(first)
        put({ v: 1, ledger: { r1: { slot: S1.slot, state: 'missed' } } })
        const second = rawText()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'unreadable' })
        expect(rawText()).toBe(second)
    })

    test('T5 a repeat answers already and writes nothing', async () => {
        seed()
        await recorded(S1)
        await port.resolveByYou(resolveArgs(S1))
        const writesBefore = writes()
        const bytes = rawText()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: true, already: true })
        expect(writes()).toBe(writesBefore)
        expect(rawText()).toBe(bytes)
    })

    test('T6 a claimed entry is busy and stays claimed', async () => {
        seed()
        const claim = await port.claim({ id: 'r1', slot: S1.slot, slotAt: S1.slotAt, armHash: 'H' })
        expect(claim.ok).toBe(true)
        const writesBefore = writes()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'busy' })
        expect(writes()).toBe(writesBefore)
        expect(file().ledger!.r1).toMatchObject({ state: 'claimed' })
    })

    test('T7 an entry that differs in state or in reason is changed, nothing written', async () => {
        seed()
        await recorded(S1, 'missed', 'late')
        const writesBefore = writes()
        await expect(port.resolveByYou(resolveArgs(S1, { state: 'skipped', reason: 'paused' }))).resolves.toEqual({ ok: false, reason: 'changed' })
        await expect(port.resolveByYou(resolveArgs(S1, { reason: 'busy' }))).resolves.toEqual({ ok: false, reason: 'changed' })
        await expect(port.resolveByYou(resolveArgs(S1, { reason: null }))).resolves.toEqual({ ok: false, reason: 'changed' })
        expect(writes()).toBe(writesBefore)
        expect(file().ledger!.r1).toMatchObject({ state: 'missed', reason: 'late' })
    })

    test('T7 a failed entry is changed, never turned into done', async () => {
        seed({ ledger: { r1: { slot: S1.slot, slotAt: S1.slotAt, state: 'failed', reason: 'interrupted', at: NOW } } })
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'changed' })
        expect(file().ledger!.r1).toMatchObject({ state: 'failed' })
    })

    test('T9 a skipped reason outside the allowlist is not offered, before any read', async () => {
        seed()
        await recorded(S1, 'skipped', 'conversation')
        gates.reads = 0
        const writesBefore = writes()
        for (const reason of ['conversation', 'saving-stopped', 'conversation-full', 'conversation-cap', 'assistant', 'changed']) {
            await expect(port.resolveByYou(resolveArgs(S1, { state: 'skipped', reason }))).resolves.toEqual({ ok: false, reason: 'not-offered' })
        }
        expect(gates.reads).toBe(0)
        expect(writes()).toBe(writesBefore)
    })

    test('the store of a page that is not the Tauri one is unsupported', async () => {
        seed()
        rig.kind = 'node'
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'unsupported' })
        expect(writes()).toBe(0)
    })
})

describe('T8 the restore seal', () => {
    test('a seal that stands at the start refuses, with no read and no write', async () => {
        seed()
        await recorded(S1)
        const clear = await clearScheduleArmsForRestore()
        gates.reads = 0
        const writesBefore = writes()
        const bytes = rawText()
        await expect(port.resolveByYou(resolveArgs(S1))).resolves.toEqual({ ok: false, reason: 'sealed' })
        expect(gates.reads).toBe(0)
        expect(writes()).toBe(writesBefore)
        expect(rawText()).toBe(bytes)
        if (clear.ok) {
            clear.release()
        }
    })

    test('a seal set while the read is held is honoured after the read: nothing written', async () => {
        seed()
        await recorded(S1)
        const held = gate()
        gates.read = held.promise
        const resolving = port.resolveByYou(resolveArgs(S1))
        await settleAll()
        const clearing = clearScheduleArmsForRestore()
        const writesBefore = writes()
        held.open()
        await expect(resolving).resolves.toEqual({ ok: false, reason: 'sealed' })
        gates.read = null
        const clear = await clearing
        expect(writes()).toBe(writesBefore + (clear.ok ? 1 : 0))
        expect(file().ledger!.r1).toMatchObject({ state: 'missed', reason: 'late' })
        if (clear.ok) {
            clear.release()
        }
    })
})
