// @vitest-environment happy-dom

/**
 * The production boot with the probe scripted open, end to end through the S3w wiring (A2-T33, A2-T38 guard sub-row). REAL: the
 * boot module, the probe and bridge wrappers over a host fake that answers with the host encoder's reply shapes, both claim
 * ports, the lifecycle hub, `startNativeSync`, the reconcile, the revocation channel and the state-file reads over a memory byte
 * store. MOCKED: the intake (a recorder that stands for its first pass), the preparer module, the runner module (a spy) and the
 * stores the commands read. The mutants "the runner is created before the boot reconcile answered", "the boot reconcile is not
 * registered", "the intake runs before the boot reconcile" and "a refused boot sync starts the runner from the boot" turn these red.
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
const order = vi.hoisted(() => ({ log: [] as string[] }))
const intake = vi.hoisted(() => ({ run: vi.fn(async (_trigger: string) => { }) }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), transportKind: () => 'android' }))
vi.mock('../scheduleIntake', () => ({
    startScheduleIntake: (trigger: string) => intake.run(trigger),
    onIntakeSettled: () => () => { },
    onStaleScheduleIds: () => () => { },
}))
vi.mock('../schedulePrepare', () => ({ prepareDueEntry: async () => ({ ok: false, reason: 'unarmed' }) }))
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        order.log.push('runner-created')
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    getSaveMarkCount: vi.fn(() => 0),
}))

import { activeClaimPort, registerNativeSync, resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { registerIntake, resetHostLifecycleForTests } from '../scheduleHostLifecycle'
import { resetNativeSyncForTests } from '../scheduleNativeSync'
import { resetScheduleRevokeForTests } from '../scheduleRevoke'
import { resetScheduleRunEventsForTests } from '../scheduleRunEvents'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

let fake: HostChannelFake
let store: MemoryByteStore
let nativeSwitch: boolean
let contentSyncs: Record<string, unknown>[]
let holdContent: { on: boolean, release: Array<() => void> }
let contentAnswers: Array<Record<string, unknown>>

const settle = async (times = 80): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: { on: true } })))
    runner.created.mockReset()
    runner.started.mockClear()
    runner.triggered.mockClear()
    intake.run.mockReset()
    intake.run.mockImplementation(async () => { order.log.push('intake') })
    order.log.length = 0
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
    resetSchedProbeForTests()
    resetHostLifecycleForTests()
    resetScheduleRevokeForTests()
    nativeSwitch = false
    contentSyncs = []
    holdContent = { on: false, release: [] }
    contentAnswers = []
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    const handlers: Record<string, (args: unknown[]) => Record<string, unknown>> = {
        incarnation: () => ({ ok: true, incarnation: 'c'.repeat(32) }),
        registerPage: () => ({ ok: true }),
        resolveAbandoned: () => ({ ok: true, rows: [] }),
        snapshot: () => ({ ok: true, switchOn: nativeSwitch, caps: CAPS, views: [] }),
        sync: (args) => {
            if (args[0] === 'probe') {
                return { ok: false, code: 'bad-patch' }
            }
            const patch = JSON.parse(String(args[0])) as Record<string, unknown>
            order.log.push('sync-content')
            contentSyncs.push(patch)
            const scripted = contentAnswers.shift()
            if (scripted !== undefined) {
                return scripted
            }
            if ((patch.switch as { on?: boolean } | undefined)?.on !== undefined) {
                nativeSwitch = (patch.switch as { on: boolean }).on
            }
            return { ok: true, gen: contentSyncs.length }
        },
    }
    fake.channel.postMessage.mockImplementation((message: string) => {
        const sent = JSON.parse(message) as { bridge: string, method: string, args: unknown[], id?: number }
        if (sent.bridge !== 'sched' || sent.id === undefined) {
            return
        }
        const handler = handlers[sent.method]
        const reply = handler === undefined ? { ok: false, code: 'other' } : handler(sent.args)
        const deliver = (): void => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply }))
        if (sent.method === 'sync' && sent.args[0] !== 'probe' && holdContent.on) {
            holdContent.release.push(deliver)
            return
        }
        queueMicrotask(deliver)
    })
})

afterEach(() => {
    resetNativeSyncForTests()
    resetHostLifecycleForTests()
    resetSchedProbeForTests()
    registerNativeSync(null)
    registerIntake(null)
    vi.useRealTimers()
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('A2-T33 the boot order through the real wiring', () => {
    test('the boot reconcile sends first; the intake runs after it answered; the runner is created last', async () => {
        holdContent.on = true
        const booting = scheduledRunsAtBoot()
        await vi.waitFor(() => expect(holdContent.release).toHaveLength(1))
        await settle()

        expect(order.log).toEqual(['sync-content'])
        expect(runner.created).not.toHaveBeenCalled()
        expect(intake.run).not.toHaveBeenCalled()

        holdContent.on = false
        holdContent.release.shift()?.()
        await booting

        expect(order.log).toEqual(['sync-content', 'intake', 'runner-created'])
        expect(intake.run).toHaveBeenCalledWith('boot')
        expect(contentSyncs).toEqual([{ switch: { on: true }, caps: CAPS }])
        expect(activeClaimPort()?.kind).toBe('native')
        expect(runner.created).toHaveBeenCalledTimes(1)
        expect(runner.started).toHaveBeenCalledTimes(1)
    })
})

describe('A2-T38 guard: the open host with its own switch off', () => {
    test('a refused boot sync starts no runner at boot; the backoff round sends the switch and its Gen starts the runner', async () => {
        vi.useFakeTimers()
        contentAnswers.push({ ok: false, code: 'io' })

        await scheduledRunsAtBoot()

        expect(contentSyncs).toHaveLength(1)
        expect(nativeSwitch).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(30_000)
        await vi.advanceTimersByTimeAsync(0)

        expect(contentSyncs).toHaveLength(2)
        expect(contentSyncs[1]).toMatchObject({ switch: { on: true } })
        expect(nativeSwitch).toBe(true)
        expect(runner.created).toHaveBeenCalledTimes(1)
    })
})
