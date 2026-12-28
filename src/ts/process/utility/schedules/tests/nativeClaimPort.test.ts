// @vitest-environment happy-dom

/**
 * The native claim port against a host fake that answers with the reply shapes the host's encoder writes (`{id, method:
 * 'sched.<method>', ok, ...}`); a passing test says nothing about the native bridge. REAL: the port, the bridge wrappers, the claim
 * registry and the state chain over a memory store. The mutants "the key is derived", "claims-unreadable maps to failed",
 * "not-owned maps to failed", "the poll never aborts", "the converter skips the settle", "a null decision still settles" and "a
 * read of the host turns into an ack" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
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

import { createNativeClaimPort, type NativeClaimPort } from '../nativeClaimPort'
import { convertStrandedClaims, isInFlight, resetScheduleClaimsForTests, setStrandedClaimConverter, ticketKey } from '../scheduleClaimRegistry'
import type { ScheduleAbortCause, ScheduleOwner } from '../scheduleLedger'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'

const OWNER: ScheduleOwner = { host: 'page', incarnation: 'a'.repeat(32), instance: 'page-instance' }
const SLOT = '2026-12-19T11:55'
const SLOT_AT = 1_766_145_300_000
const HOST_KEY = 'r1|2026-12-19T11:55|1766145300000'

let fake: HostChannelFake
let handlers: Record<string, (args: unknown[]) => Record<string, unknown>>
let calls: Array<{ method: string, args: unknown[] }>
let store: MemoryByteStore
let port: NativeClaimPort

const callsOf = (method: string) => calls.filter((call) => call.method === method).map((call) => call.args)

beforeEach(() => {
    vi.useFakeTimers()
    store = createMemoryByteStore()
    rig.store = store
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    calls = []
    handlers = {}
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
    port = createNativeClaimPort({ owner: OWNER })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

const granted = (): void => {
    handlers.claim = () => ({ ok: true, claimKey: HOST_KEY, recordKey: 'rec-1' })
}
async function claimOne(abort?: (cause: ScheduleAbortCause) => void) {
    granted()
    const result = await port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H', abort })
    if (result.ok === false) {
        throw new Error(`claim refused: ${result.reason}`)
    }
    return result.ticket
}

describe('A1-T2 the contract over the native port', () => {
    test('a granted claim registers the ticket in flight, and settle done is one bridge call with the host key', async () => {
        const ticket = await claimOne()
        expect(callsOf('claim')).toEqual([[OWNER.instance, 'r1', SLOT, SLOT_AT, 'H']])
        expect(isInFlight(ticketKey(ticket))).toBe(true)
        handlers.settle = () => ({ ok: true })
        const settled = await port.settle(ticket, () => ({ state: 'done', tokens: 12 }))
        expect(settled).toEqual({ ok: true })
        expect(callsOf('settle')).toEqual([[HOST_KEY, OWNER.instance, 'done', null, 12]])
        expect(isInFlight(ticketKey(ticket))).toBe(false)
    })

    test('an item with no arm hash is unarmed with no call', async () => {
        const result = await port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: null })
        expect(result).toEqual({ ok: false, reason: 'unarmed', reports: [] })
        expect(calls).toEqual([])
    })

    test('a null decision settles nothing and a seal refuses the settle without a call', async () => {
        const ticket = await claimOne()
        await expect(port.settle(ticket, () => null)).resolves.toEqual({ ok: false, reason: 'declined' })
        expect(callsOf('settle')).toEqual([])
        const ticket2 = await claimOne()
        const clear = await clearScheduleArmsForRestore()
        await expect(port.settle(ticket2, () => ({ state: 'done', tokens: 0 }))).resolves.toEqual({ ok: false, reason: 'sealed' })
        expect(callsOf('settle')).toEqual([])
        if (clear.ok) {
            clear.release()
        }
    })

    test('a seal set between the grant and the return gives sealed, leaves the ticket out of flight, and a release converts it', async () => {
        let clearing: ReturnType<typeof clearScheduleArmsForRestore> | null = null
        handlers.claim = () => {
            clearing = clearScheduleArmsForRestore()
            return { ok: true, claimKey: HOST_KEY, recordKey: 'rec-1' }
        }
        const result = await port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H' })
        expect(result).toEqual({ ok: false, reason: 'sealed', reports: [] })
        expect(isInFlight(ticketKey({ id: 'r1', slot: SLOT, slotAt: SLOT_AT }))).toBe(false)
        const clear = await clearing!
        handlers.settle = () => ({ ok: true })
        setStrandedClaimConverter((stranded) => port.convertStranded(stranded))
        if (clear.ok) {
            clear.release()
        }
        await convertStrandedClaims()
        expect(callsOf('settle')).toEqual([[HOST_KEY, OWNER.instance, 'failed', 'interrupted', 0]])
    })

    test('noteAttempt sends the host key, the instance, n and the tokens', async () => {
        const ticket = await claimOne()
        handlers.noteAttempt = () => ({ ok: true })
        await expect(port.noteAttempt(ticket, 2, 40)).resolves.toEqual({ ok: true })
        expect(callsOf('noteAttempt')).toEqual([[HOST_KEY, OWNER.instance, 2, 40]])
    })

    test('recordOutcome and the reports-only reads never acknowledge', async () => {
        handlers.recordOutcome = () => ({ ok: true })
        handlers.resolveAbandoned = () => ({
            ok: true, rows: [{ claimKey: 'k', id: 'r1', slot: SLOT, slotAt: 5, state: 'failed', reason: 'interrupted', at: 6 }],
        })
        handlers.snapshot = () => ({ ok: true, switchOn: true, caps: {}, views: [] })
        await expect(port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'missed', reason: 'late' })).resolves.toEqual({ ok: true, reports: [] })
        expect(callsOf('recordOutcome')).toEqual([[OWNER.instance, 'r1', SLOT, SLOT_AT, 'missed', 'late']])
        await expect(port.resolveAbandonedClaims()).resolves.toEqual({
            ok: true, reports: [{ id: 'r1', slot: SLOT, slotAt: 5, state: 'failed', reason: 'interrupted', at: 6 }],
        })
        await port.caps()
        expect(callsOf('ack')).toEqual([])
    })

    test('T20: the abandoned sweep reports only failed, skipped and missed rows, never a done or claimed one', async () => {
        handlers.resolveAbandoned = () => ({
            ok: true,
            rows: [
                { claimKey: 'k1', id: 'r1', slot: SLOT, slotAt: 5, state: 'done', at: 6 },
                { claimKey: 'k2', id: 'r2', slot: SLOT, slotAt: 5, state: 'claimed', at: 6 },
                { claimKey: 'k3', id: 'r3', slot: SLOT, slotAt: 5, state: 'skipped', reason: 'paused', at: 6 },
                { claimKey: 'k4', id: 'r4', slot: SLOT, slotAt: 5, state: 'missed', at: 6 },
            ],
        })
        await expect(port.resolveAbandonedClaims()).resolves.toEqual({
            ok: true,
            reports: [
                { id: 'r3', slot: SLOT, slotAt: 5, state: 'skipped', reason: 'paused', at: 6 },
                { id: 'r4', slot: SLOT, slotAt: 5, state: 'missed', at: 6 },
            ],
        })
    })

    test('caps are the host snapshot of no items', async () => {
        handlers.snapshot = () => ({ ok: true, switchOn: false, caps: { replyTokens: 300, minutes: 2, runsPerDay: 3, tokensPerDay: 5000, maxSchedules: 4, lateMinutes: 15 }, views: [] })
        await expect(port.caps()).resolves.toEqual({ ok: true, caps: { replyTokens: 300, minutes: 2, runsPerDay: 3, tokensPerDay: 5000, maxSchedules: 4, lateMinutes: 15 } })
        expect(callsOf('snapshot')).toEqual([['[]']])
    })
})

describe('A1-T3 the host claim key is carried, never derived', () => {
    test('noteAttempt, settle and the poll use the key of the claim reply', async () => {
        handlers.claim = () => ({ ok: true, claimKey: 'host|own|key', recordKey: 'rec' })
        handlers.noteAttempt = () => ({ ok: true })
        handlers.settle = () => ({ ok: true })
        handlers.claimState = () => ({ ok: true, owned: true, state: 'claimed', cancel: null })
        const result = await port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H' })
        if (!result.ok) {
            throw new Error('refused')
        }
        await port.noteAttempt(result.ticket, 2, 0)
        await vi.advanceTimersByTimeAsync(2000)
        await port.settle(result.ticket, () => ({ state: 'done', tokens: 0 }))
        expect(callsOf('noteAttempt')[0][0]).toBe('host|own|key')
        expect(callsOf('claimState')[0][0]).toBe('host|own|key')
        expect(callsOf('settle')[0][0]).toBe('host|own|key')
    })
})

describe('A1-T4 the refusal maps', () => {
    test.each<[string, string]>([
        ['not-owned', 'foreign'],
        ['install-lost', 'unreadable'],
        ['due-unreadable', 'unreadable'],
        ['due-newer', 'unreadable'],
        ['due-mismatched', 'unreadable'],
        ['claims-unreadable', 'unreadable'],
        ['io', 'failed'],
        ['other', 'failed'],
        ['unheard-of', 'failed'],
        ['switch-off', 'switch-off'],
        ['unarmed', 'unarmed'],
        ['before-arm', 'before-arm'],
        ['future', 'future'],
        ['resolved', 'resolved'],
        ['late', 'late'],
        ['day-unreadable', 'day-unreadable'],
        ['cap-runs', 'cap-runs'],
        ['cap-tokens', 'cap-tokens'],
    ])('claim code %s is %s', async (code, reason) => {
        handlers.claim = () => ({ ok: false, code })
        await expect(port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H' })).resolves.toEqual({ ok: false, reason, reports: [] })
    })

    test('a call that got no reply is failed', async () => {
        handlers.claim = () => ({ ok: false, code: 'other' })
        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(port.claim({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, armHash: 'H' })).resolves.toEqual({ ok: false, reason: 'failed', reports: [] })
    })

    test('noteAttempt: not-owned is stale, cancelled carries its cause, a cap is a cap', async () => {
        const ticket = await claimOne()
        handlers.noteAttempt = () => ({ ok: false, code: 'not-owned' })
        await expect(port.noteAttempt(ticket, 2, 0)).resolves.toEqual({ ok: false, reason: 'stale' })
        handlers.noteAttempt = () => ({ ok: false, code: 'cancelled', cause: 'restore' })
        await expect(port.noteAttempt(ticket, 2, 0)).resolves.toEqual({ ok: false, reason: 'cancelled', cause: 'restore' })
        handlers.noteAttempt = () => ({ ok: false, code: 'cap-tokens' })
        await expect(port.noteAttempt(ticket, 2, 0)).resolves.toEqual({ ok: false, reason: 'cap-tokens' })
        handlers.noteAttempt = () => ({ ok: false, code: 'claims-unreadable' })
        await expect(port.noteAttempt(ticket, 2, 0)).resolves.toEqual({ ok: false, reason: 'unreadable' })
    })

    test('settle: not-owned is unowned; recordOutcome: not-owned is foreign', async () => {
        const ticket = await claimOne()
        handlers.settle = () => ({ ok: false, code: 'not-owned' })
        await expect(port.settle(ticket, () => ({ state: 'done', tokens: 0 }))).resolves.toEqual({ ok: false, reason: 'unowned' })
        handlers.recordOutcome = () => ({ ok: false, code: 'not-owned' })
        await expect(port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'skipped', reason: 'x' })).resolves.toEqual({ ok: false, reason: 'foreign', reports: [] })
        handlers.recordOutcome = () => ({ ok: false, code: 'resolved' })
        await expect(port.recordOutcome({ id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'skipped', reason: 'x' })).resolves.toEqual({ ok: false, reason: 'resolved', reports: [] })
    })
})

describe('A1-T5 the cancel poll', () => {
    test('a cancel mark aborts the run once, with cancelled, and polling stops', async () => {
        const seen: ScheduleAbortCause[] = []
        let cancel: string | null = null
        handlers.claimState = () => ({ ok: true, owned: true, state: 'claimed', cancel })
        await claimOne((cause) => seen.push(cause))
        await vi.advanceTimersByTimeAsync(2000)
        expect(seen).toEqual([])
        cancel = 'user'
        await vi.advanceTimersByTimeAsync(2000)
        expect(seen).toEqual(['cancelled'])
        await vi.advanceTimersByTimeAsync(10_000)
        expect(seen).toEqual(['cancelled'])
        expect(callsOf('claimState')).toHaveLength(2)
    })

    test('a restore cause aborts with restore', async () => {
        const seen: ScheduleAbortCause[] = []
        handlers.claimState = () => ({ ok: true, owned: true, state: 'claimed', cancel: 'restore' })
        await claimOne((cause) => seen.push(cause))
        await vi.advanceTimersByTimeAsync(2000)
        expect(seen).toEqual(['restore'])
    })

    test('the poll stops when the ticket settles', async () => {
        handlers.claimState = () => ({ ok: true, owned: true, state: 'claimed', cancel: null })
        handlers.settle = () => ({ ok: true })
        const ticket = await claimOne()
        await vi.advanceTimersByTimeAsync(2000)
        expect(callsOf('claimState')).toHaveLength(1)
        await port.settle(ticket, () => ({ state: 'done', tokens: 0 }))
        await vi.advanceTimersByTimeAsync(20_000)
        expect(callsOf('claimState')).toHaveLength(1)
    })

    test('one timer polls every in-flight ticket', async () => {
        handlers.claimState = () => ({ ok: true, owned: true, state: 'claimed', cancel: null })
        await claimOne()
        handlers.claim = () => ({ ok: true, claimKey: 'second', recordKey: 'rec' })
        await port.claim({ id: 'r2', slot: SLOT, slotAt: SLOT_AT, armHash: 'H' })
        await vi.advanceTimersByTimeAsync(2000)
        expect(callsOf('claimState').map((args) => args[0]).sort()).toEqual(['second', HOST_KEY].sort())
    })
})

describe('A1-T8 the stranded converter', () => {
    test('convertStranded settles failed interrupted on the host with the host key', async () => {
        const ticket = await claimOne()
        handlers.settle = () => ({ ok: true })
        await expect(port.convertStranded(ticket)).resolves.toBe(true)
        expect(callsOf('settle')).toEqual([[HOST_KEY, OWNER.instance, 'failed', 'interrupted', 0]])
    })

    test('a settle the host did not answer keeps the claim for the next conversion', async () => {
        const ticket = await claimOne()
        handlers.settle = () => ({ ok: false, code: 'io' })
        await expect(port.convertStranded(ticket)).resolves.toBe(false)
        handlers.settle = () => ({ ok: true })
        await expect(port.convertStranded(ticket)).resolves.toBe(true)
    })

    test('the registry converts a granted claim whose run left through the host and never reads the state file', async () => {
        const ticket = await claimOne()
        // A run that is no longer in flight leaves its grant behind.
        const { leaveInFlight } = await import('../scheduleClaimRegistry')
        leaveInFlight(ticketKey(ticket))
        handlers.settle = () => ({ ok: true })
        setStrandedClaimConverter((stranded) => port.convertStranded(stranded))
        await convertStrandedClaims()
        expect(callsOf('settle')).toHaveLength(1)
        expect(store.reads).toEqual([])
        expect(store.writes).toEqual([])
        // Settled once: the next release has nothing left to convert.
        await convertStrandedClaims()
        expect(callsOf('settle')).toHaveLength(1)
    })
})

describe('the snapshot', () => {
    test('no items asks the host only and reads no state file', async () => {
        handlers.snapshot = () => ({ ok: true, switchOn: true, caps: {}, views: [] })
        const read = await port.snapshot([])
        expect(read.ok && read.switchOn).toBe(true)
        expect(store.reads).toEqual([])
        expect(callsOf('snapshot')).toEqual([['[]']])
    })

    test('a host that does not answer refuses the snapshot as failed', async () => {
        await expect(port.snapshot([])).resolves.toEqual({ ok: false, reason: 'failed' })
    })
})

/**
 * T11, T12: "Done (by you)" over the native port, against the fake host (the answers are the host encoder's shapes; a passing test
 * says nothing about the native op). The mutants "the fallback runs on any refusal" and "the fallback never runs" (M9), and "the
 * `already` answer is ignored" (M10) turn these red.
 */
describe('resolveByYou', () => {
    const BY_YOU_NOW = SLOT_AT + 60_000
    const missed = { id: 'r1', slot: SLOT, slotAt: SLOT_AT, state: 'missed' as const, reason: 'late' }
    const stateEntry = (extra: Record<string, unknown> = {}) => ({ slot: SLOT, slotAt: SLOT_AT, state: 'missed', reason: 'late', at: SLOT_AT + 1000, ...extra })
    const seedState = (ledger: Record<string, unknown>) => {
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, ledger })))
    }
    const ledgerOfState = () => (JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as { ledger: Record<string, Record<string, unknown>> }).ledger
    const nowPort = () => createNativeClaimPort({ owner: OWNER, now: () => BY_YOU_NOW })

    test('T12 the host answer ok is the port answer, with its already flag, in one bridge call', async () => {
        handlers.resolveByYou = () => ({ ok: true, already: false })
        await expect(port.resolveByYou(missed)).resolves.toEqual({ ok: true, already: false })
        expect(callsOf('resolveByYou')).toEqual([[OWNER.instance, 'r1', SLOT, SLOT_AT, 'missed', 'late']])
        handlers.resolveByYou = () => ({ ok: true, already: true })
        await expect(port.resolveByYou(missed)).resolves.toEqual({ ok: true, already: true })
        expect(store.reads).toEqual([])
        expect(store.writes).toEqual([])
    })

    test('T12 a reason that is null is sent as null', async () => {
        handlers.resolveByYou = () => ({ ok: true, already: false })
        await port.resolveByYou({ ...missed, reason: null })
        expect(callsOf('resolveByYou')).toEqual([[OWNER.instance, 'r1', SLOT, SLOT_AT, 'missed', null]])
    })

    test('T12 not-owned is foreign; the unreadable codes are unreadable; resolved, changed and busy pass through', async () => {
        const cases: [string, string][] = [
            ['not-owned', 'foreign'], ['install-lost', 'unreadable'], ['due-unreadable', 'unreadable'], ['claims-unreadable', 'unreadable'],
            ['resolved', 'resolved'], ['changed', 'changed'], ['busy', 'busy'], ['other', 'failed'], ['io', 'failed'],
        ]
        for (const [code, reason] of cases) {
            handlers.resolveByYou = () => ({ ok: false, code })
            await expect(port.resolveByYou(missed)).resolves.toEqual({ ok: false, reason })
        }
    })

    test('T12 no reply is failed', async () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(port.resolveByYou(missed)).resolves.toEqual({ ok: false, reason: 'failed' })
    })

    test('T12 a reply that is ok without an already flag is refused, not read as done', async () => {
        handlers.resolveByYou = () => ({ ok: true })
        await expect(port.resolveByYou(missed)).resolves.toEqual({ ok: false, reason: 'failed' })
    })

    test('T9 a reason outside the allowlist is not offered and sends nothing', async () => {
        await expect(port.resolveByYou({ ...missed, state: 'skipped', reason: 'conversation' })).resolves.toEqual({ ok: false, reason: 'not-offered' })
        expect(calls).toEqual([])
    })

    test('T8 a seal refuses before the host call', async () => {
        const clear = await clearScheduleArmsForRestore()
        await expect(port.resolveByYou(missed)).resolves.toEqual({ ok: false, reason: 'sealed' })
        expect(callsOf('resolveByYou')).toEqual([])
        if (clear.ok) {
            clear.release()
        }
    })

    test('T11 the host has no row (absent): the pre-flip entry of the state file is resolved', async () => {
        handlers.resolveByYou = () => ({ ok: false, code: 'absent' })
        seedState({ r1: stateEntry() })
        await expect(nowPort().resolveByYou(missed)).resolves.toEqual({ ok: true, already: false })
        expect(callsOf('resolveByYou')).toHaveLength(1)
        expect(ledgerOfState().r1).toMatchObject({ state: 'done', reason: 'by-you', at: BY_YOU_NOW })
    })

    test('T11 the host has no row and the state file holds a newer slot: resolved, the state file is left as it is', async () => {
        handlers.resolveByYou = () => ({ ok: false, code: 'absent' })
        seedState({ r1: stateEntry({ slot: 'newer', slotAt: SLOT_AT + 30_000 }) })
        const bytes = new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))
        await expect(nowPort().resolveByYou(missed)).resolves.toEqual({ ok: false, reason: 'resolved' })
        expect(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))).toBe(bytes)
    })

    test('T11 the host has no row and the state file has none either: absent', async () => {
        handlers.resolveByYou = () => ({ ok: false, code: 'absent' })
        await expect(nowPort().resolveByYou(missed)).resolves.toEqual({ ok: false, reason: 'absent' })
    })

    test('T11 a host busy, changed, resolved or foreign refusal never falls back to the state file', async () => {
        seedState({ r1: stateEntry() })
        const bytes = new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))
        for (const code of ['busy', 'changed', 'resolved', 'not-owned', 'claims-unreadable', 'other']) {
            handlers.resolveByYou = () => ({ ok: false, code })
            await nowPort().resolveByYou(missed)
        }
        expect(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))).toBe(bytes)
        expect(store.writes).toEqual([])
    })
})

describe('the last outcome of a run the host called done and the page found broken off', () => {
    const seedState = (entry: Record<string, unknown>) => {
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, ledger: { r1: entry } })))
    }
    const failed = { slot: SLOT, slotAt: SLOT_AT, state: 'failed', reason: 'request failed', at: SLOT_AT + 5 }
    const done = { slot: SLOT, slotAt: SLOT_AT, state: 'done', at: SLOT_AT + 5 }
    const entryOf = async (host: Record<string, unknown>) => {
        handlers.snapshot = () => ({ ok: true, switchOn: true, caps: {}, views: [{ id: 'r1', entry: host }] })
        const read = await port.snapshot([{ id: 'r1', armHash: null }])
        return read.ok ? read.views.get('r1')?.entry : null
    }

    test('T22: at the same slot and time the state file failure wins over the host done', async () => {
        seedState(failed)
        expect(await entryOf(done)).toMatchObject({ state: 'failed', reason: 'request failed' })
    })

    test.each([
        ['another time', { ...done, at: SLOT_AT + 6 }],
        ['a newer slot', { ...done, slot: 'newer', slotAt: SLOT_AT + 60_000 }],
        ['a host outcome that is not done', { ...done, state: 'skipped' }],
    ])('guard: %s keeps the host entry', async (_name, host) => {
        seedState(failed)
        expect(await entryOf(host)).toMatchObject({ slotAt: host.slotAt, state: host.state, at: host.at })
    })
})
