/**
 * T8: the boot start. REAL: the boot module, the claim port over the state chain, the claim registry and the event door.
 * MOCKED: the byte store (a memory store) and the runner module (a spy), so the test sees whether the runner was ever loaded.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

const runner = vi.hoisted(() => ({
    created: vi.fn(),
    started: vi.fn(async () => { }),
    triggered: vi.fn(async () => { }),
}))

const push = vi.hoisted(() => ({ events: [] as string[] }))
vi.mock('src/ts/push/pushNotices', () => ({
    openTarget: async (open: string) => { push.events.push(`target ${open}`) },
    openNoticeLink: async () => { push.events.push('link') },
}))
vi.mock('src/ts/push/pushClient', () => ({ checkPush: async () => { push.events.push('check') } }))
vi.mock('../pauseWatch', () => ({ startPauseWatch: () => { push.events.push('watch'); return () => { } } }))
vi.mock('../scheduleNoticeViewer', () => ({ startNoticeViewer: () => () => { }, drainNotices: async () => { } }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), transportKind: () => 'desktop' }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))

import { DBState } from '../../../../stores.svelte'
import type { Database } from '../../../../storage/database.svelte'
import { createStateFileClaimPort } from '../scheduleClaimPort'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'
import { currentRunnerStatus, onRunnerStatus } from '../scheduleRunnerStatus'
import { resetScheduledRunBootForTests, runnerStatus, scheduledRunsAtBoot, startScheduledRunsIfOn } from '../scheduledRunBoot'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'

let store: MemoryByteStore
const nodeRequests: string[] = []
/** The Node page's capability answer: a server that does not offer the schedule state. */
function useServerWithoutScheduleState(): void {
    setNodeScheduleTransportForTests({
        fetch: async (url) => {
            nodeRequests.push(url)
            return new Response(JSON.stringify({ checkOnly: true }), { status: 200 })
        },
        authHeader: async () => 'auth',
    })
}
const put = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify(value)))
const flush = async (times = 60): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await Promise.resolve()
    }
}
const runItem = (id: string) => ({
    v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } },
    run: { presetId: 'p1' }, text: 'hi', createdAt: 1, updatedAt: 1,
})
const setRuns = (ids: string[]): void => {
    ;(DBState as unknown as { db: Database }).db = { utilitySchedules: ids.map(runItem) } as unknown as Database
}

beforeEach(() => {
    setRuns([])
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    runner.created.mockReset()
    runner.started.mockReset()
    runner.started.mockImplementation(async () => { })
    runner.triggered.mockClear()
    nodeRequests.length = 0
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('scheduledRunsAtBoot', () => {
    test('a Node store whose server has no schedule state does nothing: no read of the state file, no write, no runner, no request past the capability check', async () => {
        rig.kind = 'node'
        useServerWithoutScheduleState()
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        expect(store.reads).toEqual([])
        expect(store.writes).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
        expect(nodeRequests).toEqual(['/api/caps'])
    })

    test('an absent state file stays absent and the runner is never created', async () => {
        await scheduledRunsAtBoot()
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
        expect(store.writes).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
    })

    test('the switch off writes nothing and creates no runner', async () => {
        put({ v: 1, runs: { on: false } })
        await scheduledRunsAtBoot()
        expect(store.writes).toEqual([])
        expect(runner.created).not.toHaveBeenCalled()
    })

    test('the switch on creates the runner once and starts it once, however often the start is asked', async () => {
        put({ v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await startScheduledRunsIfOn()
        await startScheduledRunsIfOn()
        expect(runner.created).toHaveBeenCalledTimes(1)
        expect(runner.started).toHaveBeenCalledTimes(1)
        // The runner that already runs is asked for a pass by each later start.
        expect(runner.triggered).toHaveBeenCalledTimes(2)
    })

    test('a claim of an earlier incarnation is converted to failed interrupted and reported once, whatever the switch', async () => {
        const events: ScheduleRunEvent[] = []
        setRuns(['r1'])
        const off = onScheduleRunEvent((event) => { events.push(event) })
        put({
            v: 1, runs: { on: false },
            ledger: { r1: { slot: '2026-12-19T07:00', slotAt: 1, state: 'claimed', at: 2, owner: { host: 'desktop', incarnation: 'earlier', instance: 'x' }, attempts: 1 } },
        })
        await scheduledRunsAtBoot()
        await flush()
        off()
        const ledger = JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))).ledger.r1
        expect(ledger).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(events.filter((event) => event.kind === 'outcome')).toMatchObject([{ kind: 'outcome', report: { id: 'r1', state: 'failed', reason: 'interrupted' } }])
        expect(runner.created).not.toHaveBeenCalled()
    })

    /** A `failed` entry for r1 written by the real port, as a run that ended before this page life would have left it. */
    async function storeOutcome(id: string): Promise<void> {
        put({ v: 1, runs: { on: true } })
        const port = createStateFileClaimPort({ now: () => 9_000, owner: { host: 'desktop', incarnation: 'earlier', instance: 'x' } })
        expect(await port.recordOutcome({ id, slot: '2026-12-19T07:00', slotAt: 1, state: 'missed', reason: 'late' })).toMatchObject({ ok: true })
    }

    test('T1: a stored outcome is reported once at boot to a listener attached before it, with the entry as the report', async () => {
        const events: ScheduleRunEvent[] = []
        setRuns(['r1'])
        await storeOutcome('r1')
        const off = onScheduleRunEvent((event) => { events.push(event) })
        await scheduledRunsAtBoot()
        await flush()
        off()
        expect(events.filter((event) => event.kind === 'outcome')).toEqual([{ kind: 'outcome', report: { id: 'r1', slot: '2026-12-19T07:00', slotAt: 1, state: 'missed', reason: 'late', at: 9_000 } }])
    })

    test('T27: a runner start that never resolves does not hold the stored report back', async () => {
        const events: ScheduleRunEvent[] = []
        setRuns(['r1'])
        await storeOutcome('r1')
        runner.started.mockImplementation(() => new Promise<void>(() => { }))
        const off = onScheduleRunEvent((event) => { events.push(event) })
        void scheduledRunsAtBoot()
        await vi.waitFor(() => expect(runner.started).toHaveBeenCalled())
        await flush()
        off()
        expect(events.filter((event) => event.kind === 'outcome')).toMatchObject([{ kind: 'outcome', report: { id: 'r1', state: 'missed' } }])
    })

    test('T22: a runner start that rejects is not cached: the next start creates and starts a runner again', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })
        put({ v: 1, runs: { on: true } })
        runner.started.mockImplementationOnce(async () => { throw new Error('start failed') })
        await expect(scheduledRunsAtBoot()).rejects.toThrow('start failed')
        expect(await startScheduledRunsIfOn()).toBe(true)
        expect(runner.created).toHaveBeenCalledTimes(2)
        expect(runner.started).toHaveBeenCalledTimes(2)
    })

    test('T21: a Node store is no-host, and a desktop boot is running once it ends, each with one status event', async () => {
        const events: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => { events.push(event) })
        expect(runnerStatus()).toBe('waiting-for-host')
        rig.kind = 'node'
        useServerWithoutScheduleState()
        await scheduledRunsAtBoot()
        expect(runnerStatus()).toBe('no-host')
        expect(events.filter((event) => event.kind === 'runner-status')).toEqual([{ kind: 'runner-status', status: 'no-host' }])
        resetScheduledRunBootForTests()
        expect(runnerStatus()).toBe('waiting-for-host')
        rig.kind = 'tauri'
        events.length = 0
        put({ v: 1, runs: { on: false } })
        await scheduledRunsAtBoot()
        expect(runnerStatus()).toBe('running')
        expect(events.filter((event) => event.kind === 'runner-status')).toEqual([{ kind: 'runner-status', status: 'running' }])
    })

    test('T5: the boot status is the shared runner status, so a screen that follows it sees every boot transition', async () => {
        const seen: string[] = []
        const off = onRunnerStatus((next) => { seen.push(next) })
        expect(runnerStatus()).toBe(currentRunnerStatus())
        put({ v: 1, runs: { on: false } })
        await scheduledRunsAtBoot()
        expect(runnerStatus()).toBe('running')
        expect(currentRunnerStatus()).toBe('running')
        expect(seen).toEqual(['running'])
        off()
    })

    test('the start asked before boot did anything starts nothing', async () => {
        put({ v: 1, runs: { on: true } })
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.created).not.toHaveBeenCalled()
    })
})

/** A press on a push notice and the start check of a Node page, on the viewer boot. */
describe('push on a Node page', () => {
    const container = new EventTarget() as EventTarget & { register: ReturnType<typeof vi.fn>, startMessages: () => void }
    const message = (data: unknown) => container.dispatchEvent(new MessageEvent('message', { data }))
    const serve = async (url: string) => new Response(JSON.stringify(url === '/api/caps' ? { scheduleState: 1, schedulePause: 1 } : {}), { status: 200 })

    beforeEach(() => {
        push.events.length = 0
        localStorage.clear()
        history.replaceState(null, '', '/')
        container.register = vi.fn()
        container.startMessages = () => { }
        Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true })
        rig.kind = 'node'
        setNodeScheduleTransportForTests({ fetch: serve, authHeader: async () => 'auth' })
        setNodeRunnerTransportForTests({ fetch: serve, authHeader: async () => 'auth' })
    })

    afterEach(() => {
        resetScheduledRunBootForTests()
        setNodeRunnerTransportForTests(null)
        Reflect.deleteProperty(navigator, 'serviceWorker')
        history.replaceState(null, '', '/')
    })

    const settle = async () => {
        for (let round = 0; round < 5; round++) {
            await new Promise((done) => setTimeout(done, 0))
        }
    }

    test('without a mark the page takes a press, checks nothing and registers nothing', async () => {
        await scheduledRunsAtBoot()
        message({ type: 'risu-push-open', open: 'pause:x' })
        await settle()

        expect(push.events).toEqual(['watch', 'target pause:x'])
        expect(container.register).not.toHaveBeenCalled()
    })

    test.each([null, 'risu-push-open', { type: 'other', open: 'pause:x' }, { type: 'risu-push-open' }, { type: 'risu-push-open', open: 3 }])(
        'a message of another shape (%j) does nothing', async (data) => {
            await scheduledRunsAtBoot()
            message(data)
            await settle()
            expect(push.events).toEqual(['watch'])
        })

    test('with a mark the start check runs', async () => {
        localStorage.setItem('risu-push', JSON.stringify({ v: 1, id: 'a', key: 'b' }))
        await scheduledRunsAtBoot()
        await settle()

        expect(push.events).toContain('check')
        expect(container.register).not.toHaveBeenCalled()
    })

    test('the address of a press is opened after the watcher runs', async () => {
        history.replaceState(null, '', '/#risu-notice=pause%3Ax')
        await scheduledRunsAtBoot()
        await settle()

        expect(push.events).toEqual(['watch', 'link'])
    })

    test('a reset page takes no further press', async () => {
        await scheduledRunsAtBoot()
        resetScheduledRunBootForTests()
        message({ type: 'risu-push-open', open: 'pause:x' })
        await settle()
        expect(push.events).toEqual(['watch'])
    })
})
