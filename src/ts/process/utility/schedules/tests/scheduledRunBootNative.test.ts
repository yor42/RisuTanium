// @vitest-environment happy-dom

/**
 * The boot start on Android: the host probe selects the port, and with the host open the boot runs in a fixed order and the runner
 * starts only from the boot's own call. REAL: the boot module, both claim ports, the claim registry, the lifecycle hub, the probe
 * and the bridge wrappers over a host fake that answers with the host encoder's reply shapes. MOCKED: the byte store (a memory
 * store), the transport kind and the runner module (a spy). The mutants "open on any non-dormant code", "unknown selects the
 * state-file port", "no re-probe", "the hub or intake started while dormant", "the runner started before the intake pass settled"
 * and "the boot gate removed" turn these red. The intake's own wiring line is the later intake stage's.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
import { resetSchedProbeForTests } from 'src/ts/android/schedHost'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

const runner = vi.hoisted(() => ({
    created: vi.fn(),
    started: vi.fn(async () => { }),
    triggered: vi.fn(async () => { }),
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), transportKind: () => 'android' }))
// The boot's own wiring statement registers the real intake's entry; here that entry delegates to a hook each test scripts.
const intake = vi.hoisted(() => ({ run: vi.fn(async (_trigger: string) => { }) }))
vi.mock('../scheduleIntake', () => ({ startScheduleIntake: (trigger: string) => intake.run(trigger) }))
// The content reconcile's wiring is not under test here: the boot's order and gate are, with the sync start each test registers.
vi.mock('../scheduleNativeSync', () => ({ startNativeSync: async () => ({ stop: () => { } }) }))
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))

import { activeClaimPort, registerNativeSync, resetScheduledRunBootForTests, scheduledRunsAtBoot, startScheduledRunsIfOn } from '../scheduledRunBoot'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { registerIntake, resetHostLifecycleForTests } from '../scheduleHostLifecycle'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20 }
const NATIVE_METHODS = ['incarnation', 'registerPage', 'claim', 'noteAttempt', 'claimState', 'settle', 'recordOutcome', 'snapshot', 'listOutcomes', 'ack', 'resolveAbandoned']

let fake: HostChannelFake
let handlers: Record<string, (args: unknown[]) => Record<string, unknown>>
let calls: string[]
let store: MemoryByteStore
let syncCode: string

const flush = async (times = 40): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await Promise.resolve()
    }
}
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify(value)))
const nativeCalls = () => calls.filter((method) => NATIVE_METHODS.includes(method))

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    runner.created.mockReset()
    runner.started.mockClear()
    runner.triggered.mockClear()
    intake.run.mockReset()
    intake.run.mockImplementation(async () => { })
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
    resetSchedProbeForTests()
    resetHostLifecycleForTests()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    calls = []
    syncCode = 'bad-patch'
    handlers = {
        incarnation: () => ({ ok: true, incarnation: 'c'.repeat(32) }),
        registerPage: () => ({ ok: true }),
        resolveAbandoned: () => ({ ok: true, rows: [] }),
        snapshot: () => ({ ok: true, switchOn: true, caps: CAPS, views: [] }),
        sync: () => ({ ok: false, code: syncCode }),
    }
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
        if (sent.bridge !== 'sched') {
            return
        }
        calls.push(sent.method)
        if (sent.id === undefined) {
            return
        }
        const handler = handlers[sent.method]
        const reply = handler === undefined ? { ok: false, code: 'other' } : handler(sent.args)
        queueMicrotask(() => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply })))
    })
})

afterEach(() => {
    resetHostLifecycleForTests()
    resetSchedProbeForTests()
    registerNativeSync(null)
    registerIntake(null)
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('A1-T9 the probe selects the port', () => {
    test('an open host selects the native port, registers the page and starts the runner on the host switch', async () => {
        await scheduledRunsAtBoot()
        expect(activeClaimPort()?.kind).toBe('native')
        expect(calls.filter((method) => method === 'sync')).toHaveLength(1)
        expect(calls).toContain('registerPage')
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('a dormant host selects the state-file port and sends nothing but the probe', async () => {
        syncCode = 'dormant'
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        expect(activeClaimPort()?.kind).toBe('state-file')
        expect(calls).toEqual(['sync'])
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('no channel selects the state-file port', async () => {
        delete window.__risuTaniumHost
        connectHostBridge()
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        expect(activeClaimPort()?.kind).toBe('state-file')
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('an unknown answer selects no port and starts no runner', async () => {
        syncCode = 'other'
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        expect(activeClaimPort()).toBeNull()
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()
        expect(nativeCalls()).toEqual([])
    })

    test('a host that does not give its incarnation, or refuses the page, starts nothing', async () => {
        handlers.registerPage = () => ({ ok: false, code: 'other' })
        await scheduledRunsAtBoot()
        expect(activeClaimPort()).toBeNull()
        expect(runner.created).not.toHaveBeenCalled()
    })
})

describe('A1-T12 and A1-T13 an unknown answer', () => {
    test('a later open re-probe continues the boot on the native port', async () => {
        vi.useFakeTimers()
        syncCode = 'other'
        await scheduledRunsAtBoot()
        expect(activeClaimPort()).toBeNull()
        syncCode = 'bad-patch'
        await vi.advanceTimersByTimeAsync(2_000)
        await vi.advanceTimersByTimeAsync(0)
        expect(activeClaimPort()?.kind).toBe('native')
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('a later dormant re-probe continues the boot on the state-file port', async () => {
        vi.useFakeTimers()
        syncCode = 'other'
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        syncCode = 'dormant'
        await vi.advanceTimersByTimeAsync(2_000)
        await vi.advanceTimersByTimeAsync(0)
        expect(activeClaimPort()?.kind).toBe('state-file')
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('six unknown answers give up once: no claim on any port, no runner', async () => {
        vi.useFakeTimers()
        const events: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => { events.push(event) })
        syncCode = 'timeout-like'
        put({ v: 1, runs: { on: true }, arms: { r1: { hv: 1, hash: 'H', at: 1 } } })
        await scheduledRunsAtBoot()
        for (const wait of [2_000, 8_000, 30_000, 120_000, 600_000]) {
            await vi.advanceTimersByTimeAsync(wait)
        }
        await vi.advanceTimersByTimeAsync(3_600_000)
        expect(calls.filter((method) => method === 'sync')).toHaveLength(6)
        expect(events.filter((event) => event.kind === 'probe-gave-up')).toHaveLength(1)
        expect(events.filter((event) => event.kind === 'probe-unknown')).toHaveLength(6)
        expect(nativeCalls()).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
        expect(store.writes).toEqual([])
    })
})

describe('A1-T14 dormancy end to end', () => {
    test('with a dormant probe the boot makes no host call but the probe, starts no hub and runs no intake', async () => {
        syncCode = 'dormant'
        const intake = vi.fn(async () => null)
        const nativeSync = vi.fn(async () => { })
        registerIntake(intake)
        registerNativeSync(nativeSync)
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        document.dispatchEvent(new Event('visibilitychange'))
        await flush()
        expect(calls).toEqual(['sync'])
        expect(intake).not.toHaveBeenCalled()
        expect(nativeSync).not.toHaveBeenCalled()
    })
})

describe('A1-T34 the boot order and the boot gate', () => {
    test('the order is registration, abandoned sweep, boot sync, intake, then the runner', async () => {
        const order: string[] = []
        registerNativeSync(async () => { order.push('sync') })
        intake.run.mockImplementation(async (trigger) => { order.push(`intake:${trigger}`) })
        runner.created.mockImplementation(() => { order.push('runner') })
        handlers.registerPage = () => { order.push('registerPage'); return { ok: true } }
        handlers.resolveAbandoned = () => { order.push('resolveAbandoned'); return { ok: true, rows: [] } }
        await scheduledRunsAtBoot()
        expect(order).toEqual(['registerPage', 'resolveAbandoned', 'sync', 'intake:boot', 'runner'])
    })

    test('a start asked while the first intake pass is held answers false; the boot call then starts the runner', async () => {
        let release = (): void => { }
        intake.run.mockImplementation(() => new Promise<void>((resolve) => { release = resolve }))
        const booting = scheduledRunsAtBoot()
        await flush(200)
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()
        release()
        await booting
        expect(runner.created).toHaveBeenCalledTimes(1)
        expect(runner.started).toHaveBeenCalledTimes(1)
    })

    test('the boot waits for the boot sync, whatever it answers', async () => {
        let release = (): void => { }
        registerNativeSync(() => new Promise<void>((resolve) => { release = resolve }))
        const booting = scheduledRunsAtBoot()
        await flush(200)
        expect(runner.created).not.toHaveBeenCalled()
        release()
        await booting
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('a rejecting intake counts as settled and the runner still starts', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        intake.run.mockImplementation(async () => { throw new Error('intake failed') })
        await scheduledRunsAtBoot()
        expect(runner.created).toHaveBeenCalledTimes(1)
    })
})
