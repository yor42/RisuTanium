// @vitest-environment happy-dom

/**
 * The host probe and the claims wrappers against a fake channel whose replies have the shapes the host's encoders produce
 * (`encodeSchedReply`: `{id, method: 'sched.<method>', ok, ...}`); a passing test says nothing about the native bridge. The mutants
 * "open on any non-dormant code", "select by channel presence", "unknown settles as a final answer" and "no re-probe" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHostChannelFake, type HostChannelFake } from './hostChannelFake'
import { connectHostBridge } from './hostBridge'
import {
    nativeSyncState, onNativeSyncState, peekNativeSyncState, probeSchedSync, resetSchedProbeForTests, schedClaim, schedClaimState, schedNoteAttempt,
    schedSettle, schedSnapshot, setSchedProbeEventSink, type SchedProbeEvent,
} from './schedHost'

let fake: HostChannelFake
let events: SchedProbeEvent[]

function answerLast(method: string, reply: Record<string, unknown>): void {
    const sent = fake.postedTo('sched', method)
    const id = sent[sent.length - 1].id
    fake.deliver(JSON.stringify({ id, method: `sched.${method}`, ...reply }))
}
const syncCalls = () => fake.postedTo('sched', 'sync')
const setVisibility = (state: 'visible' | 'hidden'): void => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
    vi.useFakeTimers()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    events = []
    resetSchedProbeForTests()
    setSchedProbeEventSink((event) => { events.push(event) })
})

afterEach(() => {
    resetSchedProbeForTests()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('A1-T9 probeSchedSync selection', () => {
    test('it sends the text probe through sync and nothing else', async () => {
        const pending = probeSchedSync()
        expect(syncCalls().map((call) => call.args)).toEqual([['probe']])
        answerLast('sync', { ok: false, code: 'dormant' })
        await expect(pending).resolves.toEqual({ state: 'dormant' })
        expect(fake.posted().filter((message) => message.bridge === 'sched')).toHaveLength(1)
    })

    test('bad-patch is open', async () => {
        const pending = probeSchedSync()
        answerLast('sync', { ok: false, code: 'bad-patch' })
        await expect(pending).resolves.toEqual({ state: 'open' })
    })

    test.each<[string, Record<string, unknown>, string]>([
        ['other', { ok: false, code: 'other' }, 'other'],
        ['an invalid-entry refusal', { ok: false, code: 'invalid-entry', entry: 'x' }, 'invalid-entry'],
        ['an ok reply', { ok: true, gen: 1 }, 'ok'],
    ])('%s is unknown, never open', async (_name, reply, cause) => {
        const pending = probeSchedSync()
        answerLast('sync', reply)
        await expect(pending).resolves.toEqual({ state: 'unknown', cause })
    })

    test('a timeout is unknown', async () => {
        const pending = probeSchedSync()
        await vi.advanceTimersByTimeAsync(15_000)
        await expect(pending).resolves.toEqual({ state: 'unknown', cause: 'timeout' })
    })

    test('no channel is unavailable', async () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(probeSchedSync()).resolves.toEqual({ state: 'unavailable' })
    })
})

describe('A1-T12 the state and its backoff', () => {
    test('unknown twice and then bad-patch ends open, with a typed event per unknown attempt', async () => {
        const told: string[] = []
        onNativeSyncState((state) => { told.push(state) })
        const first = nativeSyncState()
        answerLast('sync', { ok: false, code: 'other' })
        await expect(first).resolves.toBe('unknown')
        expect(peekNativeSyncState()).toBe('unknown')

        await vi.advanceTimersByTimeAsync(2_000)
        expect(syncCalls()).toHaveLength(2)
        answerLast('sync', { ok: false, code: 'other' })
        await vi.advanceTimersByTimeAsync(8_000)
        expect(syncCalls()).toHaveLength(3)
        answerLast('sync', { ok: false, code: 'bad-patch' })
        await vi.advanceTimersByTimeAsync(0)

        expect(told).toEqual(['open'])
        await expect(nativeSyncState()).resolves.toBe('open')
        expect(peekNativeSyncState()).toBe('open')
        expect(events).toEqual([{ kind: 'probe-unknown', attempt: 1, cause: 'other' }, { kind: 'probe-unknown', attempt: 2, cause: 'other' }])
        // A final answer is never probed again.
        await vi.advanceTimersByTimeAsync(3_600_000)
        expect(syncCalls()).toHaveLength(3)
    })

    test('six unknown attempts give up once and the state stays unknown', async () => {
        const first = nativeSyncState()
        answerLast('sync', { ok: false, code: 'other' })
        await first
        for (const wait of [2_000, 8_000, 30_000, 120_000, 600_000]) {
            await vi.advanceTimersByTimeAsync(wait)
            answerLast('sync', { ok: false, code: 'other' })
            await vi.advanceTimersByTimeAsync(0)
        }
        expect(syncCalls()).toHaveLength(6)
        expect(events.filter((event) => event.kind === 'probe-gave-up')).toHaveLength(1)
        expect(events.filter((event) => event.kind === 'probe-unknown').map((event) => (event as { attempt: number }).attempt)).toEqual([1, 2, 3, 4, 5, 6])
        await vi.advanceTimersByTimeAsync(3_600_000)
        expect(syncCalls()).toHaveLength(6)
        await expect(nativeSyncState()).resolves.toBe('unknown')
    })

    test('a dormant or unavailable first answer is final and is not asked again', async () => {
        const first = nativeSyncState()
        answerLast('sync', { ok: false, code: 'dormant' })
        await expect(first).resolves.toBe('dormant')
        await expect(nativeSyncState()).resolves.toBe('dormant')
        expect(syncCalls()).toHaveLength(1)
    })

    test('a re-probe waits for the page to be visible', async () => {
        const first = nativeSyncState()
        answerLast('sync', { ok: false, code: 'other' })
        await first
        setVisibility('hidden')
        await vi.advanceTimersByTimeAsync(60_000)
        expect(syncCalls()).toHaveLength(1)
        setVisibility('visible')
        await vi.advanceTimersByTimeAsync(0)
        expect(syncCalls()).toHaveLength(2)
    })
})

describe('the claims wrappers', () => {
    test('claim sends five arguments with no revision and reads the host key', async () => {
        const pending = schedClaim('page-1', 'r1', '2026-12-19T11:55', 1_000, 'HASH')
        expect(fake.postedTo('sched', 'claim')[0].args).toEqual(['page-1', 'r1', '2026-12-19T11:55', 1_000, 'HASH'])
        answerLast('claim', { ok: true, claimKey: 'r1|2026-12-19T11:55|1000', recordKey: 'rec-1' })
        await expect(pending).resolves.toEqual({ kind: 'ok', value: { claimKey: 'r1|2026-12-19T11:55|1000', recordKey: 'rec-1' } })
    })

    test('a refusal carries its code and cause; a code that is not a short word is other', async () => {
        const noted = schedNoteAttempt('k', 'page-1', 2, 12.7)
        expect(fake.postedTo('sched', 'noteAttempt')[0].args).toEqual(['k', 'page-1', 2, 12])
        answerLast('noteAttempt', { ok: false, code: 'cancelled', cause: 'restore' })
        await expect(noted).resolves.toEqual({ kind: 'refused', code: 'cancelled', cause: 'restore' })

        const odd = schedSettle('k', 'page-1', 'failed', null, 3)
        expect(fake.postedTo('sched', 'settle')[0].args).toEqual(['k', 'page-1', 'failed', null, 3])
        answerLast('settle', { ok: false, code: '<b>x</b>' })
        await expect(odd).resolves.toEqual({ kind: 'refused', code: 'other' })
    })

    test('the page keeps timeout, lost, send and unavailable apart', async () => {
        const slow = schedClaimState('k', 'page-1')
        await vi.advanceTimersByTimeAsync(15_000)
        await expect(slow).resolves.toEqual({ kind: 'timeout' })

        const lost = schedClaimState('k', 'page-1')
        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(lost).resolves.toEqual({ kind: 'lost' })
        await expect(schedClaimState('k', 'page-1')).resolves.toEqual({ kind: 'unavailable' })
    })

    test('a send that throws is send', async () => {
        fake.channel.postMessage.mockImplementation(() => { throw new Error('closed') })
        await expect(schedClaimState('k', 'page-1')).resolves.toEqual({ kind: 'send' })
    })

    test('claimState reads owned, state and the cancel cause', async () => {
        const pending = schedClaimState('k', 'page-1')
        answerLast('claimState', { ok: true, owned: true, state: 'claimed', cancel: 'user' })
        await expect(pending).resolves.toEqual({ kind: 'ok', value: { owned: true, state: 'claimed', cancel: 'user' } })
    })

    test('snapshot reads the switch, the caps and the views of the host encoder', async () => {
        const pending = schedSnapshot([{ id: 'r1', armHash: 'H' }])
        expect(fake.postedTo('sched', 'snapshot')[0].args).toEqual([JSON.stringify([{ id: 'r1', armHash: 'H' }])])
        const caps = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }
        const entry = { slot: 'S', slotAt: 5, state: 'done', at: 6, owner: null }
        answerLast('snapshot', {
            ok: true, switchOn: true, caps,
            views: [{ id: 'r1', arm: { at: 3 }, entry }, { id: 'r2', arm: null, entry: 'opaque' }, { id: 'r3', arm: null, entry: null }],
        })
        await expect(pending).resolves.toEqual({
            kind: 'ok',
            value: { switchOn: true, caps, views: [{ id: 'r1', arm: { at: 3 }, entry }, { id: 'r2', arm: null, entry: 'opaque' }, { id: 'r3', arm: null, entry: null }] },
        })
    })

    test('an ok reply with a shape the page cannot read is refused as other', async () => {
        const pending = schedClaim('page-1', 'r1', 'S', 1, 'H')
        answerLast('claim', { ok: true })
        await expect(pending).resolves.toEqual({ kind: 'refused', code: 'other' })
    })
})
