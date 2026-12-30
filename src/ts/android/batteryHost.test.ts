/**
 * The page side of the battery channel: what the host's replies read as, and the answers without one. REAL: the channel bridge.
 * FAKE: the host behind it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BATTERY_HOST_TIMEOUT_MS, openBatterySettings, readBatteryExempt } from './batteryHost'
import { createHostChannelFake, type HostChannelFake } from './hostChannelFake'

let fake: HostChannelFake

function answerWith(body: Record<string, unknown>, method = 'battery.state'): void {
    fake.channel.postMessage.mockImplementation((raw: string) => {
        const message = JSON.parse(raw) as { bridge: string, id?: number }
        if (message.bridge === 'battery' && message.id !== undefined) {
            queueMicrotask(() => fake.deliver(JSON.stringify({ id: message.id, method, ...body })))
        }
    })
}

beforeEach(() => {
    fake = createHostChannelFake()
    vi.stubGlobal('window', { __risuTaniumHost: fake.channel })
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('the battery state', () => {
    test('reads the value of a good reply', async () => {
        answerWith({ ok: true, exempt: false })
        expect(await readBatteryExempt()).toBe(false)
        answerWith({ ok: true, exempt: true })
        expect(await readBatteryExempt()).toBe(true)
        expect(fake.postedTo('battery', 'state')[0].args).toEqual([])
    })

    test('is unknown for a refusal and for a reply of another shape', async () => {
        for (const body of [{ ok: false }, { ok: false, exempt: false }, { ok: true }, { ok: true, exempt: 'false' }]) {
            answerWith(body)
            expect(await readBatteryExempt()).toBeNull()
        }
    })

    test('is unknown when the host never answers', async () => {
        vi.useFakeTimers()
        const read = readBatteryExempt()
        await vi.advanceTimersByTimeAsync(BATTERY_HOST_TIMEOUT_MS)
        expect(await read).toBeNull()
    })

    test('is unknown without the channel and when the send throws', async () => {
        fake.channel.postMessage.mockImplementation(() => { throw new Error('gone') })
        expect(await readBatteryExempt()).toBeNull()
        vi.stubGlobal('window', {})
        expect(await readBatteryExempt()).toBeNull()
    })
})

describe('opening the app settings', () => {
    test('posts the command without an id', () => {
        expect(openBatterySettings()).toBe(true)
        expect(fake.postedTo('battery', 'openSettings')).toEqual([{ bridge: 'battery', method: 'openSettings', args: [] }])
    })

    test('is false without the channel', () => {
        vi.stubGlobal('window', {})
        expect(openBatterySettings()).toBe(false)
    })
})
