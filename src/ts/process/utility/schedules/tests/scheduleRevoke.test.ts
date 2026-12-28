/**
 * The revocation channel (A2-T16, T17, T27 epoch bookkeeping, T31's channel rule). REAL: the revoke module, its writer chain,
 * the event door. FAKED: the host's `sync` and the probe state. The mutants "the four unreadable-store codes refuse", "a null is
 * sent before the probe answered", "a content patch carries a null", "the chain reorders", "the epoch is not bumped at end" and
 * "lastSent starts empty" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SchedSyncPatch, SchedSyncResult } from 'src/ts/android/schedHost'

const host = vi.hoisted(() => ({
    state: 'open' as 'open' | 'dormant' | 'unavailable' | 'unknown' | 'pending',
    resolved: 'open' as 'open' | 'dormant' | 'unavailable' | 'unknown',
    sync: undefined as unknown as (patch: unknown) => Promise<unknown>,
}))

vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => host.state,
    nativeSyncState: async () => host.resolved,
    syncScheduledRuns: (patch: unknown) => host.sync(patch),
}))

import {
    UNKNOWN, beginCommand, capsAreSent, commandEpoch, markMayHold, recordContentSent, registerReconcile, resetScheduleRevokeForTests, revoke,
    seedUnknownOnce, sendContent, sentIds, sentSwitchOn, sentToken,
} from '../scheduleRevoke'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }
const sent: SchedSyncPatch[] = []
let answer: SchedSyncResult
let events: ScheduleRunEvent[]

beforeEach(() => {
    resetScheduleRevokeForTests()
    resetScheduleRunEventsForTests()
    events = []
    onScheduleRunEvent((event) => { events.push(event) })
    sent.length = 0
    host.state = 'open'
    host.resolved = 'open'
    answer = { ok: true, gen: 1 }
    host.sync = async (patch) => {
        sent.push(patch as SchedSyncPatch)
        return answer
    }
})

afterEach(() => {
    resetScheduleRevokeForTests()
})

describe('A2-T17 revocation results and the softlock rule', () => {
    test('an accepted write passes and the nulled ids leave lastSent', async () => {
        seedUnknownOnce(['A', 'B'])
        const result = await revoke({ nulls: ['A'] }, 'command')
        expect(result).toEqual({ ok: true, sent: true })
        expect(sent).toEqual([{ entries: { A: null } }])
        expect(sentIds()).toEqual(['B'])
    })

    test.each(['due-newer', 'due-mismatched', 'install-lost', 'due-unreadable'])('the code %s passes (the host fires nothing in it)', async (code) => {
        answer = { ok: false, code }
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: true, sent: true })
    })

    test.each(['io', 'timeout', 'lost', 'send', 'other', 'too-large', 'unavailable', 'dormant', 'bad-patch'])('the code %s refuses in the open state and keeps lastSent', async (code) => {
        seedUnknownOnce(['A'])
        answer = { ok: false, code }
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: false, code })
        expect(sentIds()).toEqual(['A'])
    })

    test('a refusal is a typed event naming the code and the first id', async () => {
        answer = { ok: false, code: 'io' }
        await revoke({ nulls: ['A', 'B'] }, 'command')
        expect(events).toEqual([{ kind: 'sync-refused', code: 'io', id: 'A', channel: 'revoke' }])
    })

    test.each(['dormant', 'unavailable'] as const)('the %s state passes with no call', async (state) => {
        host.state = state
        expect(await revoke({ nulls: ['A'], switchOn: false }, 'command')).toEqual({ ok: true, sent: false })
        expect(sent).toEqual([])
    })

    test('the unknown state sends, and passes on an accepted write, a dormant answer or one of the four codes', async () => {
        host.state = 'unknown'
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: true, sent: true })
        answer = { ok: false, code: 'dormant' }
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: true, sent: true })
        answer = { ok: false, code: 'io' }
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: false, code: 'io' })
        expect(sent).toHaveLength(3)
    })

    test('the pending state waits for the first probe answer, then follows it', async () => {
        host.state = 'pending'
        host.resolved = 'dormant'
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: true, sent: false })
        expect(sent).toEqual([])
        host.resolved = 'open'
        expect(await revoke({ nulls: ['A'] }, 'command')).toEqual({ ok: true, sent: true })
    })

    test('an empty revocation sends nothing', async () => {
        expect(await revoke({ nulls: [] }, 'command')).toEqual({ ok: true, sent: false })
        expect(sent).toEqual([])
    })
})

describe('A2-T16 a revocation carries only its own members', () => {
    test('a delete is exactly {entries:{A:null}}; switch off, caps and cancel are their own members', async () => {
        await revoke({ nulls: ['A'] }, 'command')
        await revoke({ switchOn: false }, 'command')
        await revoke({ caps: CAPS }, 'command')
        await revoke({ cancel: ['A'] }, 'command')
        expect(sent).toEqual([{ entries: { A: null } }, { switch: { on: false } }, { caps: CAPS }, { cancel: ['A'] }])
        expect(sentSwitchOn()).toBe(false)
        expect(capsAreSent(CAPS)).toBe(true)
    })
})

describe('the writer chain and the content channel', () => {
    test('patches reach the host in the order they were decided, one at a time', async () => {
        const order: string[] = []
        let release: () => void = () => { }
        host.sync = async (patch) => {
            const key = Object.keys((patch as SchedSyncPatch).entries ?? { cancel: 0 })[0]
            order.push(`start ${key}`)
            if (key === 'A') {
                await new Promise<void>((resolve) => { release = resolve })
            }
            order.push(`end ${key}`)
            return { ok: true, gen: 1 }
        }
        const first = sendContent({ entries: { A: { v: 1 } } })
        const second = revoke({ nulls: ['B'] }, 'command')
        await Promise.resolve()
        expect(order).toEqual(['start A'])
        release()
        await Promise.all([first, second])
        expect(order).toEqual(['start A', 'end A', 'start B', 'end B'])
    })

    test('a changed late start counts as not sent', async () => {
        recordContentSent({ caps: CAPS }, new Map())
        expect([capsAreSent(CAPS), capsAreSent({ ...CAPS, lateMinutes: 0 })]).toEqual([true, false])
    })

    test('a content patch carries entries, the switch on and the limits, and never a null', async () => {
        await sendContent({ entries: { A: { v: 1 } }, switchOn: true, caps: CAPS })
        expect(sent).toEqual([{ entries: { A: { v: 1 } }, switch: { on: true }, caps: CAPS }])
        expect(JSON.stringify(sent)).not.toContain('null')
    })

    test('a content patch whose check fails when it reaches the front of the chain is not sent; a revocation behind it still is', async () => {
        let release: () => void = () => { }
        host.sync = async (patch) => {
            sent.push(patch as SchedSyncPatch)
            if (sent.length === 1) {
                await new Promise<void>((resolve) => { release = resolve })
            }
            return { ok: true, gen: sent.length }
        }
        let allowed = true
        const first = revoke({ nulls: ['B'] }, 'command')
        const content = sendContent({ entries: { A: { v: 1 } } }, () => allowed)
        const last = revoke({ nulls: ['C'] }, 'command')
        await Promise.resolve()
        allowed = false
        release()
        await Promise.all([first, content, last])

        expect(await content).toEqual({ ok: false, code: 'gated' })
        expect(sent).toEqual([{ entries: { B: null } }, { entries: { C: null } }])
    })

    test('a throwing host call is the answer other, never a rejection', async () => {
        host.sync = async () => { throw new Error('boom') }
        expect(await sendContent({ switchOn: true })).toEqual({ ok: false, code: 'other' })
    })
})

describe('lastSent and its boot state', () => {
    test('the boot seeds every known id with a token no entry carries, once per page life', () => {
        seedUnknownOnce(['A', 'B'])
        seedUnknownOnce(['C'])
        expect(sentIds()).toEqual(['A', 'B'])
        expect(sentToken('A')).toBe(UNKNOWN)
        expect(sentToken('A')).not.toBe('f'.repeat(64))
    })

    test('an accepted content patch records tokens, the switch and the limits', () => {
        recordContentSent({ switchOn: true, caps: CAPS }, new Map([['A', 'tok']]))
        expect(sentToken('A')).toBe('tok')
        expect(sentSwitchOn()).toBe(true)
        expect(capsAreSent(CAPS)).toBe(true)
        expect(capsAreSent({ ...CAPS, minutes: 6 })).toBe(false)
    })

    test('an id learned outside a round is marked as possibly held', () => {
        markMayHold('S')
        expect(sentToken('S')).toBe(UNKNOWN)
    })
})

describe('A2-T27 the command epoch', () => {
    test('begin bumps the epoch and opens; end bumps it again, closes once and asks for a round', () => {
        const requested: string[] = []
        registerReconcile((trigger) => { requested.push(trigger) })
        const command = beginCommand()
        expect(commandEpoch()).toEqual({ epoch: 1, open: 1 })
        command.end()
        command.end()
        expect(commandEpoch()).toEqual({ epoch: 2, open: 0 })
        expect(requested).toEqual(['command'])
    })

    test('a failing request of a round does not break end()', () => {
        registerReconcile(() => { throw new Error('boom') })
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        beginCommand().end()
        expect(commandEpoch().open).toBe(0)
        error.mockRestore()
    })
})
