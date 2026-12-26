// @vitest-environment jsdom
/**
 * T2-4: the boot of a Node page is a viewer. REAL: the boot module, the Node backend over the real S1 server modules behind a
 * route-shaped fetch, the notice viewer and the event door. MOCKED: the runner module (a factory that records being evaluated).
 * The mutants "the Node boot runs the Tauri path" (a claim port, the boot pass over claims, the runner) and "the drain not
 * registered" turn these red.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { cleanupTempDirs, createStateRig, statePathOf, stateModule, writeStateDoc, type StateRig } from '../../../../storage/tests/scheduleTestHarness'

const runner = vi.hoisted(() => ({ loaded: 0, created: vi.fn() }))
const env = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => env.store as ByteStore,
        getAppStoreKind: async () => 'node',
        nodeRequestAuth: async () => async () => 'auth',
    }
})
vi.mock('../scheduledRun', () => {
    runner.loaded += 1
    return { createPageScheduledRunner: (port: unknown) => { runner.created(port); return { start: async () => { }, stop: () => { }, trigger: async () => { } } } }
})
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: { utilitySchedules: [] } }, selIdState: { selId: -1 } }))

import { setNodeRunnerGateForTests, resetNodeRunnerGateForTests } from '../nodeRunnerGate'
import { lastNodeRunnerZone, resetNodeRunnerNoteForTests } from '../nodeRunnerNote'
import { addClockNotice } from '../scheduleNotices'
import { resetNodeIntakeForTests } from '../nodeIntakeHost'
import { resetOutboxDrainForTests } from '../nodeOutboxDrain'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { intakeStatus, resetHostLifecycleForTests } from '../scheduleHostLifecycle'
import { resetNoticeViewerForTests, startNoticeViewer } from '../scheduleNoticeViewer'
import { onScheduleRunEvent, resetScheduleRunEventsForTests, type ScheduleRunEvent } from '../scheduleRunEvents'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { activeClaimPort, resetScheduledRunBootForTests, runnerStatus, scheduledRunsAtBoot, startScheduledRunsIfOn } from '../scheduledRunBoot'
import { resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

type Doc = Record<string, unknown>
const net = { server: null as unknown as StateRig, urls: [] as string[], scheduleState: 1 as number, outbox: false, gate: null as Promise<void> | null, capsCalls: 0, capsFail: false, pauses: false }
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    net.urls.push(`${init.method ?? 'GET'} ${url}`)
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        if (net.capsFail) {
            throw new TypeError('fetch failed')
        }
        if (net.outbox && net.capsCalls++ > 0) {
            await net.gate
        }
        return json(200, { checkOnly: true, scheduleState: net.scheduleState, ...(net.outbox ? { scheduleOutbox: 1 } : {}), ...(net.pauses ? { schedulePause: 1 } : {}) })
    }
    if (target.pathname === '/api/schedule/runner') {
        return json(200, { paired: true, holder: true, isMe: false, outboxFull: false, zone: 'Asia/Seoul', heartbeatAgeMs: 100 })
    }
    if (target.pathname === '/api/schedule/outbox') {
        await net.gate
        return json(200, { restoreGen: 0, items: [], next: null })
    }
    if (target.pathname === '/api/schedule/pauses') {
        return json(200, { restoreGen: 0, items: [] })
    }
    if (init.method === 'PUT') {
        const parsed = stateModule.parsePutBody(JSON.parse(String(init.body)))
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(Object.fromEntries(target.searchParams))
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

const file = (): { rev: number, doc: Doc } => JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc }
const flush = async (times = 12): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
}
const OWNER_CLAIM = { slot: 's', slotAt: 5, state: 'claimed', at: 5, owner: { host: 'page', incarnation: 'i', instance: 'old' }, attempts: 1 }

beforeEach(() => {
    net.server = createStateRig()
    net.urls.length = 0
    net.scheduleState = 1
    net.outbox = false
    net.gate = null
    net.capsCalls = 0
    net.capsFail = false
    net.pauses = false
    resetHostLifecycleForTests()
    resetOutboxDrainForTests()
    resetNodeIntakeForTests()
    setNodeRunnerTransportForTests({ authHeader: async () => 'auth' })
    env.store = createMemoryByteStore()
    runner.created.mockReset()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetNoticeViewerForTests()
    resetScheduledRunBootForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => routeFetch(url, init))
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    resetScheduledRunBootForTests()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleRunEventsForTests()
    cleanupTempDirs()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('T2-4 the Node boot is a viewer', () => {
    test('it takes no claim port, leaves an earlier claim as it is, never loads the runner, and shows a stored notice', async () => {
        const doc: Doc = { v: 1, runs: { on: true }, ledger: { r1: OWNER_CLAIM } }
        addClockNotice(doc, 'r1', 77)
        writeStateDoc(net.server.dir, 2, doc)
        const events: ScheduleRunEvent[] = []
        onScheduleRunEvent((event) => { events.push(event) })
        await scheduledRunsAtBoot()
        await flush()
        expect(activeClaimPort()).toBeNull()
        expect(runnerStatus()).toBe('no-host')
        expect(await startScheduledRunsIfOn()).toBe(false)
        expect(runner.loaded).toBe(0)
        expect(runner.created).not.toHaveBeenCalled()
        expect(events.filter((event) => event.kind === 'clock-changed')).toEqual([{ kind: 'clock-changed', id: 'r1', slotAt: 77 }])
        const stored = file().doc
        expect(stored.notices).toBeUndefined()
        expect((stored.ledger as Doc).r1).toEqual(OWNER_CLAIM)
    })

    test('the poller is started: the first request after the capability is a plain state read', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(net.urls.filter((line) => line.startsWith('GET /api/schedule/state'))[0]).toBe('GET /api/schedule/state')
        resetScheduledRunBootForTests()
        const before = net.urls.length
        await flush()
        expect(net.urls).toHaveLength(before)
    })

    test('a server without the schedule state leaves the page without a drain or a poll', async () => {
        net.scheduleState = 0
        await scheduledRunsAtBoot()
        await flush()
        expect(net.urls).toEqual(['GET /api/caps'])
        expect(runnerStatus()).toBe('no-host')
        expect(intakeStatus()).toBe('absent')
    })
})

describe('the viewer boot primes the runner zone', () => {
    const runnerReads = (): string[] => net.urls.filter((line) => line.includes('/api/schedule/runner'))

    beforeEach(() => {
        resetNodeRunnerNoteForTests()
        resetNodeRunnerGateForTests()
    })

    afterEach(() => {
        resetNodeRunnerNoteForTests()
        resetNodeRunnerGateForTests()
    })

    test('with the gate open one status read is made and its zone is cached for the page', async () => {
        setNodeRunnerGateForTests(true)
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(runnerReads()).toEqual(['GET /api/schedule/runner'])
        expect(lastNodeRunnerZone()).toBe('Asia/Seoul')
    })

    test('with the gate closed no status read is made and no zone is cached', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(runnerReads()).toEqual([])
        expect(lastNodeRunnerZone()).toBeNull()
    })
})

describe('N-5 a page whose boot never asked', () => {
    test('is undecided, which an export never reads as absent', () => {
        expect(intakeStatus()).toBe('undecided')
    })
})

describe('S3a-2 stage 6 the viewer intake and dropped drain triggers', () => {
    const outboxCalls = (): string[] => net.urls.filter((line) => line.includes('/api/schedule/outbox'))
    const intakeLists = (): string[] => outboxCalls().filter((line) => !line.includes('class=dropped'))
    const droppedLists = (): string[] => outboxCalls().filter((line) => line.includes('class=dropped'))

    test('a server without the outbox registers neither and reports the intake absent', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(outboxCalls()).toEqual([])
        expect(intakeStatus()).toBe('absent')
    })

    test('F1: a capabilities read that fails at boot leaves the intake undecided, never absent', async () => {
        net.capsFail = true
        await scheduledRunsAtBoot()
        await flush()
        expect(intakeStatus()).not.toBe('absent')
        expect(intakeStatus()).toBe('undecided')
    })

    test('with the outbox the intake is pending during the boot, registered after, and both run at boot', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        net.outbox = true
        let release: () => void = () => { }
        net.gate = new Promise<void>((resolve) => { release = resolve })
        const booting = scheduledRunsAtBoot()
        await flush()
        expect(intakeStatus()).toBe('pending')
        release()
        await booting
        await flush()
        expect(intakeStatus()).toBe('registered')
        // The boot pass and the pass of the viewer's first revision (the plain first poll answers changed).
        expect(intakeLists().length).toBeGreaterThanOrEqual(2)
        expect(droppedLists().length).toBeGreaterThan(0)
    })

    test('a page becoming visible runs the intake and the drain again; a hidden one does not', async () => {
        net.outbox = true
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        const before = { intake: intakeLists().length, dropped: droppedLists().length }
        const state = vi.spyOn(document, 'visibilityState', 'get')
        state.mockReturnValue('hidden')
        document.dispatchEvent(new Event('visibilitychange'))
        await flush()
        expect(intakeLists()).toHaveLength(before.intake)
        state.mockReturnValue('visible')
        document.dispatchEvent(new Event('visibilitychange'))
        await flush(60)
        expect(intakeLists().length).toBeGreaterThan(before.intake)
        expect(droppedLists().length).toBeGreaterThan(before.dropped)
    })

    test('the viewer poll calls its revision hook on a new revision and not on an unchanged one', async () => {
        const seen: number[] = []
        let answer: { kind: 'changed', rev: number } | { kind: 'same' } = { kind: 'changed', rev: 3 }
        const stop = startNoticeViewer({
            visible: () => true,
            onVisible: () => () => { },
            after: () => () => { },
            poll: async () => answer,
            onRevision: () => { seen.push(1) },
        })
        await flush()
        answer = { kind: 'same' }
        stop()
        expect(seen).toEqual([1])
    })
})

describe('T24 the viewer starts the watcher of waiting questions', () => {
    const pauseReads = (): number => net.urls.filter((line) => line === 'GET /api/schedule/pauses').length

    test('only with a server that holds waiting calls', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush(60)
        document.dispatchEvent(new Event('visibilitychange'))
        await flush()
        expect(pauseReads()).toBe(0)
    })

    test('with one it reads at boot and on a page shown again, and the teardown stops it', async () => {
        net.pauses = true
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await vi.waitFor(() => { expect(pauseReads()).toBeGreaterThan(0) })
        await flush()
        const before = pauseReads()
        document.dispatchEvent(new Event('visibilitychange'))
        await vi.waitFor(() => { expect(pauseReads()).toBeGreaterThan(before) })
        await flush()
        resetScheduledRunBootForTests()
        const stopped = pauseReads()
        document.dispatchEvent(new Event('visibilitychange'))
        await flush()
        expect(pauseReads()).toBe(stopped)
    })
})
