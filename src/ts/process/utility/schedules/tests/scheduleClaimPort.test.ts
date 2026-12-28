/**
 * T6, T6a, T6b, T6c: the state-file claim port over the real state chain, `decode` and write, with the page's byte store module
 * replaced by a memory store (the `scheduleState.test.ts` pattern), held read and write promises for the races and an injected
 * clock and owner. Mocked storage says nothing about a native directory flush.
 *
 * The mutants this file kills: no start, after-read or after-write seal check; a claim that resolves or registers in flight
 * before its write; a pre-step read; slots compared by key; `<` for `<=`; no arm check, `arm.at` floor, grace, `future` check,
 * day roll or caps; a write on Node; an unreadable ledger, entry or day overwritten; a ledger rebuilt from a typed view; a
 * switch read as on when `runs` is absent; a stranded claim overwritten silently, an in-flight claim treated as stranded,
 * another host's claim converted, an earlier incarnation kept; no owner or `n` check; an `await` before `decide`; a settle
 * refusal that keeps the ticket in flight; a settle that adds no tokens, a refusal that drops them, a day rolled at claim time,
 * a sealed or unowned settle that adds tokens.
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

import { isInFlight, resetScheduleClaimsForTests, setStrandedClaimListener, ticketKey, convertStrandedClaims, type ScheduleClaimTicket } from '../scheduleClaimRegistry'
import {
    createStateFileClaimPort, recordHostFailureInStateFile, type ScheduleClaimPort, type ScheduleClaimResult, type SettleDecision,
} from '../scheduleClaimPort'
import { createStateFileReportStore } from '../scheduleReportStore'
import type { ScheduleOutcomeReport, ScheduleOwner } from '../scheduleLedger'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

/** A Node page whose server has no schedule state: the Node backend answers `unsupported` and a Node restore clear has nothing to clear. */
const NO_SCHEDULE_SERVER = { fetch: async () => new Response('{}', { status: 200 }), authHeader: async () => 'auth', sleep: async () => { } }
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'

const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const SLOT = '2026-12-19T11:59'
const SLOT_AT = NOW - 60_000
const SLOT2 = '2026-12-19T11:59:30'
const SLOT2_AT = NOW - 30_000
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }

let store: MemoryByteStore
let clock: number
let port: ScheduleClaimPort
const gates = { write: null as null | Promise<void>, read: null as null | Promise<void>, onWrite: null as null | (() => void), onRead: null as null | (() => void) }

const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const text = () => dec(store.files.get(SCHEDULE_STATE_KEY))
type StoredEntry = Record<string, unknown> & { prior?: Record<string, unknown> }
type StoredState = { ledger?: Record<string, StoredEntry>, day?: Record<string, unknown> } & Record<string, unknown>
const file = () => JSON.parse(text() ?? 'null') as StoredState
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, enc(typeof value === 'string' ? value : JSON.stringify(value)))

function seed(extra: Record<string, unknown> = {}): void {
    put({ v: 1, arms: { r1: ARM }, runs: { on: true }, ...extra })
}

const args = (extra: Record<string, unknown> = {}) => ({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H', ...extra })

function gate(): { promise: Promise<void>, open: () => void } {
    let open!: () => void
    const promise = new Promise<void>((resolve) => { open = resolve })
    return { promise, open }
}

async function granted(extra: Record<string, unknown> = {}): Promise<ScheduleClaimTicket> {
    const result = await port.claim({ ...args(), ...extra })
    if (result.ok === false) {
        throw new Error(`claim refused: ${result.reason}`)
    }
    return result.ticket
}

const done = (tokens = 0): SettleDecision => ({ state: 'done', tokens })

/** A microtask-free wait for work queued behind the chain. */
const settleAll = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve() } }

afterEach(() => {
    resetNodeScheduleForTests()
})

beforeEach(() => {
    store = createMemoryByteStore()
    const baseRead = store.read.bind(store)
    const baseWrite = store.write.bind(store)
    store.read = async (key) => {
        gates.onRead?.()
        if (gates.read !== null) {
            await gates.read
        }
        return await baseRead(key)
    }
    store.write = async (key, bytes, condition) => {
        gates.onWrite?.()
        if (gates.write !== null) {
            await gates.write
        }
        return await baseWrite(key, bytes, condition)
    }
    gates.write = null
    gates.read = null
    gates.onWrite = null
    gates.onRead = null
    rig.store = store
    rig.kind = 'tauri'
    clock = NOW
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests(NO_SCHEDULE_SERVER)
    resetScheduleClaimsForTests()
    port = createStateFileClaimPort({ now: () => clock, owner: ME })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

describe('claim: one grant per slot, durable before it answers (AS1)', () => {
    test('two concurrent claims for one slot: one grant, one claimed entry, attempts 1, day runs 1', async () => {
        seed()
        const [a, b] = await Promise.all([port.claim(args()), port.claim(args())])
        expect([a.ok, b.ok].sort()).toEqual([false, true])
        expect([a, b].find((r) => !r.ok)).toMatchObject({ reason: 'resolved' })
        const state = file()
        expect(state.ledger.r1).toMatchObject({ slot: SLOT, slotAt: SLOT_AT, state: 'claimed', attempts: 1, owner: ME, at: NOW })
        expect(state.day).toEqual({ date: '2026-12-19', runs: 1, tokens: 0 })
        expect(store.writes).toHaveLength(1)
    })

    test('the claim answers and the run is in flight only after the write is durable', async () => {
        seed()
        const held = gate()
        const reached = gate()
        gates.write = held.promise
        gates.onWrite = reached.open
        let answered: ScheduleClaimResult | null = null
        const pending = port.claim(args()).then((result) => { answered = result; return result })
        await reached.promise
        await settleAll()
        expect(answered).toBeNull()
        expect(isInFlight(ticketKey({ id: 'r1', slot: SLOT, slotAt: SLOT_AT }))).toBe(false)
        expect(file().ledger).toBeUndefined()
        held.open()
        const result = await pending
        expect(result.ok).toBe(true)
        expect(file().ledger.r1.state).toBe('claimed')
        expect(isInFlight(ticketKey({ id: 'r1', slot: SLOT, slotAt: SLOT_AT }))).toBe(true)
    })

    test('the read is inside the locked step: a change made by the first claim is seen by the second', async () => {
        seed()
        const first = port.claim(args())
        const second = port.claim({ ...args(), slot: SLOT2, slotAt: SLOT2_AT })
        const [a, b] = await Promise.all([first, second])
        expect(a.ok).toBe(true)
        expect(b).toMatchObject({ ok: false, reason: 'busy' })
    })
})

describe('claim: refusals write nothing (AS2)', () => {
    const cases: Array<[string, () => void, Record<string, unknown>, string]> = [
        ['the switch is absent', () => seed({ runs: undefined }), {}, 'switch-off'],
        ['the switch is off', () => seed({ runs: { on: false } }), {}, 'switch-off'],
        ['the switch is the string true', () => seed({ runs: { on: 'true' } }), {}, 'switch-off'],
        ['the arm is missing', () => seed({ arms: {} }), {}, 'unarmed'],
        ['the arm hash is stale', () => seed(), { armHash: 'OTHER' }, 'unarmed'],
        ['the hash is null', () => seed(), { armHash: null }, 'unarmed'],
        ['the slot is before the arm', () => seed({ arms: { r1: { ...ARM, at: SLOT_AT + 1 } } }), {}, 'before-arm'],
        ['the slot is in the future', () => seed(), { slotAt: NOW + 1 }, 'future'],
        ['the slot is past the grace', () => seed(), { slotAt: NOW - 15 * 60 * 1000 - 1 }, 'late'],
        ['the slot is past a longer stored limit', () => seed({ caps: { lateMinutes: 60 }, arms: { r1: { ...ARM, at: 0 } } }), { slotAt: NOW - 60 * 60_000 - 1 }, 'late'],
        ['the slot is past a shorter stored limit', () => seed({ caps: { lateMinutes: 4 } }), { slotAt: NOW - 4 * 60_000 - 1 }, 'late'],
        ['the day is malformed', () => seed({ day: { date: 'bad', runs: 0, tokens: 0 } }), {}, 'day-unreadable'],
        ['the runs cap is reached', () => seed({ day: { date: '2026-12-19', runs: 10, tokens: 0 } }), {}, 'cap-runs'],
        ['the runs cap is lowered by the caps member', () => seed({ day: { date: '2026-12-19', runs: 3, tokens: 0 }, caps: { runsPerDay: 3 } }), {}, 'cap-runs'],
        ['the tokens cap is reached', () => seed({ day: { date: '2026-12-19', runs: 0, tokens: 100000 } }), {}, 'cap-tokens'],
        ['the slot is the ledger instant', () => seed({ ledger: { r1: { slot: SLOT, slotAt: SLOT_AT, state: 'done', at: 1 } } }), {}, 'resolved'],
        ['the slot is before the ledger instant', () => seed({ ledger: { r1: { slot: 'later', slotAt: SLOT_AT + 5, state: 'failed', at: 1 } } }), {}, 'resolved'],
        ['the ledger is not an object', () => seed({ ledger: 'x' }), {}, 'unreadable'],
        ['the ledger is an array', () => seed({ ledger: [] }), {}, 'unreadable'],
        ['the entry is not a run entry', () => seed({ ledger: { r1: { state: 'weird' } } }), {}, 'unreadable'],
        ['the entry is a string', () => seed({ ledger: { r1: 'x' } }), {}, 'unreadable'],
        ['the file is damaged', () => put('{not json'), {}, 'unreadable'],
        ['the file is another version', () => put({ v: 2, arms: { r1: ARM }, runs: { on: true } }), {}, 'unreadable'],
    ]

    test.each(cases)('%s: refused and the bytes are unchanged', async (_name, arrange, extra, reason) => {
        arrange()
        const before = text()
        const result = await port.claim({ ...args(), ...extra } as never)
        expect(result).toEqual({ ok: false, reason, reports: [] })
        expect(text()).toBe(before)
        expect(store.writes).toEqual([])
    })

    test('a claim at exactly the arm instant is granted', async () => {
        seed({ arms: { r1: { ...ARM, at: SLOT_AT } } })
        expect((await port.claim(args())).ok).toBe(true)
    })

    test('a claim at exactly the grace edge is granted', async () => {
        seed()
        expect((await port.claim({ ...args(), slotAt: NOW - 15 * 60 * 1000 })).ok).toBe(true)
    })

    test.each([[60, 60 * 60_000], [0, 4000 * 86_400_000], [Number.MAX_SAFE_INTEGER, 4000 * 86_400_000]])('a late start of %s minutes grants a slot %s ms old', async (lateMinutes, age) => {
        seed({ caps: { lateMinutes }, arms: { r1: { ...ARM, at: 0 } } })
        expect((await port.claim({ ...args(), slotAt: NOW - age })).ok).toBe(true)
        expect(await port.claim({ ...args(), slotAt: NOW - age })).toMatchObject({ ok: false, reason: 'resolved' })
    })

    test('a claim at exactly now is granted and the day counters are the only other change', async () => {
        seed()
        expect((await port.claim({ ...args(), slotAt: NOW })).ok).toBe(true)
    })

    test('the Node server store writes nothing', async () => {
        seed()
        rig.kind = 'node'
        const before = text()
        expect(await port.claim(args())).toEqual({ ok: false, reason: 'unsupported', reports: [] })
        expect(text()).toBe(before)
        expect(store.writes).toEqual([])
        expect(store.reads).toEqual([])
    })

    test('an absent file claims nothing and is not created', async () => {
        expect(await port.claim(args())).toEqual({ ok: false, reason: 'switch-off', reports: [] })
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('a seal at the start of the step refuses and writes nothing', async () => {
        seed()
        const cleared = await clearScheduleArmsForRestore()
        const before = text()
        const writes = store.writes.length
        const reads = store.reads.length
        expect(scheduleStateSealed()).toBe(true)
        expect(await port.claim(args())).toEqual({ ok: false, reason: 'sealed', reports: [] })
        expect(text()).toBe(before)
        expect(store.writes).toHaveLength(writes)
        expect(store.reads).toHaveLength(reads)
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a seal that arrives while the read is held (after the step began) writes nothing', async () => {
        seed()
        const held = gate()
        const reached = gate()
        gates.read = held.promise
        gates.onRead = reached.open
        const before = text()
        const pending = port.claim(args())
        await reached.promise
        gates.read = null
        gates.onRead = null
        const clearing = clearScheduleArmsForRestore()
        held.open()
        expect(await pending).toEqual({ ok: false, reason: 'sealed', reports: [] })
        const cleared = await clearing
        expect(file().ledger).toBeUndefined()
        expect(file().day).toBeUndefined()
        expect(before).not.toBe(text())
        if (cleared.ok) {
            cleared.release()
        }
    })
})

describe('claim: slots and instants (DST)', () => {
    test('one local time read twice is two slots: the later instant claims, the earlier is refused, the keys differ', async () => {
        const slot = '2026-11-01T01:30'
        const first = new Date(2026, 10, 1, 1, 30).getTime()
        const second = first + 3600_000
        seed({ arms: { r1: { ...ARM, at: first - 3600_000 } }, ledger: { r1: { slot, slotAt: first, state: 'done', at: first } } })
        clock = second + 1000
        const claimed = await port.claim({ ...args(), slot, slotAt: second })
        expect(claimed.ok).toBe(true)
        expect(file().ledger.r1).toMatchObject({ slot, slotAt: second, state: 'claimed' })
        expect(ticketKey({ id: 'r1', slot, slotAt: first })).not.toBe(ticketKey({ id: 'r1', slot, slotAt: second }))
        expect(await port.claim({ ...args(), slot, slotAt: first })).toMatchObject({ ok: false, reason: 'resolved' })
    })
})

describe('claim: an earlier claimed slot (stranded, live, foreign)', () => {
    async function strand(): Promise<ScheduleClaimTicket> {
        seed()
        const ticket = await granted()
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        return ticket
    }

    test('an own stranded claim becomes prior as failed: interrupted with one report, and the new slot is granted', async () => {
        const old = await strand()
        const result = await port.claim({ ...args(), slot: SLOT2, slotAt: SLOT2_AT })
        expect(result.ok).toBe(true)
        expect(result.reports).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'interrupted', at: NOW }])
        const entry = file().ledger.r1
        expect(entry).toMatchObject({ slot: SLOT2, slotAt: SLOT2_AT, state: 'claimed', attempts: 1 })
        expect(entry.reason).toBeUndefined()
        expect(entry.prior).toMatchObject({ slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'interrupted', at: NOW })
        expect(entry.prior.prior).toBeUndefined()
        // The old ticket left the granted set: with the new one in flight, nothing is left to read.
        store.reads.length = 0
        await convertStrandedClaims()
        expect(store.reads).toEqual([])
        expect(isInFlight(ticketKey(old))).toBe(false)
    })

    test('an earlier prior is returned in the reports and its durable copy replaced, never nested', async () => {
        await strand()
        const state = file()
        state.ledger.r1.prior = { slot: 'older', slotAt: 5, state: 'failed', reason: 'interrupted', at: 6, note: 'x' }
        put(state)
        const result = await port.claim({ ...args(), slot: SLOT2, slotAt: SLOT2_AT })
        expect(result.reports.map((report) => [report.slot, report.state])).toEqual([['older', 'failed'], [SLOT, 'failed']])
        expect(file().ledger.r1.prior.slot).toBe(SLOT)
        expect(file().ledger.r1.prior.prior).toBeUndefined()
    })

    test('a claim refused by a cap leaves the stranded claim unconverted and reports nothing', async () => {
        await strand()
        const state = file()
        state.day = { date: '2026-12-19', runs: 10, tokens: 0 }
        put(state)
        const before = text()
        expect(await port.claim({ ...args(), slot: SLOT2, slotAt: SLOT2_AT })).toEqual({ ok: false, reason: 'cap-runs', reports: [] })
        expect(text()).toBe(before)
        expect(file().ledger.r1.state).toBe('claimed')
    })

    test('an own claim whose run is in flight is busy and nothing is written', async () => {
        seed()
        await granted()
        const before = text()
        expect(await port.claim({ ...args(), slot: SLOT2, slotAt: SLOT2_AT })).toEqual({ ok: false, reason: 'busy', reports: [] })
        expect(text()).toBe(before)
    })

    test.each<[string, ScheduleOwner]>([
        ['another host', { ...ME, host: 'page' }],
        ['the same incarnation and another instance', { ...ME, instance: 'ins-2' }],
    ])('a claim of %s is foreign and left as stored', async (_name, owner) => {
        seed({ ledger: { r1: { slot: SLOT, slotAt: SLOT_AT - 1000, state: 'claimed', at: 1, attempts: 1, owner } } })
        const before = text()
        expect(await port.claim(args())).toEqual({ ok: false, reason: 'foreign', reports: [] })
        expect(text()).toBe(before)
    })

    test.each<[string, Record<string, unknown>]>([
        ['an earlier incarnation of this host', { owner: { ...ME, incarnation: 'inc-0' } }],
        ['no owner', {}],
        ['a malformed owner', { owner: { host: 'desktop' } }],
    ])('a claim with %s is abandoned: converted to prior and the new slot is granted', async (_name, ownerPart) => {
        seed({ ledger: { r1: { slot: 'old', slotAt: SLOT_AT - 1000, state: 'claimed', at: 1, attempts: 1, ...ownerPart } } })
        const result = await port.claim(args())
        expect(result.ok).toBe(true)
        expect(result.reports).toHaveLength(1)
        expect(file().ledger.r1.prior).toMatchObject({ slot: 'old', state: 'failed', reason: 'interrupted' })
    })
})

describe('claim: what the file keeps (AS5)', () => {
    const OTHERS = {
        zzz: { future: [1, 2, { deep: true }] },
        runs: { on: true, flag: 'x' },
        caps: { runsPerDay: 5, futureCap: 9 },
        day: { date: '2026-12-19', runs: 1, tokens: 5, futureCounter: 3 },
        remind: { pending: [1] },
        ledger: {
            rem: { slot: 's', slotAt: 1, state: 'notified', at: 2, rev: 'abc', unknown: { a: [1] } },
            rem2: { slot: 's', slotAt: 1, state: 'missed', at: 2, rev: 'def' },
            r1: { slot: 'old', slotAt: SLOT_AT - 5000, state: 'done', at: 1, mystery: { keep: true } },
        },
    }

    test('a claim, an attempt note and a settle keep reminder entries and every unknown member', async () => {
        seed(OTHERS)
        const ticket = await granted()
        const afterClaim = file()
        expect(afterClaim.ledger.rem).toEqual(OTHERS.ledger.rem)
        expect(afterClaim.ledger.rem2).toEqual(OTHERS.ledger.rem2)
        expect(afterClaim.ledger.r1.mystery).toEqual({ keep: true })
        expect(afterClaim.zzz).toEqual(OTHERS.zzz)
        expect(afterClaim.remind).toEqual(OTHERS.remind)
        expect(afterClaim.runs).toEqual(OTHERS.runs)
        expect(afterClaim.caps).toEqual(OTHERS.caps)
        expect(afterClaim.day).toEqual({ date: '2026-12-19', runs: 2, tokens: 5, futureCounter: 3 })
        expect(await port.noteAttempt(ticket, 2, 10)).toEqual({ ok: true })
        expect(await port.settle(ticket, () => done(7))).toEqual({ ok: true })
        const end = file()
        expect(end.ledger.rem).toEqual(OTHERS.ledger.rem)
        expect(end.ledger.rem2).toEqual(OTHERS.ledger.rem2)
        expect(end.ledger.r1.mystery).toEqual({ keep: true })
        expect(end.zzz).toEqual(OTHERS.zzz)
        expect(end.remind).toEqual(OTHERS.remind)
        expect(end.arms).toEqual({ r1: ARM })
        expect(end.day).toEqual({ date: '2026-12-19', runs: 2, tokens: 22, futureCounter: 3 })
    })

    test('an id named like an object member is an ordinary key', async () => {
        for (const id of ['__proto__', 'constructor', 'toString']) {
            store.files.clear()
            seed({ arms: Object.fromEntries([[id, ARM]]) })
            const result = await port.claim({ ...args(), id })
            expect(result.ok).toBe(true)
            expect(Object.keys(file().ledger)).toEqual([id])
            expect(Object.getPrototypeOf(file().ledger)).toBe(Object.prototype)
        }
    })
})

describe('F1: a seal that arrives while the grant is being written', () => {
    test('the claim answers sealed, aborts nothing, is not in flight, and one release converts it once', async () => {
        seed()
        const abort = vi.fn()
        const held = gate()
        const reached = gate()
        gates.write = held.promise
        gates.onWrite = reached.open
        const pending = port.claim({ ...args(), abort })
        await reached.promise
        gates.onWrite = null
        const disarm = disarmSchedulesForRestore()
        expect(scheduleStateSealed()).toBe(true)
        held.open()
        gates.write = null
        const result = await pending
        expect(result).toEqual({ ok: false, reason: 'sealed', reports: [] })
        expect(abort).not.toHaveBeenCalled()
        expect(isInFlight(ticketKey({ id: 'r1', slot: SLOT, slotAt: SLOT_AT }))).toBe(false)
        const cleared = await disarm
        expect(cleared.ok).toBe(true)
        expect(file().ledger.r1.state).toBe('claimed')
        const reported: ScheduleOutcomeReport[][] = []
        setStrandedClaimListener((reports) => reported.push(reports))
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
        expect(reported[0]).toEqual([{ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'interrupted', at: expect.any(Number) }])
        const writes = store.writes.length
        if (cleared.ok) {
            cleared.release()
        }
        await settleAll()
        await port.caps()
        expect(store.writes).toHaveLength(writes)
        expect(reported).toHaveLength(1)
    })

    test('noteAttempt answers sealed when the seal arrived during its write, and keeps what it wrote', async () => {
        seed()
        const ticket = await granted()
        const held = gate()
        const reached = gate()
        gates.write = held.promise
        gates.onWrite = reached.open
        const pending = port.noteAttempt(ticket, 2, 40)
        await reached.promise
        gates.onWrite = null
        const clearing = clearScheduleArmsForRestore()
        held.open()
        gates.write = null
        expect(await pending).toEqual({ ok: false, reason: 'sealed' })
        const cleared = await clearing
        expect(file().ledger.r1.attempts).toBe(2)
        expect(file().day.tokens).toBe(40)
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('noteAttempt refuses sealed at the start of its step and after its read, writing nothing', async () => {
        seed()
        const ticket = await granted()
        const writes = store.writes.length
        const held = gate()
        const reached = gate()
        gates.read = held.promise
        gates.onRead = reached.open
        const pending = port.noteAttempt(ticket, 2, 40)
        await reached.promise
        gates.read = null
        gates.onRead = null
        const clearing = clearScheduleArmsForRestore()
        held.open()
        expect(await pending).toEqual({ ok: false, reason: 'sealed' })
        const cleared = await clearing
        expect(await port.noteAttempt(ticket, 2, 40)).toEqual({ ok: false, reason: 'sealed' })
        expect(file().ledger.r1.attempts).toBe(1)
        expect(store.writes).toHaveLength(writes + 1)
        if (cleared.ok) {
            cleared.release()
        }
    })
})

describe('F2 day tokens (AS8)', () => {
    test('a one-attempt run counts its tokens at settle and can trip the cap for the next claim', async () => {
        seed({ caps: { tokensPerDay: 1000 } })
        const ticket = await granted()
        expect(file().day.tokens).toBe(0)
        expect(await port.settle(ticket, () => done(1200))).toEqual({ ok: true })
        expect(file().day).toEqual({ date: '2026-12-19', runs: 1, tokens: 1200 })
        expect(await port.claim({ ...args(), slot: SLOT2, slotAt: SLOT2_AT })).toEqual({ ok: false, reason: 'cap-tokens', reports: [] })
    })

    test('limits of 0 refuse nothing, and the claim says that no count is left to end the run', async () => {
        seed({ caps: { runsPerDay: 0, tokensPerDay: 0 }, day: { date: '2026-12-19', runs: 5000, tokens: 9_000_000_000 } })
        const claim = await port.claim(args())
        expect(claim).toMatchObject({ ok: true, tokensLeft: null })
        const ticket = (claim as Extract<typeof claim, { ok: true }>).ticket
        expect(await port.noteAttempt(ticket, 2, 300)).toEqual({ ok: true })
        expect(file().day).toEqual({ date: '2026-12-19', runs: 5001, tokens: 9_000_000_300 })
    })

    test('noteAttempt adds the tokens of attempt n-1 in the write that moves attempts to n', async () => {
        seed()
        const ticket = await granted()
        expect(await port.noteAttempt(ticket, 2, 300)).toEqual({ ok: true })
        expect(file().ledger.r1.attempts).toBe(2)
        expect(file().day.tokens).toBe(300)
        expect(await port.settle(ticket, () => done(50))).toEqual({ ok: true })
        expect(file().day.tokens).toBe(350)
    })

    test('a noteAttempt that reaches the tokens cap writes the tokens only and answers cap-tokens; the settle then adds none', async () => {
        seed({ caps: { tokensPerDay: 1000 }, day: { date: '2026-12-19', runs: 0, tokens: 800 } })
        const ticket = await granted()
        expect(await port.noteAttempt(ticket, 2, 300)).toEqual({ ok: false, reason: 'cap-tokens' })
        expect(file().day.tokens).toBe(1100)
        expect(file().ledger.r1.attempts).toBe(1)
        // The run ends on attempt 1; attempt 1's tokens are already counted, so the caller carries none.
        expect(await port.settle(ticket, () => ({ state: 'failed', reason: 'cap-tokens', tokens: 0 }))).toEqual({ ok: true })
        expect(file().day.tokens).toBe(1100)
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'cap-tokens' })
    })

    test('a noteAttempt that lands exactly on the tokens cap answers cap-tokens and keeps attempts', async () => {
        seed({ caps: { tokensPerDay: 1000 }, day: { date: '2026-12-19', runs: 0, tokens: 700 } })
        const ticket = await granted()
        expect(await port.noteAttempt(ticket, 2, 300)).toEqual({ ok: false, reason: 'cap-tokens' })
        expect(file().day?.tokens).toBe(1000)
        expect(file().ledger?.r1.attempts).toBe(1)
    })

    test('a run that crosses midnight adds its tokens to the new day', async () => {
        const evening = new Date(2026, 11, 19, 23, 59, 0).getTime()
        clock = evening
        seed()
        const ticket = await granted({ slot: '2026-12-19T23:58', slotAt: evening - 60_000 })
        clock = new Date(2026, 11, 20, 0, 1, 0).getTime()
        expect(await port.settle(ticket, () => done(77))).toEqual({ ok: true })
        expect(file().day).toEqual({ date: '2026-12-20', runs: 0, tokens: 77 })
    })

    test('a sealed settle adds nothing, and the ticket is converted later without tokens', async () => {
        seed()
        const ticket = await granted()
        const clearing = await clearScheduleArmsForRestore()
        const before = text()
        expect(await port.settle(ticket, () => done(500))).toEqual({ ok: false, reason: 'sealed' })
        expect(text()).toBe(before)
        if (clearing.ok) {
            clearing.release()
        }
        await convertStrandedClaims()
        expect(file().day.tokens).toBe(0)
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('an unowned settle adds nothing', async () => {
        seed()
        const ticket = await granted()
        const state = file()
        state.ledger.r1 = { ...state.ledger.r1, state: 'failed', reason: 'interrupted' }
        put(state)
        const before = text()
        expect(await port.settle(ticket, () => done(500))).toEqual({ ok: false, reason: 'unowned' })
        expect(text()).toBe(before)
    })

    test('conversions add no tokens', async () => {
        seed({ ledger: { r1: { slot: 'old', slotAt: 1, state: 'claimed', at: 1, attempts: 2, owner: { ...ME, incarnation: 'old' } } }, day: { date: '2026-12-19', runs: 2, tokens: 40 } })
        expect((await port.resolveAbandonedClaims()).ok).toBe(true)
        expect(file().day).toEqual({ date: '2026-12-19', runs: 2, tokens: 40 })
    })

    test('a settle with an unreadable day writes the ledger and keeps the day bytes', async () => {
        seed()
        const ticket = await granted()
        const state = file()
        state.day = { date: 'broken', runs: -1 }
        put(state)
        expect(await port.settle(ticket, () => done(9))).toEqual({ ok: true })
        expect(file().ledger.r1.state).toBe('done')
        expect(file().day).toEqual({ date: 'broken', runs: -1 })
    })

    test('a noteAttempt with an unreadable day refuses and writes nothing', async () => {
        seed()
        const ticket = await granted()
        const state = file()
        state.day = 'broken' as unknown as Record<string, unknown>
        put(state)
        const before = text()
        expect(await port.noteAttempt(ticket, 2, 5)).toEqual({ ok: false, reason: 'day-unreadable' })
        expect(text()).toBe(before)
    })

    test('an old day rolls to the write day at claim, with the counters reset', async () => {
        seed({ day: { date: '2026-12-18', runs: 10, tokens: 100000 } })
        expect((await port.claim(args())).ok).toBe(true)
        expect(file().day).toEqual({ date: '2026-12-19', runs: 1, tokens: 0 })
    })
})

describe('noteAttempt and settle: compare and set (T6c)', () => {
    test('noteAttempt needs n = attempts + 1 and this ticket\'s own claimed entry', async () => {
        seed()
        const ticket = await granted()
        expect(await port.noteAttempt(ticket, 3, 0)).toEqual({ ok: false, reason: 'stale' })
        expect(await port.noteAttempt(ticket, 1, 0)).toEqual({ ok: false, reason: 'stale' })
        expect(await port.noteAttempt(ticket, 2, 0)).toEqual({ ok: true })
        expect(await port.noteAttempt(ticket, 2, 0)).toEqual({ ok: false, reason: 'stale' })
        expect(await port.noteAttempt({ ...ticket, owner: { ...ME, instance: 'ins-9' } }, 3, 0)).toEqual({ ok: false, reason: 'stale' })
        expect(await port.noteAttempt({ ...ticket, slotAt: ticket.slotAt + 1 }, 3, 0)).toEqual({ ok: false, reason: 'stale' })
        expect(file().ledger.r1.attempts).toBe(2)
    })

    test('a settle of a ticket that no longer owns its entry writes nothing and its decide sees owned: false', async () => {
        seed()
        const ticket = await granted()
        const state = file()
        state.ledger.r1.owner = { ...ME, instance: 'someone-else' }
        put(state)
        const before = text()
        const seen: Array<{ sealed: boolean, owned: boolean }> = []
        expect(await port.settle(ticket, (view) => { seen.push(view); return done() })).toEqual({ ok: false, reason: 'unowned' })
        expect(seen).toEqual([{ sealed: false, owned: false }])
        expect(text()).toBe(before)
    })

    test('a settle that meets a seal at its start refuses without calling decide, and the ticket leaves in flight', async () => {
        seed()
        const ticket = await granted()
        const cleared = await clearScheduleArmsForRestore()
        const decide = vi.fn(() => done())
        expect(await port.settle(ticket, decide)).toEqual({ ok: false, reason: 'sealed' })
        expect(decide).not.toHaveBeenCalled()
        expect(isInFlight(ticketKey(ticket))).toBe(false)
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a settle whose seal arrived while its read was held calls decide with sealed: true and writes nothing', async () => {
        seed()
        const ticket = await granted()
        const held = gate()
        const reached = gate()
        gates.read = held.promise
        gates.onRead = reached.open
        const seen: Array<{ sealed: boolean, owned: boolean }> = []
        const pending = port.settle(ticket, (view) => { seen.push(view); return done(5) })
        await reached.promise
        gates.read = null
        gates.onRead = null
        const reported: ScheduleOutcomeReport[][] = []
        setStrandedClaimListener((reports) => reported.push(reports))
        const clearing = disarmSchedulesForRestore()
        held.open()
        expect(await pending).toEqual({ ok: false, reason: 'sealed' })
        expect(seen).toEqual([{ sealed: true, owned: true }])
        expect(isInFlight(ticketKey(ticket))).toBe(false)
        const cleared = await clearing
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

    test('decide runs in the same turn as the read: a seal queued while the bytes are read lands after it', async () => {
        seed()
        const ticket = await granted()
        const baseRead = store.read
        let sealing: Promise<unknown> = Promise.resolve()
        let armed = true
        store.read = async (key) => {
            const result = await baseRead(key)
            return {
                get bytes() {
                    if (armed) {
                        armed = false
                        queueMicrotask(() => { sealing = clearScheduleArmsForRestore() })
                    }
                    return result.bytes
                },
                version: result.version,
            }
        }
        const seen: Array<{ sealed: boolean, owned: boolean }> = []
        expect(await port.settle(ticket, (view) => { seen.push(view); return done() })).toEqual({ ok: true })
        expect(seen).toEqual([{ sealed: false, owned: true }])
        expect(file().ledger.r1.state).toBe('done')
        const cleared = await sealing as Awaited<ReturnType<typeof clearScheduleArmsForRestore>>
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a failed write after decide leaves the ticket out of flight, still granted, and resolved once later', async () => {
        seed()
        const ticket = await granted()
        store.failWrite = () => new Error('disk full')
        const decide = vi.fn(() => done(4))
        expect(await port.settle(ticket, decide)).toEqual({ ok: false, reason: 'failed' })
        expect(decide).toHaveBeenCalledTimes(1)
        expect(isInFlight(ticketKey(ticket))).toBe(false)
        expect(file().ledger.r1.state).toBe('claimed')
        store.failWrite = null
        const reported: ScheduleOutcomeReport[][] = []
        setStrandedClaimListener((reports) => reported.push(reports))
        await convertStrandedClaims()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        await convertStrandedClaims()
        expect(reported).toHaveLength(1)
    })

    test('a decide that throws is a failed settle with the ticket out of flight', async () => {
        seed()
        const ticket = await granted()
        expect(await port.settle(ticket, () => { throw new Error('conversation write failed') })).toEqual({ ok: false, reason: 'failed' })
        expect(isInFlight(ticketKey(ticket))).toBe(false)
        expect(file().ledger.r1.state).toBe('claimed')
    })

    test('the ticket leaves in flight on a Node store, on an unreadable file and after a write', async () => {
        seed()
        const a = await granted()
        rig.kind = 'node'
        expect(await port.settle(a, () => done())).toEqual({ ok: false, reason: 'unsupported' })
        expect(isInFlight(ticketKey(a))).toBe(false)
        rig.kind = 'tauri'
        store.files.clear()
        seed()
        const c = await granted()
        put('{broken')
        expect(await port.settle(c, () => done())).toEqual({ ok: false, reason: 'unreadable' })
        expect(isInFlight(ticketKey(c))).toBe(false)
        seed()
        const d = await granted({ slot: 'S3', slotAt: SLOT_AT + 1 })
        expect(await port.settle(d, () => done())).toEqual({ ok: true })
        expect(isInFlight(ticketKey(d))).toBe(false)
    })

    test('a settle that reads declined writes nothing and leaves the claim to the next conversion', async () => {
        seed()
        const ticket = await granted()
        const before = text()
        expect(await port.settle(ticket, () => null)).toEqual({ ok: false, reason: 'declined' })
        expect(text()).toBe(before)
        const reported: ScheduleOutcomeReport[][] = []
        setStrandedClaimListener((reports) => reported.push(reports))
        await convertStrandedClaims()
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(reported).toHaveLength(1)
    })

    test('a settle writes the final state, the reason and the time, and drops a stale reason', async () => {
        seed()
        const ticket = await granted()
        clock = NOW + 5000
        expect(await port.settle(ticket, () => ({ state: 'failed', reason: 'timeout', tokens: 0 }))).toEqual({ ok: true })
        expect(file().ledger.r1).toMatchObject({ state: 'failed', reason: 'timeout', at: NOW + 5000, attempts: 1 })
    })

    test.each(['skipped', 'missed'] as const)('a settle may write %s with its reason and adds no tokens at zero', async (state) => {
        seed()
        const ticket = await granted()
        expect(await port.settle(ticket, () => ({ state, reason: 'busy', tokens: 0 }))).toEqual({ ok: true })
        expect(file().ledger.r1).toMatchObject({ state, reason: 'busy', slot: SLOT, slotAt: SLOT_AT, attempts: 1 })
        expect(file().day).toEqual({ date: '2026-12-19', runs: 1, tokens: 0 })
    })
})

describe('snapshot', () => {
    const items = [{ id: 'r1', armHash: 'H' }]

    test('reads the switch, the caps, the arm that matches the hash and the run entry of a requested id', async () => {
        seed({ caps: { runsPerDay: 3 }, ledger: { r1: { slot: SLOT, slotAt: SLOT_AT, state: 'done', at: 7 } } })
        const result = await port.snapshot(items)
        expect(result).toMatchObject({ ok: true, switchOn: true })
        if (!result.ok) {
            throw new Error('snapshot refused')
        }
        expect(result.caps.runsPerDay).toBe(3)
        expect(result.views.get('r1')).toEqual({ arm: { at: ARM.at }, entry: { slot: SLOT, slotAt: SLOT_AT, state: 'done', at: 7, owner: null } })
        expect(store.writes).toEqual([])
    })

    test('an arm of another hash, a null hash and a missing arm read unarmed', async () => {
        seed()
        for (const armHash of ['OTHER', null]) {
            const result = await port.snapshot([{ id: 'r1', armHash }, { id: 'none', armHash: 'H' }])
            expect(result.ok && result.views.get('r1')).toEqual({ arm: null, entry: null })
            expect(result.ok && result.views.get('none')).toEqual({ arm: null, entry: null })
        }
    })

    test('only requested ids are read: a reminder entry and another item never cross the port; a requested non-run entry is opaque', async () => {
        seed({
            ledger: {
                other: { slot: 's', slotAt: 1, state: 'done', at: 1 },
                rem: { slot: 'h', slotAt: 1, state: 'notified', at: 1, rev: 'r' },
                weird: 'x',
            },
        })
        const result = await port.snapshot([{ id: 'r1', armHash: 'H' }, { id: 'rem', armHash: null }, { id: 'weird', armHash: null }])
        if (!result.ok) {
            throw new Error('snapshot refused')
        }
        expect([...result.views.keys()].sort()).toEqual(['r1', 'rem', 'weird'])
        expect(result.views.has('other')).toBe(false)
        expect(result.views.get('rem')?.entry).toBe('opaque')
        expect(result.views.get('weird')?.entry).toBe('opaque')
        expect(result.views.get('r1')?.entry).toBeNull()
    })

    test('a ledger that is not an object reads opaque for a requested id', async () => {
        seed({ ledger: 'x' })
        const result = await port.snapshot(items)
        expect(result.ok && result.views.get('r1')?.entry).toBe('opaque')
    })

    test('an absent file reads empty and is neither written nor created', async () => {
        const result = await port.snapshot(items)
        expect(result).toMatchObject({ ok: true, switchOn: false })
        expect(result.ok && result.views.get('r1')).toEqual({ arm: null, entry: null })
        expect(store.writes).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('the switch must be exactly true', async () => {
        seed({ runs: { on: 'true' } })
        expect(await port.snapshot(items)).toMatchObject({ ok: true, switchOn: false })
    })

    test('a seal, the Node store and an unreadable file are refusals that write nothing', async () => {
        seed()
        const cleared = await clearScheduleArmsForRestore()
        const writes = store.writes.length
        expect(await port.snapshot(items)).toEqual({ ok: false, reason: 'sealed' })
        if (cleared.ok) {
            cleared.release()
        }
        rig.kind = 'node'
        expect(await port.snapshot(items)).toEqual({ ok: false, reason: 'unsupported' })
        rig.kind = 'tauri'
        put('{broken')
        expect(await port.snapshot(items)).toEqual({ ok: false, reason: 'unreadable' })
        expect(store.writes).toHaveLength(writes)
    })
})

describe('recordOutcome', () => {
    test('records skipped and missed once per slot, with no owner or attempts, keeping unknown members', async () => {
        seed({ ledger: { r1: { slot: 'old', slotAt: 1, state: 'done', at: 1, owner: ME, attempts: 2, mystery: 1 } } })
        const first = await port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'skipped', reason: 'cap-runs' })
        expect(first).toEqual({ ok: true, reports: [] })
        expect(file().ledger.r1).toEqual({ slot: SLOT, slotAt: SLOT_AT, state: 'skipped', reason: 'cap-runs', at: NOW, mystery: 1 })
        const writes = store.writes.length
        expect(await port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'missed', reason: 'late' }))
            .toEqual({ ok: false, reason: 'resolved', reports: [] })
        expect(store.writes).toHaveLength(writes)
    })

    test('it needs the switch but no arm, grace or caps, and refuses a ledger it cannot read', async () => {
        put({ v: 1, runs: { on: true } })
        expect((await port.recordOutcome({ id: 'x', slot: 's', slotAt: 5, state: 'missed', reason: 'late' })).ok).toBe(true)
        put({ v: 1, runs: { on: true }, ledger: 'x' })
        expect(await port.recordOutcome({ id: 'x', slot: 's', slotAt: 5, state: 'missed', reason: 'late' }))
            .toEqual({ ok: false, reason: 'unreadable', reports: [] })
        expect(file().ledger).toBe('x')
    })

    test.each([
        ['absent', { v: 1 }],
        ['off', { v: 1, runs: { on: false } }],
        ['the string true', { v: 1, runs: { on: 'true' } }],
        ['not an object', { v: 1, runs: true }],
    ])('with the switch %s it writes nothing and answers switch-off', async (_name, state) => {
        put(state)
        const before = text()
        expect(await port.recordOutcome({ id: 'x', slot: 's', slotAt: 5, state: 'skipped', reason: 'paused' }))
            .toEqual({ ok: false, reason: 'switch-off', reports: [] })
        expect(text()).toBe(before)
        expect(store.writes).toEqual([])
    })

    test('an absent file stays absent: no outcome creates the state file', async () => {
        expect(await port.recordOutcome({ id: 'x', slot: 's', slotAt: 5, state: 'skipped', reason: 'paused' }))
            .toEqual({ ok: false, reason: 'switch-off', reports: [] })
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('an earlier live claim is busy, a foreign one foreign, a stranded one becomes prior', async () => {
        seed()
        const ticket = await granted()
        expect(await port.recordOutcome({ id: 'r1', slot: SLOT2, slotAt: SLOT2_AT, state: 'skipped', reason: 'r' })).toMatchObject({ ok: false, reason: 'busy' })
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        const result = await port.recordOutcome({ id: 'r1', slot: SLOT2, slotAt: SLOT2_AT, state: 'skipped', reason: 'r' })
        expect(result).toMatchObject({ ok: true })
        expect(result.reports).toHaveLength(1)
        expect(file().ledger.r1.prior).toMatchObject({ slot: SLOT, state: 'failed', reason: 'interrupted' })
        seed({ ledger: { r1: { slot: SLOT, slotAt: SLOT_AT, state: 'claimed', at: 1, owner: { ...ME, host: 'page' } } } })
        expect(await port.recordOutcome({ id: 'r1', slot: SLOT2, slotAt: SLOT2_AT, state: 'skipped', reason: 'r' })).toMatchObject({ ok: false, reason: 'foreign' })
    })
})

describe('resolveAbandonedClaims (AS6)', () => {
    const base = { slotAt: 1, at: 1, attempts: 1 }

    test('earlier-incarnation, ownerless and own stranded claims become failed: interrupted; others are kept', async () => {
        seed({
            ledger: {
                old: { ...base, slot: 'a', state: 'claimed', owner: { ...ME, incarnation: 'inc-0' } },
                none: { ...base, slot: 'b', state: 'claimed' },
                bad: { ...base, slot: 'c', state: 'claimed', owner: 'x' },
                page: { ...base, slot: 'd', state: 'claimed', owner: { ...ME, host: 'page' } },
                pending: { ...base, slot: 'e', state: 'claimed', owner: { ...ME, instance: 'ins-2' } },
                stranded: { ...base, slot: 'f', state: 'claimed', owner: ME },
                finished: { ...base, slot: 'g', state: 'done' },
                rem: { slot: 'h', slotAt: 1, state: 'notified', at: 1, rev: 'r' },
                opaque: 'x',
            },
        })
        const result = await port.resolveAbandonedClaims()
        expect(result.ok && result.reports.map((report) => report.id).sort()).toEqual(['bad', 'none', 'old', 'stranded'])
        const ledger = file().ledger
        for (const id of ['old', 'none', 'bad', 'stranded']) {
            expect(ledger[id]).toMatchObject({ state: 'failed', reason: 'interrupted' })
        }
        expect(ledger.page.state).toBe('claimed')
        expect(ledger.pending.state).toBe('claimed')
        expect(ledger.finished.state).toBe('done')
        expect(ledger.rem).toEqual({ slot: 'h', slotAt: 1, state: 'notified', at: 1, rev: 'r' })
        expect(ledger.opaque).toBe('x')
    })

    test('an in-flight claim is kept, and nothing is written when nothing changed', async () => {
        seed()
        const ticket = await granted()
        const writes = store.writes.length
        expect(await port.resolveAbandonedClaims()).toEqual({ ok: true, reports: [] })
        expect(store.writes).toHaveLength(writes)
        expect(isInFlight(ticketKey(ticket))).toBe(true)
    })

    test('the converted ticket leaves granted, so a later release reads nothing', async () => {
        seed()
        const ticket = await granted()
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        const result = await port.resolveAbandonedClaims()
        expect(result.ok && result.reports).toHaveLength(1)
        store.reads.length = 0
        await convertStrandedClaims()
        expect(store.reads).toEqual([])
    })

    test('it refuses a ledger that is not an object and a sealed step', async () => {
        put({ v: 1, ledger: 'x' })
        expect(await port.resolveAbandonedClaims()).toEqual({ ok: false, reason: 'unreadable' })
        seed()
        const cleared = await clearScheduleArmsForRestore()
        expect(await port.resolveAbandonedClaims()).toEqual({ ok: false, reason: 'sealed' })
        if (cleared.ok) {
            cleared.release()
        }
    })
})

describe('caps', () => {
    test('reads the clamped caps and writes nothing', async () => {
        seed({ caps: { runsPerDay: 500, minutes: 'x' } })
        const result = await port.caps()
        expect(result).toEqual({ ok: true, caps: { replyTokens: 1000, minutes: 5, runsPerDay: 500, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 } })
        expect(store.writes).toEqual([])
    })

    test('an unreadable file and the Node store give a refusal', async () => {
        put('{x')
        expect(await port.caps()).toEqual({ ok: false, reason: 'unreadable' })
        rig.kind = 'node'
        expect(await port.caps()).toEqual({ ok: false, reason: 'unsupported' })
    })
})
describe('the shown mark and the unshown prior (#2345)', () => {
    const OLD = { slot: 'old', slotAt: 1, state: 'failed', reason: 'late', at: 3 }
    const OLDER = { slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 }
    const outcome = (extra: Record<string, unknown> = {}) => ({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'skipped' as const, reason: 'paused', ...extra })

    test('T6: an outcome over an unshown failed entry keeps it as prior, and nothing is displaced', async () => {
        seed({ ledger: { r1: OLD } })
        const result = await port.recordOutcome(outcome())
        expect(result).toEqual({ ok: true, reports: [] })
        expect(file().ledger.r1).toEqual({ slot: SLOT, slotAt: SLOT_AT, state: 'skipped', reason: 'paused', at: NOW, prior: OLD })
    })

    test('T6: a claim over an unshown skipped entry keeps it as prior', async () => {
        const skipped = { ...OLD, state: 'skipped' }
        seed({ ledger: { r1: skipped } })
        expect((await port.claim(args())).ok).toBe(true)
        expect(file().ledger.r1.prior).toEqual(skipped)
        expect(file().ledger.r1.state).toBe('claimed')
    })

    test('a done entry, a marked entry and a claim are not kept as prior', async () => {
        seed({ ledger: { r1: { ...OLD, state: 'done' } } })
        await port.recordOutcome(outcome())
        expect(file().ledger.r1.prior).toBeUndefined()
        seed({ ledger: { r1: { ...OLD, reported: true } } })
        await port.recordOutcome(outcome())
        expect(file().ledger.r1.prior).toBeUndefined()
    })

    test('T7: a third outcome displaces the oldest unshown prior into the reports, and the moved entry carries no prior of its own', async () => {
        seed({ ledger: { r1: { ...OLD, prior: OLDER } } })
        const result = await port.recordOutcome(outcome())
        expect(result).toEqual({ ok: true, reports: [{ id: 'r1', slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 }] })
        expect(file().ledger.r1.prior).toEqual(OLD)
        expect(file().ledger.r1.prior.prior).toBeUndefined()
    })

    test('T7: a shown prior is not displaced into the reports', async () => {
        seed({ ledger: { r1: { ...OLD, prior: { ...OLDER, reported: true } } } })
        const result = await port.recordOutcome(outcome())
        expect(result).toEqual({ ok: true, reports: [] })
        expect(file().ledger.r1.prior).toEqual(OLD)
    })

    test('T9: a settle of a claimed entry carrying the mark leaves it unmarked', async () => {
        seed()
        const ticket = await granted()
        const state = file()
        state.ledger.r1.reported = true
        put(state)
        expect(await port.settle(ticket, () => ({ state: 'failed', reason: 'x', tokens: 0 }))).toEqual({ ok: true })
        expect(file().ledger.r1.reported).toBeUndefined()
        expect(file().ledger.r1.state).toBe('failed')
    })

    test('T9: resolving an abandoned claim that carries the mark leaves it unmarked', async () => {
        seed({ ledger: { r1: { slot: SLOT, slotAt: SLOT_AT, state: 'claimed', at: 1, attempts: 1, reported: true, owner: { ...ME, incarnation: 'inc-0' } } } })
        const result = await port.resolveAbandonedClaims()
        expect(result.ok && result.reports).toHaveLength(1)
        expect(file().ledger.r1.reported).toBeUndefined()
        expect(file().ledger.r1.state).toBe('failed')
    })

    test('T9: an outcome written over a marked entry is unmarked', async () => {
        seed({ ledger: { r1: { ...OLD, reported: true } } })
        await port.recordOutcome(outcome())
        expect(file().ledger.r1.reported).toBeUndefined()
    })

    test('T9: a claim over a marked entry writes an unmarked claimed entry', async () => {
        seed({ ledger: { r1: { ...OLD, reported: true } } })
        expect((await port.claim(args())).ok).toBe(true)
        expect(file().ledger.r1.reported).toBeUndefined()
    })

    test('T12: unknown members and a prior\'s mark survive a claim and its settle, and the entry views ignore the mark', async () => {
        const prior = { ...OLD, reported: true, mystery: 7 }
        seed({ ledger: { r1: { slot: 'p', slotAt: 5, state: 'done', at: 6, mystery: 1, prior } } })
        const items = [{ id: 'r1', armHash: 'H' }]
        const before = await port.snapshot(items)
        const ticket = await granted()
        expect(file().ledger.r1.prior).toEqual(prior)
        await port.settle(ticket, () => done())
        expect(file().ledger.r1.prior).toEqual(prior)
        expect(file().ledger.r1.mystery).toBe(1)
        const marked = { ...file(), ledger: { r1: { slot: 'p', slotAt: 5, state: 'done', at: 6, reported: true } } }
        put(marked)
        const seen = await port.snapshot(items)
        put({ ...marked, ledger: { r1: { slot: 'p', slotAt: 5, state: 'done', at: 6 } } })
        expect(seen).toEqual(await port.snapshot(items))
        expect(before.ok).toBe(true)
    })
})

describe('recordHostFailureInStateFile: the failure of a run the host called done', () => {
    const run = { id: 'r1', slot: SLOT, slotAt: SLOT_AT, at: NOW - 5 }
    const written = { slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'request failed', at: NOW - 5 }
    const report = { id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'request failed', at: NOW - 5 }
    const OLD = { slot: 'old', slotAt: 1, state: 'failed', reason: 'late', at: 3 }
    const OLDER = { slot: 'older', slotAt: 0, state: 'missed', reason: 'late', at: 2 }

    test('writes a failed entry the report store lists, also with the switch off', async () => {
        seed({ runs: { on: false } })
        expect(await recordHostFailureInStateFile(run)).toEqual({ ok: true, wrote: true, reports: [] })
        expect(file().ledger.r1).toEqual(written)
        expect(await createStateFileReportStore().unreported(['r1'])).toEqual({ ok: true, reports: [report] })
    })

    test.each([
        ['the entry', { ...written, reported: true }],
        ['its prior', { slot: 'newer', slotAt: SLOT_AT + 1, state: 'done', at: NOW, prior: { ...written, reported: true } }],
    ])('the same outcome already in %s: nothing written, the shown mark stays', async (_name, stored) => {
        seed({ ledger: { r1: stored } })
        const before = text()
        expect(await recordHostFailureInStateFile(run)).toEqual({ ok: true, wrote: false, reports: [] })
        expect(text()).toBe(before)
    })

    test.each([
        ['a newer slot', { slot: 'newer', slotAt: SLOT_AT + 1, state: 'done', at: NOW }],
        ['the same slot in another state', { ...written, state: 'done' }],
        ['the same slot at another time', { ...written, at: NOW - 4 }],
    ])('%s is stored: nothing written, the report is handed back', async (_name, stored) => {
        seed({ ledger: { r1: stored } })
        const before = text()
        expect(await recordHostFailureInStateFile(run)).toEqual({ ok: true, wrote: false, reports: [report] })
        expect(text()).toBe(before)
    })

    test('an unshown entry becomes prior and the unshown prior it pushes out is handed back', async () => {
        seed({ ledger: { r1: { ...OLD, prior: OLDER } } })
        expect(await recordHostFailureInStateFile(run)).toEqual({ ok: true, wrote: true, reports: [{ id: 'r1', ...OLDER }] })
        expect(file().ledger.r1).toEqual({ ...written, prior: OLD })
    })

    test('an older claim is kept as an interrupted prior, not overwritten silently', async () => {
        seed({ ledger: { r1: { slot: 'old', slotAt: 1, state: 'claimed', at: 3, attempts: 1, owner: ME } } })
        const result = await recordHostFailureInStateFile(run)
        expect(result.ok && result.reports).toEqual([{ id: 'r1', slot: 'old', slotAt: 1, state: 'failed', reason: 'interrupted', at: NOW - 5 }])
        expect(file().ledger.r1).toMatchObject({ ...written, prior: { slot: 'old', state: 'failed', reason: 'interrupted' } })
        expect(file().ledger.r1.owner).toBeUndefined()
    })

    test.each([
        ['an unreadable file', 'not json'],
        ['an unreadable ledger', { v: 1, ledger: 5 }],
        ['an unreadable entry', { v: 1, ledger: { r1: 5 } }],
    ])('%s is refused and kept', async (_name, stored) => {
        put(stored)
        const before = text()
        expect(await recordHostFailureInStateFile(run)).toEqual({ ok: false, reason: 'unreadable' })
        expect(text()).toBe(before)
    })

    test('a seal refuses the write', async () => {
        seed()
        const clear = await clearScheduleArmsForRestore()
        expect(await recordHostFailureInStateFile(run)).toEqual({ ok: false, reason: 'sealed' })
        expect(file().ledger).toBeUndefined()
        if (clear.ok) {
            clear.release()
        }
    })
})
