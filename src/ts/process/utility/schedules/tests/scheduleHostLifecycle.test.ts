// @vitest-environment happy-dom

/**
 * The host lifecycle hub: it pushes the busy set, re-arms on hide, runs the intake on visible and is inactive unless the host
 * probe answered `open`. REAL: the hub, the probe and the bridge wrappers over a host fake that answers with the host encoder's
 * reply shapes, and the Utility run registry. The mutants "rearmNow removed from the hide", "the busy set is not pushed on a run
 * start" and "the hub acts while the probe is dormant" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
import { nativeSyncState, resetSchedProbeForTests } from 'src/ts/android/schedHost'
import { startUtilityRun } from '../../utilityRuns.svelte'
import {
    onHostHidden, onHostVisible, registerIntake, resetHostLifecycleForTests, runIntake, runIntakeForCount, startHostLifecycle,
} from '../scheduleHostLifecycle'

let fake: HostChannelFake
let syncCode: string

const posted = (method: string) => fake.postedTo('sched', method)
const setVisibility = (state: 'visible' | 'hidden'): void => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
}
const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    syncCode = 'bad-patch'
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, id?: number }
        if (sent.bridge === 'sched' && sent.method === 'sync' && sent.id !== undefined) {
            queueMicrotask(() => fake.deliver(JSON.stringify({ id: sent.id, method: 'sched.sync', ok: false, code: syncCode })))
        }
    })
    resetSchedProbeForTests()
    resetHostLifecycleForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    resetHostLifecycleForTests()
    resetSchedProbeForTests()
    setVisibility('visible')
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('A1-T17 the hub with the probe open', () => {
    beforeEach(async () => {
        await expect(nativeSyncState()).resolves.toBe('open')
    })

    test('starting pushes the busy set, a run start and end push it again', async () => {
        startHostLifecycle()
        expect(posted('busy').map((message) => message.args)).toEqual([['[]']])
        const run = startUtilityRun('c1')!
        await settle()
        expect(posted('busy').at(-1)?.args).toEqual(['["c1"]'])
        run.end()
        await settle()
        expect(posted('busy').at(-1)?.args).toEqual(['[]'])
        expect(posted('busy')).toHaveLength(3)
    })

    test('hide runs the hidden subscribers and then asks the host to re-arm', () => {
        const order: string[] = []
        startHostLifecycle()
        onHostHidden(() => { order.push('subscriber') })
        fake.channel.postMessage.mockImplementation((message: string) => {
            const sent = JSON.parse(message) as { method: string }
            if (sent.method === 'rearm') {
                order.push('rearm')
            }
        })
        setVisibility('hidden')
        expect(order).toEqual(['subscriber', 'rearm'])
    })

    test('a throwing hidden subscriber does not stop the re-arm or the next subscriber', () => {
        startHostLifecycle()
        const later = vi.fn()
        onHostHidden(() => { throw new Error('boom') })
        onHostHidden(later)
        setVisibility('hidden')
        expect(later).toHaveBeenCalledTimes(1)
        expect(posted('rearm')).toHaveLength(1)
    })

    test('visible runs the visible subscribers and then the intake with the visible trigger', async () => {
        const order: string[] = []
        const intake = vi.fn(async (trigger: string) => { order.push(`intake:${trigger}`); return null })
        registerIntake(intake)
        startHostLifecycle()
        onHostVisible(() => { order.push('subscriber') })
        setVisibility('hidden')
        setVisibility('visible')
        await settle()
        expect(order).toEqual(['subscriber', 'intake:visible'])
    })

    test('starting twice listens once', () => {
        startHostLifecycle()
        startHostLifecycle()
        setVisibility('hidden')
        expect(posted('rearm')).toHaveLength(1)
    })

    test('runIntake settles at once with nothing registered, and a rejecting intake counts as settled', async () => {
        await expect(runIntake('boot')).resolves.toBeUndefined()
        registerIntake(async () => { throw new Error('intake failed') })
        await expect(runIntake('boot')).resolves.toBeUndefined()
        expect(console.error).toHaveBeenCalled()
    })

    test('runIntake waits for the intake pass to end', async () => {
        let release = (): void => { }
        registerIntake(() => new Promise<null>((resolve) => { release = () => resolve(null) }))
        let done = false
        const pending = runIntake('boot').then(() => { done = true })
        await settle()
        expect(done).toBe(false)
        release()
        await pending
        expect(done).toBe(true)
    })
})

describe('T-B6 runIntakeForCount', () => {
    test('answers unregistered with no intake', async () => {
        await expect(runIntakeForCount('export')).resolves.toBe('unregistered')
    })

    test('a rejecting intake answers null and is logged, never a count', async () => {
        registerIntake(async () => { throw new Error('intake failed') })
        await expect(runIntakeForCount('export')).resolves.toBeNull()
        expect(console.error).toHaveBeenCalled()
    })

    test('passes the trigger through and answers the count the intake settled with', async () => {
        const intake = vi.fn(async (_trigger: string) => ({ held: 2, deferred: 1, unreadable: 3 }))
        registerIntake(intake)
        await expect(runIntakeForCount('export')).resolves.toEqual({ held: 2, deferred: 1, unreadable: 3 })
        expect(intake).toHaveBeenCalledWith('export')
    })

    test('an intake that settled with no count answers null', async () => {
        registerIntake(async () => null)
        await expect(runIntakeForCount('export')).resolves.toBeNull()
    })
})

describe('A1-T17 the hub with a probe that is not open', () => {
    test.each(['dormant', 'other'])('a %s probe sends and runs nothing', async (code) => {
        syncCode = code
        await nativeSyncState()
        const intake = vi.fn(async () => null)
        const hidden = vi.fn()
        registerIntake(intake)
        startHostLifecycle()
        onHostHidden(hidden)
        const run = startUtilityRun('c1')!
        await settle()
        setVisibility('hidden')
        setVisibility('visible')
        await settle()
        run.end()
        await settle()
        expect(posted('busy')).toEqual([])
        expect(posted('rearm')).toEqual([])
        expect(hidden).not.toHaveBeenCalled()
        expect(intake).not.toHaveBeenCalled()
    })
})
