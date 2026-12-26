/**
 * The page side of the reminder channel: what a reply of the host's encoder reads as, and the answers without one. REAL: the
 * channel bridge. FAKE: the host behind it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHostChannelFake, type HostChannelFake } from './hostChannelFake'
import { ackRemindNative, askRemindPermission, clearRemindNative, syncRemindNative, type RemindSyncPayload } from './remindHost'

const PAYLOAD: RemindSyncPayload = { v: 1, notify: true, title: 't', items: [] }

let fake: HostChannelFake

function answerWith(body: Record<string, unknown>): void {
    fake.channel.postMessage.mockImplementation((raw: string) => {
        const message = JSON.parse(raw) as { bridge: string, method: string, id?: number }
        if (message.bridge === 'remind' && message.id !== undefined) {
            queueMicrotask(() => fake.deliver(JSON.stringify({ id: message.id, method: `remind.${message.method}`, ...body })))
        }
    })
}

beforeEach(() => {
    fake = createHostChannelFake()
    vi.stubGlobal('window', { __risuTaniumHost: fake.channel })
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('the replies of the host', () => {
    test('a good sync reads its keys, its outcomes with and without a reason, and whether posting is allowed', async () => {
        answerWith({
            ok: true, pending: ['a'], allowed: false,
            outcomes: [{ key: 'b', state: 'notified', at: 1, slotAt: 2 }, { key: 'c', state: 'missed', reason: 'reminders-off', at: 3, slotAt: 4 }],
        })

        expect(await syncRemindNative(PAYLOAD)).toEqual({
            ok: true, pending: ['a'], allowed: false,
            outcomes: [{ key: 'b', state: 'notified', at: 1, slotAt: 2 }, { key: 'c', state: 'missed', reason: 'reminders-off', at: 3, slotAt: 4 }],
        })
        expect(JSON.parse((fake.postedTo('remind', 'sync')[0].args as string[])[0])).toEqual(PAYLOAD)
    })

    test('a refusal keeps the host code, and a reply of another shape is not a success', async () => {
        answerWith({ ok: false, code: 'newer' })
        expect(await syncRemindNative(PAYLOAD)).toEqual({ ok: false, code: 'newer' })
        expect(await ackRemindNative(['a'])).toEqual({ ok: false, code: 'newer' })
        expect(await clearRemindNative()).toEqual({ ok: false, detail: 'device-reminders-newer' })
        answerWith({ ok: true, pending: 'a', outcomes: [], allowed: true })
        expect(await syncRemindNative(PAYLOAD)).toEqual({ ok: false, code: 'other' })
    })

    test('without the channel a sync is not a success, a clear has nothing to clear and nothing is asked', async () => {
        vi.stubGlobal('window', {})

        expect(await syncRemindNative(PAYLOAD)).toEqual({ ok: false, code: 'none' })
        expect(await clearRemindNative()).toEqual({ ok: true })
        expect(askRemindPermission()).toBe(false)
    })

    test('the question goes out without an id', () => {
        expect(askRemindPermission()).toBe(true)
        expect(fake.postedTo('remind', 'askPermission')).toEqual([{ bridge: 'remind', method: 'askPermission', args: [] }])
    })
})
