// @vitest-environment happy-dom

/**
 * A1-T34, the production half: the open boot loads the intake itself, awaits that load before the first intake pass, and holds the
 * runner until that pass settles. REAL: the boot module, the claim registry, the lifecycle hub, the intake module (loaded by the
 * boot's own import), the probe and the bridge wrappers over a host fake that answers with the host encoder's reply shapes.
 * MOCKED: the byte store, the transport kind, the runner module (a spy) and the page modules the intake reads. The mutants "the
 * import-and-register line removed", "the runner started before the intake pass settled" and "the boot gate removed" turn these red.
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
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({
    addUsageTo: vi.fn(), reloadOpenConversation: vi.fn(), utilityCannotSave: () => null, utilityConversation: {},
}))
vi.mock('src/ts/storage/commitWait', () => ({ productionRunCommitDeps: vi.fn(), saveAndWait: vi.fn() }))

import { resetScheduledRunBootForTests, scheduledRunsAtBoot, startScheduledRunsIfOn } from '../scheduledRunBoot'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { registerIntake, resetHostLifecycleForTests } from '../scheduleHostLifecycle'
import { resetScheduleRunEventsForTests } from '../scheduleRunEvents'
import { resetScheduleStateForTests } from '../scheduleState'

const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 20, lateMinutes: 15 }

let fake: HostChannelFake
let handlers: Record<string, (args: unknown[]) => Record<string, unknown>>
let calls: string[]
let heldList: { release: () => void } | null

const flush = async (times = 40): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await Promise.resolve()
    }
}

beforeEach(() => {
    rig.store = createMemoryByteStore()
    rig.kind = 'tauri'
    runner.created.mockReset()
    runner.started.mockClear()
    runner.triggered.mockClear()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
    resetSchedProbeForTests()
    resetHostLifecycleForTests()
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    calls = []
    heldList = null
    handlers = {
        incarnation: () => ({ ok: true, incarnation: 'c'.repeat(32) }),
        registerPage: () => ({ ok: true }),
        resolveAbandoned: () => ({ ok: true, rows: [] }),
        snapshot: () => ({ ok: true, switchOn: true, caps: CAPS, views: [] }),
        sync: () => ({ ok: false, code: 'bad-patch' }),
        listOutcomes: () => ({ ok: true, rows: [] }),
        outboxList: () => ({ ok: true, items: [], next: null }),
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
        const deliver = (): void => fake.deliver(JSON.stringify({ id: sent.id, method: `sched.${sent.method}`, ...reply }))
        if (sent.method === 'listOutcomes' && heldList !== null) {
            heldList.release = deliver
            return
        }
        queueMicrotask(deliver)
    })
})

afterEach(() => {
    resetHostLifecycleForTests()
    resetSchedProbeForTests()
    registerIntake(null)
    vi.doUnmock('../scheduleIntake')
    delete window.__risuTaniumHost
    connectHostBridge()
    vi.restoreAllMocks()
})

describe('A1-T34 the production boot reaches the intake', () => {
    // First in the file on purpose: the intake module has not been loaded yet, so the doMock decides the boot's own import.
    test('a rejected intake load fails the boot closed: no runner, nothing listed, nothing acknowledged', async () => {
        vi.doMock('../scheduleIntake', () => {
            throw new Error('chunk load failed')
        })
        await expect(scheduledRunsAtBoot()).rejects.toThrow()
        await flush()
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()
        expect(calls).not.toContain('listOutcomes')
        expect(calls).not.toContain('ack')
    })

    test('the open boot lists the host outcomes and the outbox through the intake it loaded, then starts the runner', async () => {
        const order: string[] = []
        runner.created.mockImplementation(() => { order.push('runner') })
        const original = handlers.listOutcomes
        handlers.listOutcomes = (args) => { order.push('listOutcomes'); return original(args) }
        await scheduledRunsAtBoot()
        expect(calls).toContain('listOutcomes')
        expect(calls).toContain('outboxList')
        expect(order).toEqual(['listOutcomes', 'runner'])
    })

    test('a start asked while the first pass is held answers false and creates no runner; the boot call then starts it', async () => {
        heldList = { release: () => { } }
        const booting = scheduledRunsAtBoot()
        await vi.waitFor(() => expect(calls).toContain('listOutcomes'))
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()
        heldList.release()
        await booting
        expect(runner.created).toHaveBeenCalledTimes(1)
        expect(runner.started).toHaveBeenCalledTimes(1)
    })

    test('a dormant host loads no intake and lists nothing', async () => {
        handlers.sync = () => ({ ok: false, code: 'dormant' })
        await scheduledRunsAtBoot()
        expect(calls).toEqual(['sync'])
    })
})