// @vitest-environment happy-dom

/**
 * The page side of the scheduled-run channel against a fake channel; a passing test says nothing about the native bridge.
 * The mutants "no channel answers not ok", "a timeout answers ok", "a refusal answers ok" and "a refusal code is echoed
 * unchecked" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHostChannelFake, type HostChannelFake } from './hostChannelFake'
import { connectHostBridge } from './hostBridge'
import {
    SCHED_HOST_TIMEOUT_MS,
    clearScheduledRunsNative,
    rearmNow,
    registerPageInstance,
    schedIncarnation,
    schedResolveByYou,
    setBusyConversations,
    syncScheduledRuns,
} from './schedHost'

let fake: HostChannelFake

/** The host answers the one pending request of `method` with `reply` members, carrying its id and `sched.<method>`. */
function answer(method: string, reply: Record<string, unknown>): void {
    const sent = fake.postedTo('sched', method)
    const id = sent[sent.length - 1].id
    fake.deliver(JSON.stringify({ id, method: `sched.${method}`, ...reply }))
}

beforeEach(() => {
    vi.useFakeTimers()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
})

afterEach(() => {
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('clearScheduledRunsNative', () => {
    test('MS8 it sends clear with an id and answers ok when the host does', async () => {
        const pending = clearScheduledRunsNative()
        const sent = fake.postedTo('sched', 'clear')
        expect(sent).toHaveLength(1)
        expect(sent[0].args).toEqual([])
        expect(typeof sent[0].id).toBe('number')

        answer('clear', { ok: true })

        await expect(pending).resolves.toEqual({ ok: true })
    })

    test('MC-13602 without a channel it answers ok and sends nothing', async () => {
        delete window.__risuTaniumHost
        connectHostBridge()

        await expect(clearScheduledRunsNative()).resolves.toEqual({ ok: true })
    })

    test('MS8 a refusal answers not ok with the host code', async () => {
        const pending = clearScheduledRunsNative()

        answer('clear', { ok: false, code: 'io' })

        await expect(pending).resolves.toEqual({ ok: false, detail: 'device-runs-io' })
    })

    test('a reply that is not ok:true is not ok, and a code that is not a short lowercase word reads as other', async () => {
        const first = clearScheduledRunsNative()
        answer('clear', { ok: 'yes' })
        await expect(first).resolves.toEqual({ ok: false, detail: 'device-runs-other' })

        const second = clearScheduledRunsNative()
        answer('clear', { ok: false, code: '<b>Secret Text</b>' })
        await expect(second).resolves.toEqual({ ok: false, detail: 'device-runs-other' })
    })

    test('MS8 no answer within the bound is device-runs-timeout and the request is forgotten', async () => {
        const pending = clearScheduledRunsNative()

        await vi.advanceTimersByTimeAsync(SCHED_HOST_TIMEOUT_MS)

        await expect(pending).resolves.toEqual({ ok: false, detail: 'device-runs-timeout' })
        // A late reply settles nothing and does not throw.
        answer('clear', { ok: true })
    })

    test('an answer just inside the bound still counts', async () => {
        const pending = clearScheduledRunsNative()
        await vi.advanceTimersByTimeAsync(SCHED_HOST_TIMEOUT_MS - 1)

        answer('clear', { ok: true })

        await expect(pending).resolves.toEqual({ ok: true })
    })

    test('a send that throws answers not ok instead of rejecting', async () => {
        fake.channel.postMessage.mockImplementation(() => {
            throw new Error('closed')
        })

        await expect(clearScheduledRunsNative()).resolves.toEqual({ ok: false, detail: 'device-runs-send' })
    })

    test('a channel released while waiting answers not ok', async () => {
        const pending = clearScheduledRunsNative()
        delete window.__risuTaniumHost
        connectHostBridge()

        await expect(pending).resolves.toEqual({ ok: false, detail: 'device-runs-lost' })
    })

    test('a reply for another method with the same id does not settle it', async () => {
        const pending = clearScheduledRunsNative()
        const id = fake.postedTo('sched', 'clear')[0].id
        fake.deliver(JSON.stringify({ id, method: 'sched.sync', ok: true }))
        await vi.advanceTimersByTimeAsync(SCHED_HOST_TIMEOUT_MS)

        await expect(pending).resolves.toEqual({ ok: false, detail: 'device-runs-timeout' })
    })
})

describe('the other accessors', () => {
    test('schedIncarnation reads 32 hex digits and nothing else', async () => {
        const good = schedIncarnation()
        answer('incarnation', { ok: true, incarnation: 'a'.repeat(32) })
        await expect(good).resolves.toBe('a'.repeat(32))

        const bad = schedIncarnation()
        answer('incarnation', { ok: true, incarnation: 'not-hex' })
        await expect(bad).resolves.toBeNull()

        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(schedIncarnation()).resolves.toBeNull()
    })

    test('syncScheduledRuns sends the patch as one JSON string and reads the generation', async () => {
        const pending = syncScheduledRuns({ switch: { on: true }, cancel: ['a'] })
        const sent = fake.postedTo('sched', 'sync')
        expect(sent[0].args).toEqual([JSON.stringify({ switch: { on: true }, cancel: ['a'] })])

        answer('sync', { ok: true, gen: 3 })

        await expect(pending).resolves.toEqual({ ok: true, gen: 3 })
    })

    test('syncScheduledRuns reports dormant, the refusal entry, a malformed ok and no channel', async () => {
        const dormant = syncScheduledRuns({})
        answer('sync', { ok: false, code: 'dormant' })
        await expect(dormant).resolves.toEqual({ ok: false, code: 'dormant' })

        const refused = syncScheduledRuns({})
        answer('sync', { ok: false, code: 'invalid-entry', entry: 'e1' })
        await expect(refused).resolves.toEqual({ ok: false, code: 'invalid-entry', entry: 'e1' })

        const malformed = syncScheduledRuns({})
        answer('sync', { ok: true })
        await expect(malformed).resolves.toEqual({ ok: false, code: 'other' })

        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(syncScheduledRuns({})).resolves.toEqual({ ok: false, code: 'unavailable' })
    })

    test('rearmNow and setBusyConversations post without an id; busy carries a JSON array string', () => {
        expect(rearmNow()).toBe(true)
        expect(setBusyConversations(['c1', 'c2'])).toBe(true)

        expect(fake.postedTo('sched', 'rearm')).toEqual([{ bridge: 'sched', method: 'rearm', args: [] }])
        expect(fake.postedTo('sched', 'busy')).toEqual([{ bridge: 'sched', method: 'busy', args: ['["c1","c2"]'] }])

        delete window.__risuTaniumHost
        connectHostBridge()
        expect(rearmNow()).toBe(false)
        expect(setBusyConversations([])).toBe(false)
    })

    test('registerPageInstance is true only on an ok reply', async () => {
        const accepted = registerPageInstance('page-1')
        expect(fake.postedTo('sched', 'registerPage')[0].args).toEqual(['page-1'])
        answer('registerPage', { ok: true })
        await expect(accepted).resolves.toBe(true)

        const refused = registerPageInstance('page-2')
        answer('registerPage', { ok: false, code: 'other' })
        await expect(refused).resolves.toBe(false)
    })
})

describe('T13 schedResolveByYou', () => {
    test('it sends the six arguments in order and reads the already flag', async () => {
        const pending = schedResolveByYou('page-1', 'r1', '2026-12-19T11:59', 1_766_145_540_000, 'missed', 'late')
        expect(fake.postedTo('sched', 'resolveByYou')[0].args).toEqual(['page-1', 'r1', '2026-12-19T11:59', 1_766_145_540_000, 'missed', 'late'])
        answer('resolveByYou', { ok: true, already: true })
        await expect(pending).resolves.toEqual({ kind: 'ok', value: { already: true } })

        const fresh = schedResolveByYou('page-1', 'r1', 's', 5, 'skipped', null)
        expect(fake.postedTo('sched', 'resolveByYou')[1].args).toEqual(['page-1', 'r1', 's', 5, 'skipped', null])
        answer('resolveByYou', { ok: true, already: false })
        await expect(fresh).resolves.toEqual({ kind: 'ok', value: { already: false } })
    })

    test('an ok reply with no boolean already is refused as other', async () => {
        for (const reply of [{ ok: true }, { ok: true, already: 'yes' }, { ok: true, already: 1 }]) {
            const pending = schedResolveByYou('page-1', 'r1', 's', 5, 'missed', null)
            answer('resolveByYou', reply)
            await expect(pending).resolves.toEqual({ kind: 'refused', code: 'other' })
        }
    })

    test('a refusal carries the host code and no channel is unavailable', async () => {
        const refused = schedResolveByYou('page-1', 'r1', 's', 5, 'missed', null)
        answer('resolveByYou', { ok: false, code: 'busy' })
        await expect(refused).resolves.toEqual({ kind: 'refused', code: 'busy' })

        delete window.__risuTaniumHost
        connectHostBridge()
        await expect(schedResolveByYou('page-1', 'r1', 's', 5, 'missed', null)).resolves.toEqual({ kind: 'unavailable' })
    })
})
