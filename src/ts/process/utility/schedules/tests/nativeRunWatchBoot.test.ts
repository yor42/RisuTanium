// @vitest-environment happy-dom

/**
 * A native run that ends while the page stays visible reaches the intake, through the production boot. REAL: the boot module, both
 * claim ports, the lifecycle hub, the watcher (started by the boot's own import), the run bookkeeping, the probe and the bridge
 * wrappers over a host fake that answers with the host encoder's reply shapes (`liveRuns` included). MOCKED: the byte store, the
 * transport kind, the runner module (a spy), the intake (a recorder whose count each test scripts), the database root and the
 * utility conversation's flags. The mutants "no trigger on a run that left the live set" and "the busy retry missing" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { connectHostBridge } from 'src/ts/android/hostBridge'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'
import { resetSchedProbeForTests } from 'src/ts/android/schedHost'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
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
const intake = vi.hoisted(() => ({ run: vi.fn(async (_trigger: string): Promise<Record<string, number> | null> => null) }))
vi.mock('../scheduleIntake', () => ({ startScheduleIntake: (trigger: string) => intake.run(trigger) }))
vi.mock('../scheduleNativeSync', () => ({ startNativeSync: async () => ({ stop: () => { } }) }))
vi.mock('../../../../stores.svelte', () => ({
    DBState: {
        db: {
            utilitySchedules: [{
                v: 1, id: 's1', action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } },
                run: { presetId: 'p1' }, text: 'hi', createdAt: 1, updatedAt: 1,
            }],
        },
    },
    selIdState: { selId: -1 },
}))
vi.mock('../../utilityConversation.svelte', () => ({ utilityConversation: { preparing: false, runId: null } }))
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))

import { registerNativeSync, resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { registerIntake, resetHostLifecycleForTests } from '../scheduleHostLifecycle'
import { resetScheduleRunEventsForTests } from '../scheduleRunEvents'
import { resetScheduleStateForTests } from '../scheduleState'
import { startUtilityRun } from '../../utilityRuns.svelte'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

let fake: HostChannelFake
let handlers: Record<string, (args: unknown[]) => Record<string, unknown>>
let liveAnswers: string[][]

const flush = async (times = 40): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await Promise.resolve()
    }
}
const triggers = (): string[] => intake.run.mock.calls.map((call) => call[0])

beforeEach(() => {
    vi.useFakeTimers()
    rig.store = createMemoryByteStore()
    rig.kind = 'tauri'
    runner.created.mockReset()
    runner.started.mockClear()
    intake.run.mockReset()
    intake.run.mockImplementation(async () => null)
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
    resetSchedProbeForTests()
    resetHostLifecycleForTests()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    liveAnswers = []
    handlers = {
        incarnation: () => ({ ok: true, incarnation: 'c'.repeat(32) }),
        registerPage: () => ({ ok: true }),
        resolveAbandoned: () => ({ ok: true, rows: [] }),
        snapshot: () => ({ ok: true, switchOn: true, caps: CAPS, views: [] }),
        sync: () => ({ ok: false, code: 'bad-patch' }),
        liveRuns: () => ({ ok: true, ids: liveAnswers.shift() ?? ['sX'] }),
    }
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
        if (sent.bridge !== 'sched' || sent.id === undefined) {
            return
        }
        const handler = handlers[sent.method]
        const reply = handler === undefined ? { ok: false, code: 'other' } : handler(sent.args)
        queueMicrotask(() => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply })))
    })
})

afterEach(async () => {
    const { resetNativeRunWatchForTests } = await import('../scheduleNativeRunWatch.svelte').catch(() => ({ resetNativeRunWatchForTests: () => { } }))
    resetNativeRunWatchForTests()
    resetHostLifecycleForTests()
    resetSchedProbeForTests()
    registerNativeSync(null)
    registerIntake(null)
    vi.doUnmock('../scheduleNativeRunWatch.svelte')
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('the watcher through the production boot', () => {
    // First in the file on purpose: the watcher module has not been loaded yet, so the doMock decides the boot's own import.
    test('a watcher that fails to load is logged and the boot goes on: the intake ran and the runner started', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })
        vi.doMock('../scheduleNativeRunWatch.svelte', () => {
            throw new Error('chunk load failed')
        })
        await scheduledRunsAtBoot()
        expect(triggers()).toEqual(['boot'])
        expect(runner.created).toHaveBeenCalledTimes(1)
        expect(logged).toHaveBeenCalled()
    })

    test('T1: the open boot, then a run that leaves the live set while the page stays visible, asks one run-ended pass', async () => {
        liveAnswers = [['s1'], []]
        await scheduledRunsAtBoot()
        expect(triggers()).toEqual(['boot'])
        await vi.advanceTimersByTimeAsync(0)
        expect(triggers()).toEqual(['boot'])
        await vi.advanceTimersByTimeAsync(2000)
        expect(triggers()).toEqual(['boot', 'run-ended'])
    })

    test('T4: a boot pass that held a reply for a busy conversation is retried when the page run ends', async () => {
        intake.run.mockImplementationOnce(async () => ({ held: 1, deferred: 0, unreadable: 0, busy: 1 }))
        await scheduledRunsAtBoot()
        expect(triggers()).toEqual(['boot'])
        const own = startUtilityRun('c1')
        expect(own).not.toBeNull()
        own?.end()
        await flush()
        expect(triggers()).toEqual(['boot', 'run-ended'])
    })
})
