// @vitest-environment jsdom
/**
 * N-11 (start half) and the transport of the Node runner page. REAL: `bootNodeRunner` in `scheduledRunBoot.ts`, the Node backend and
 * the state-file claim port over the real S1 server modules behind a route-shaped fetch, `nodeRunnerTransport.ts`,
 * `nodeRunnerPoll.ts`. MOCKED: the page runner's factory (records `start`/`stop`), the runner-page shell (a state recorder), the save loop's
 * readers and the page's auth. The mutants "isMe false still starts the runner", "a 403 replaced does not stop the runner", "a
 * blocked page still boots", "the poll reads with no ticket held", "a Stop mark of another slot aborts", "the restore generation
 * is not compared" and "the observer does not map stopped" turn these red.
 *
 * The `pauses` rows also run the real runner over the seams the boot built (FAKE: the model request and its one tool call, put
 * to the run's approver): a call of an entry that says `pause` is stored on a server with the capability, and the entry runs as
 * `deny` without it. "The boot leaves out the seam" and "the seam ignores the capability" turn them red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig as runRig } from './scheduledRunRig'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { cleanupTempDirs, createStateRig, writeStateDoc, stateModule, type StateRig } from '../../../../storage/tests/scheduleTestHarness'

const env = vi.hoisted(() => ({ store: null as unknown, kind: 'node' }))
const runner = vi.hoisted(() => ({ created: [] as unknown[], seams: [] as unknown[], start: vi.fn(async () => { }), stop: vi.fn(), trigger: vi.fn(async () => { }) }))
const loop = vi.hoisted(() => ({ parked: false, replaced: false, stopped: false }))
const providers = vi.hoisted(() => ({ pluginOfModel: vi.fn<(modelId: string) => { name: string, script: string } | null>(() => null) }))
const viewerSpies = vi.hoisted(() => ({
    registerIntake: vi.fn(),
    setReportDrain: vi.fn(),
    drainDroppedOutbox: vi.fn(async () => { }),
    startNoticeViewer: vi.fn(() => () => { }),
}))
const page = vi.hoisted(() => ({
    isRunner: true,
    state: 'booting' as string,
    reason: '',
    probe: null as null | (() => boolean),
    setRunnerState: vi.fn(),
    requestRunnerReload: vi.fn(),
    runnerTicketReleased: vi.fn(),
    noteRunnerBootComplete: vi.fn(),
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => env.store as ByteStore,
        getAppStoreKind: async () => env.kind,
        nodeRequestAuth: async () => async () => 'auth',
    }
})
vi.mock('../../../../plugins/apiV3/v3.svelte', () => ({ pluginOfModel: providers.pluginOfModel }))
vi.mock('../scheduleHostLifecycle', async (importOriginal) => ({ ...(await importOriginal<typeof import('../scheduleHostLifecycle')>()), registerIntake: viewerSpies.registerIntake }))
vi.mock('../scheduleRunEvents', async (importOriginal) => ({ ...(await importOriginal<typeof import('../scheduleRunEvents')>()), setReportDrain: viewerSpies.setReportDrain }))
vi.mock('../nodeOutboxDrain', async (importOriginal) => ({ ...(await importOriginal<typeof import('../nodeOutboxDrain')>()), drainDroppedOutbox: viewerSpies.drainDroppedOutbox }))
vi.mock('../scheduleNoticeViewer', async (importOriginal) => ({ ...(await importOriginal<typeof import('../scheduleNoticeViewer')>()), startNoticeViewer: viewerSpies.startNoticeViewer }))
vi.mock('../scheduledRun', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../scheduledRun')>()),
    createPageScheduledRunner: (port: unknown, seams: unknown) => { runner.created.push(port); runner.seams.push(seams); return { start: runner.start, stop: runner.stop, trigger: runner.trigger } },
}))
vi.mock('../runnerPage', () => ({
    isRunnerPage: () => page.isRunner,
    runnerState: () => page.state,
    setRunnerState: page.setRunnerState,
    requestRunnerReload: page.requestRunnerReload,
    runnerTicketReleased: page.runnerTicketReleased,
    noteRunnerBootComplete: page.noteRunnerBootComplete,
    setRunnerTicketProbe: (probe: () => boolean) => { page.probe = probe },
}))
vi.mock('src/ts/storage/store2/saveLoop', () => ({
    isSaveLoopParked: () => loop.parked,
    isSaveLoopTreeReplaced: () => loop.replaced,
    isSaveLoopStopped: () => loop.stopped,
    withCurrentTree: async (judge: () => unknown) => {
        net.urls.push('PROOF')
        return { current: true, value: judge() }
    },
}))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { utilitySchedules: [] } }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { makeArm } from '../scheduleArmHash'
import { resetScheduleClaimsForTests, abortScheduledRuns } from '../scheduleClaimRegistry'
import { resetScheduleRunEventsForTests } from '../scheduleRunEvents'
import { resetNoticeViewerForTests } from '../scheduleNoticeViewer'
import { allowRunnerPlugin, loadRunnerPlugins, resetRunnerPluginsForTests, RUNNER_PLUGINS_KEY } from '../../../../plugins/apiV3/runnerPluginConsent.svelte'
import { activeClaimPort, resetScheduledRunBootForTests, runnerStatus, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { resetScheduleStateForTests } from '../scheduleState'
import { sha256Hex } from '../../../../assetHash'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import {
    outboxConsume, outboxList, outboxBody, outboxAppend, runnerGet, runnerHeartbeat, runnerUnpair, setNodeRunnerTransportForTests,
} from '../nodeRunnerTransport'
import { startRunnerPoll, startSaveObserver, type HeldTicket } from '../nodeRunnerPoll'
import type { NodeDocRead } from '../scheduleStateNode'
import { createScheduledRunner, type LoopRun, type ScheduledRunSeams } from '../scheduledRun'
import { newToolLoop } from '../../../request/toolLoop'
import { DBState } from '../../../../stores.svelte'
import { setup } from './scheduledRunHarness'
import { recordBootBaseline, resetBootBaselineForTests } from '../../../../storage/store2/baselineStamp'
import { nodeCaps, setNodeCapsLimit, setNodeCapsSourceForTests } from '../../../../storage/nodeStorage'
import { createNodeFolderBackend, setNodeFolderRequestLimit, setNodeFolderSourceForTests } from '../../../mcp/folder/folderBackendNode'

const ASSISTANT = '11111111-2222-4333-8444-555555555555'

type Doc = Record<string, unknown>
const net = {
    server: null as unknown as StateRig,
    urls: [] as string[],
    bodies: [] as string[],
    runnerStatus: 200,
    isMe: true,
    heartbeatStatus: 204,
    outboxCaps: false,
    pauseCaps: false,
    /** While set, the outbox list and body routes answer this. */
    outbox: null as null | { status: number, list: unknown, body: unknown },
    /** While set, a state read waits for it (the boot's own start read is held this way). */
    hold: null as Promise<void> | null,
}
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    net.urls.push(`${init.method ?? 'GET'} ${url}`)
    net.bodies.push(typeof init.body === 'string' ? init.body : '')
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        return json(200, { checkOnly: true, scheduleState: 1, ...(net.outboxCaps ? { scheduleOutbox: 1 } : {}), ...(net.pauseCaps ? { schedulePause: 1 } : {}) })
    }
    if (net.outbox !== null && (init.method ?? 'GET') === 'GET' && target.pathname.startsWith('/api/schedule/outbox')) {
        return json(net.outbox.status, target.pathname.endsWith('/body') ? net.outbox.body : net.outbox.list)
    }
    if (target.pathname === '/api/schedule/outbox' && (init.method ?? 'GET') === 'GET') {
        return json(200, { restoreGen: 0, items: [], next: null })
    }
    if (target.pathname === '/api/schedule/outbox' || target.pathname.startsWith('/api/schedule/pauses')) {
        return json(200, { stored: true })
    }
    if (target.pathname === '/api/schedule/runner') {
        return net.runnerStatus === 200 ? json(200, { paired: true, isMe: net.isMe, heartbeatAgeMs: null, zone: null, outboxFull: false }) : json(net.runnerStatus, { code: 'schedule-runner-io' })
    }
    if (target.pathname === '/api/schedule/runner/heartbeat') {
        return net.heartbeatStatus === 204 ? new Response(null, { status: 204 }) : json(net.heartbeatStatus, { error: 'Runner replaced', code: 'replaced' })
    }
    if (init.method === 'PUT') {
        const parsed = stateModule.parsePutBody(JSON.parse(String(init.body)))
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    if (net.hold !== null) {
        await net.hold
    }
    const query = stateModule.parseReadQuery(Object.fromEntries(target.searchParams))
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

const flush = async (times = 20): Promise<void> => {
    for (let i = 0; i < times; i++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
}

function installTransport(): void {
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
}

beforeEach(() => {
    net.server = createStateRig()
    net.urls.length = 0
    net.bodies.length = 0
    net.runnerStatus = 200
    net.isMe = true
    net.heartbeatStatus = 204
    net.outboxCaps = false
    net.pauseCaps = false
    net.outbox = null
    net.hold = null
    for (const spy of Object.values(viewerSpies)) {
        spy.mockClear()
    }
    env.store = createMemoryByteStore()
    env.kind = 'node'
    resetRunnerPluginsForTests()
    runner.created.length = 0
    runner.seams.length = 0
    runner.start.mockClear()
    runner.stop.mockClear()
    runner.trigger.mockClear()
    runner.start.mockReset()
    runner.start.mockImplementation(async () => { })
    page.isRunner = true
    page.state = 'booting'
    page.reason = ''
    page.probe = null
    page.setRunnerState.mockReset()
    page.setRunnerState.mockImplementation((state: string, reason = '') => { page.state = state; page.reason = reason })
    page.requestRunnerReload.mockReset()
    page.runnerTicketReleased.mockReset()
    page.noteRunnerBootComplete.mockReset()
    page.noteRunnerBootComplete.mockImplementation(() => { page.state = 'running'; return true })
    loop.parked = false
    loop.replaced = false
    loop.stopped = false
    providers.pluginOfModel.mockReset()
    providers.pluginOfModel.mockReturnValue(null)
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetNoticeViewerForTests()
    resetScheduledRunBootForTests()
    installTransport()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
    resetScheduledRunBootForTests()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    setNodeRunnerTransportForTests(null)
    cleanupTempDirs()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('bootNodeRunner', () => {
    test('a key that is not the bound runner is unpaired: no claim port, no runner, no heartbeat', async () => {
        net.isMe = false
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(page.state).toBe('unpaired')
        expect(activeClaimPort()).toBeNull()
        expect(runner.created).toHaveLength(0)
        expect(net.urls.some((line) => line.includes('/heartbeat'))).toBe(false)
        expect(runnerStatus()).toBe('no-host')
    })

    test('the bound runner takes the node-runner owner and the state-file port, runs the boot pass, starts the runner and heartbeats', async () => {
        const stranded = { slot: 's', slotAt: 5, state: 'claimed', at: 5, owner: { host: 'node-runner', incarnation: 'i', instance: 'old' }, attempts: 1 }
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true }, ledger: { r1: stranded } })
        await scheduledRunsAtBoot()
        await flush()
        const active = activeClaimPort()
        expect(active?.kind).toBe('state-file')
        expect(runner.created).toEqual([active?.port])
        expect(runner.start).toHaveBeenCalledTimes(1)
        expect(page.state).toBe('running')
        expect(runnerStatus()).toBe('running')
        const heartbeat = net.urls.indexOf('POST /api/schedule/runner/heartbeat')
        expect(heartbeat).toBeGreaterThan(-1)
        expect(JSON.parse(net.bodies[heartbeat]).zone).toMatch(/^[A-Za-z0-9_+\-/]+$/)
        // The boot pass ran for the node-runner owner: a claim an earlier runner instance left is converted.
        const doc = (net.server.state.read({}).body as { doc: Doc }).doc
        expect((doc.ledger as Doc).r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('a page the watchdog already blocked boots nothing and asks for nothing', async () => {
        page.state = 'blocked'
        await scheduledRunsAtBoot()
        await flush()
        expect(net.urls).toEqual([])
        expect(runner.created).toHaveLength(0)
    })

    test('a boot that finishes after the watchdog blocked the page does not start the runner', async () => {
        page.noteRunnerBootComplete.mockImplementation(() => false)
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(runner.created).toHaveLength(0)
        expect(runner.start).not.toHaveBeenCalled()
        expect(net.urls.some((line) => line.includes('/heartbeat'))).toBe(false)
    })

    test('an unreadable binding blocks the page and asks for the retry reload', async () => {
        net.runnerStatus = 500
        await scheduledRunsAtBoot()
        await flush()
        expect(page.state).toBe('blocked')
        expect(page.reason).toBe('runner-read')
        expect(page.requestRunnerReload).toHaveBeenCalledWith('retry')
        expect(runner.created).toHaveLength(0)
    })

    test('a 403 replaced heartbeat stops the runner and leaves the page unpaired', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        net.heartbeatStatus = 403
        await scheduledRunsAtBoot()
        await flush()
        expect(runner.stop).toHaveBeenCalledTimes(1)
        expect(page.state).toBe('unpaired')
        expect(page.reason).toBe('replaced')
    })

    test('the page probe reads a granted ticket as held', async () => {
        const at = Date.now() - 1000
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true }, arms: { r1: makeArm('h', 1) } })
        await scheduledRunsAtBoot()
        await flush()
        expect(page.probe?.()).toBe(false)
        const active = activeClaimPort()
        const claim = await active?.port.claim({ id: 'r1', slot: 's', slotAt: at, armHash: 'h', abort: () => { } })
        expect(claim?.ok).toBe(true)
        expect(page.probe?.()).toBe(true)
        abortScheduledRuns('cancelled')
    })
})

describe('B2: a runner booted with the switch off starts on a heartbeat once the switch turns on', () => {
    // Only the intervals are faked: the heartbeat and the save observer tick by the clock, the rig's file reads stay real.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }) })

    const heartbeats = (): number => net.urls.filter((line) => line === 'POST /api/schedule/runner/heartbeat').length
    const stateReads = (): number => net.urls.filter((line) => line.startsWith('GET /api/schedule/state')).length
    async function beat(): Promise<void> {
        vi.advanceTimersByTime(30_000)
        await flush()
    }
    const switchOff = (): void => writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: false } })
    const switchOn = (): void => writeStateDoc(net.server.dir, 2, { v: 1, runs: { on: true } })

    test('T4-7 the runner starts once after the switch turns on, and a second heartbeat starts nothing more', async () => {
        switchOff()
        await scheduledRunsAtBoot()
        await flush()
        expect(runner.created).toHaveLength(0)
        switchOn()
        await beat()
        expect(runner.created).toHaveLength(1)
        expect(runner.start).toHaveBeenCalledTimes(1)
        const reads = stateReads()
        const triggers = runner.trigger.mock.calls.length
        await beat()
        expect(runner.created).toHaveLength(1)
        expect(runner.start).toHaveBeenCalledTimes(1)
        expect(stateReads()).toBe(reads)
        expect(runner.trigger.mock.calls.length).toBe(triggers)
    })

    test('T4-7b a boot whose start rejected blocks the page once; later heartbeats start no second runner (compat guard)', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        runner.start.mockRejectedValueOnce(new Error('start failed'))
        await scheduledRunsAtBoot()
        await flush()
        expect(page.state).toBe('blocked')
        expect(page.reason).toBe('runner-start')
        await beat()
        expect(runner.created).toHaveLength(1)
        expect(page.requestRunnerReload.mock.calls.filter(([cause]) => cause === 'retry')).toHaveLength(1)
    })

    test('T4-7c a start that rejects on a heartbeat blocks the page with runner-start and ends the heartbeat', async () => {
        switchOff()
        await scheduledRunsAtBoot()
        await flush()
        switchOn()
        runner.start.mockRejectedValueOnce(new Error('start failed'))
        await beat()
        expect(runner.created).toHaveLength(1)
        expect(page.state).toBe('blocked')
        expect(page.reason).toBe('runner-start')
        expect(page.requestRunnerReload).toHaveBeenCalledWith('retry')
        const sent = heartbeats()
        await beat()
        expect(heartbeats()).toBe(sent)
        expect(runner.created).toHaveLength(1)
    })

    test('T4-7d a heartbeat that answers while the boot start read is held starts nothing; the boot alone handles its rejection', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        let release: () => void = () => { }
        page.noteRunnerBootComplete.mockImplementation(() => {
            page.state = 'running'
            net.hold = new Promise<void>((resolve) => { release = resolve })
            return true
        })
        runner.start.mockRejectedValue(new Error('start failed'))
        const booting = scheduledRunsAtBoot()
        await flush()
        await beat()
        expect(heartbeats()).toBeGreaterThanOrEqual(2)
        expect(runner.created).toHaveLength(0)
        net.hold = null
        release()
        await booting
        await flush()
        expect(runner.created).toHaveLength(1)
        expect(page.requestRunnerReload.mock.calls.filter(([cause]) => cause === 'retry')).toHaveLength(1)
    })

    test('T4-7e a page the save observer blocked starts no runner on a heartbeat', async () => {
        switchOff()
        await scheduledRunsAtBoot()
        await flush()
        loop.stopped = true
        switchOn()
        await beat()
        expect(page.state).toBe('blocked')
        expect(page.reason).toBe('saving-stopped')
        expect(runner.created).toHaveLength(0)
    })

    test('a replaced heartbeat starts no runner, whatever the switch says', async () => {
        switchOff()
        await scheduledRunsAtBoot()
        await flush()
        switchOn()
        net.heartbeatStatus = 403
        await beat()
        expect(page.state).toBe('unpaired')
        expect(runner.created).toHaveLength(0)
    })
})

describe('T3-6: the runner page registers nothing that shows a reply', () => {
    const registrations = (): number => viewerSpies.registerIntake.mock.calls.length + viewerSpies.setReportDrain.mock.calls.length
        + viewerSpies.drainDroppedOutbox.mock.calls.length + viewerSpies.startNoticeViewer.mock.calls.length

    test('a booted runner on a server that has the outbox registers no intake, no report drain, no dropped drain and no viewer poller, and reads no outbox', async () => {
        net.outboxCaps = true
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(page.state).toBe('running')
        expect(registrations()).toBe(0)
        expect(net.urls.some((line) => line.includes('/api/schedule/outbox'))).toBe(false)
    })

    test('control: the viewer page on the same server registers all four, so the spies see what the runner leaves out', async () => {
        net.outboxCaps = true
        page.isRunner = false
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(viewerSpies.registerIntake).toHaveBeenCalledTimes(1)
        expect(viewerSpies.setReportDrain).toHaveBeenCalledTimes(1)
        expect(viewerSpies.drainDroppedOutbox).toHaveBeenCalled()
        expect(viewerSpies.startNoticeViewer).toHaveBeenCalledTimes(1)
    })
})

describe('the time limit of the folder and capabilities requests', () => {
    const ROOT = 'node-workspace:aaaaaaaa-1111-4111-8111-11111111111a'
    afterEach(() => {
        setNodeCapsSourceForTests()
        setNodeCapsLimit(null)
        setNodeFolderSourceForTests()
        setNodeFolderRequestLimit(null)
    })

    /** Whether a folder read and a capabilities read of a silent server have ended after `ms`. */
    async function endedAfter(ms: number): Promise<{ folder: boolean, caps: boolean }> {
        const silent = (): Promise<Response> => new Promise<Response>(() => { })
        setNodeCapsSourceForTests({ fetch: silent, authHeader: async () => 't' })
        vi.useFakeTimers()
        const ended = { folder: false, caps: false }
        void createNodeFolderBackend({ fetch: silent, authHeader: async () => 't' }).hash(ROOT, 'a').then(() => { ended.folder = true })
        void nodeCaps().then(() => { ended.caps = true })
        await vi.advanceTimersByTimeAsync(ms)
        return { ...ended }
    }

    test('the bound runner ends both after 30 s', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(await endedAfter(29_999)).toEqual({ folder: false, caps: false })
        expect(await endedAfter(30_000)).toEqual({ folder: true, caps: true })
    })

    test('compatibility guard: an attended Node page ends neither, however long it waits', async () => {
        page.isRunner = false
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        expect(await endedAfter(60 * 60_000)).toEqual({ folder: false, caps: false })
    })

    test('a failed capabilities read is asked again as the next tool run starts, and not before', async () => {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        const seams = runner.seams[0] as ScheduledRunSeams
        const fetch = vi.fn(async (): Promise<Response> => { throw new TypeError('down') })
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        expect((await nodeCaps()).workspace).toBe(false)
        fetch.mockImplementation(async () => json(200, { workspace: 1 }))
        expect((await nodeCaps()).workspace).toBe(false)
        // An arm without authority: the run needs no tool module, and the start is all this test is about.
        expect(await seams.loopFor!({ readAuth: async () => null } as unknown as LoopRun)).toBeNull()
        expect((await nodeCaps()).workspace).toBe(true)
        expect(fetch).toHaveBeenCalledTimes(2)
    })
})

describe('the runner poll', () => {
    const ticket: HeldTicket = { id: 'r1', slot: 's', slotAt: 7 }
    const docOf = (extra: Doc): NodeDocRead => ({ kind: 'doc', rev: 1, doc: { v: 1, runs: { on: true }, restoreGen: 1, ...extra } })

    function rig(read: () => Promise<NodeDocRead>, held: () => readonly HeldTicket[]) {
        const abort = vi.fn()
        const onReleased = vi.fn()
        const reads = vi.fn(read)
        const stop = startRunnerPoll({ held, read: reads, abort, onReleased })
        return { abort, onReleased, reads, stop }
    }

    beforeEach(() => { vi.useFakeTimers() })

    test('no request leaves a runner that holds no ticket', async () => {
        const { reads, stop } = rig(async () => docOf({}), () => [])
        await vi.advanceTimersByTimeAsync(20_000)
        expect(reads).not.toHaveBeenCalled()
        stop()
    })

    test('while a ticket is held it reads every 2 s, and every idle tick after it announces the release', async () => {
        let tickets: readonly HeldTicket[] = [ticket]
        const { reads, onReleased, abort, stop } = rig(async () => docOf({}), () => tickets)
        await vi.advanceTimersByTimeAsync(6000)
        expect(reads).toHaveBeenCalledTimes(3)
        expect(abort).not.toHaveBeenCalled()
        tickets = []
        await vi.advanceTimersByTimeAsync(4000)
        expect(onReleased).toHaveBeenCalledTimes(2)
        expect(reads).toHaveBeenCalledTimes(3)
        stop()
    })

    test('switch off aborts every held run cancelled', async () => {
        const { abort, stop } = rig(async () => docOf({ runs: { on: false } }), () => [ticket])
        await vi.advanceTimersByTimeAsync(2000)
        expect(abort).toHaveBeenCalledWith('cancelled')
        stop()
    })

    test('a Stop mark aborts only the run whose slot and instant it names', async () => {
        const other: HeldTicket = { id: 'r2', slot: 's', slotAt: 9 }
        const { abort, stop } = rig(async () => docOf({ cancels: { r1: { slot: 's', slotAt: 7 }, r2: { slot: 's', slotAt: 8 } } }), () => [ticket, other])
        await vi.advanceTimersByTimeAsync(2000)
        expect(abort).toHaveBeenCalledTimes(1)
        expect(abort).toHaveBeenCalledWith('cancelled', ['r1'])
        stop()
    })

    test('a restoreGen other than the one first read aborts every run restore', async () => {
        let gen = 1
        const { abort, stop } = rig(async () => docOf({ restoreGen: gen }), () => [ticket])
        await vi.advanceTimersByTimeAsync(2000)
        expect(abort).not.toHaveBeenCalled()
        gen = 2
        await vi.advanceTimersByTimeAsync(2000)
        expect(abort).toHaveBeenCalledWith('restore')
        stop()
    })

    test('an unreadable, absent or failed read changes nothing', async () => {
        for (const kind of ['absent', 'unreadable', 'failed'] as const) {
            const { abort, stop } = rig(async () => ({ kind }), () => [ticket])
            await vi.advanceTimersByTimeAsync(4000)
            expect(abort).not.toHaveBeenCalled()
            stop()
        }
    })
})

describe('the save-loop observer', () => {
    beforeEach(() => { vi.useFakeTimers() })

    function observer() {
        const setState = vi.fn()
        const requestReload = vi.fn()
        const stop = startSaveObserver({
            isParked: () => loop.parked, isTreeReplaced: () => loop.replaced, isStopped: () => loop.stopped, setState, requestReload,
        })
        return { setState, requestReload, stop }
    }

    test('nothing happens while the loop is healthy', async () => {
        const { setState, requestReload, stop } = observer()
        await vi.advanceTimersByTimeAsync(10_000)
        expect(setState).not.toHaveBeenCalled()
        expect(requestReload).not.toHaveBeenCalled()
        stop()
    })

    test('a parked loop and a replaced tree are parked with an idle reload, once per change', async () => {
        const { setState, requestReload, stop } = observer()
        loop.parked = true
        await vi.advanceTimersByTimeAsync(6000)
        expect(setState).toHaveBeenCalledTimes(1)
        expect(setState).toHaveBeenCalledWith('parked', 'parked')
        expect(requestReload).toHaveBeenCalledWith('idle')
        loop.replaced = true
        await vi.advanceTimersByTimeAsync(2000)
        expect(setState).toHaveBeenLastCalledWith('parked', 'tree-replaced')
        expect(requestReload).toHaveBeenCalledTimes(2)
        stop()
    })

    test('a stopped loop is blocked with saving-stopped and the retry reload', async () => {
        const { setState, requestReload, stop } = observer()
        loop.stopped = true
        await vi.advanceTimersByTimeAsync(2000)
        expect(setState).toHaveBeenCalledWith('blocked', 'saving-stopped')
        expect(requestReload).toHaveBeenCalledWith('retry')
        expect(requestReload).not.toHaveBeenCalledWith('idle')
        stop()
    })
})

describe('the runner transport', () => {
    const answers: Response[] = []
    const seen: Array<{ url: string, init: RequestInit }> = []
    beforeEach(() => {
        answers.length = 0
        seen.length = 0
        setNodeRunnerTransportForTests({
            fetch: async (url, init) => { seen.push({ url, init }); return answers.shift() ?? json(200, {}) },
            authHeader: async () => 'auth',
            sleep: async () => { },
        })
    })

    test('runnerGet reads isMe and outboxFull, and a 500 or a malformed body is null', async () => {
        answers.push(json(200, { paired: true, isMe: true, heartbeatAgeMs: 4, zone: 'UTC', outboxFull: true }))
        expect(await runnerGet()).toEqual({ paired: true, holder: true, isMe: true, outboxFull: true, zone: 'UTC', heartbeatAgeMs: 4 })
        // Only an explicit false reads as not holding; an answer without the field never does.
        answers.push(json(200, { paired: true, holder: false, isMe: false, heartbeatAgeMs: null, zone: null }))
        expect(await runnerGet()).toMatchObject({ paired: true, holder: false })
        answers.push(json(200, { paired: false, isMe: false }))
        expect(await runnerGet()).toMatchObject({ paired: false, holder: true })
        answers.push(json(500, { code: 'schedule-runner-io' }))
        expect(await runnerGet()).toBeNull()
        answers.push(json(200, { nope: 1 }))
        expect(await runnerGet()).toBeNull()
        expect((seen[0].init.headers as Record<string, string>)['risu-auth']).toBe('auth')
    })

    test('T4-29 runnerUnpair sends DELETE with the page key; removed or absent is removed, 423 not-holder, everything else failed', async () => {
        answers.push(json(200, { result: 'removed' }))
        expect(await runnerUnpair()).toBe('removed')
        expect(seen[0].url).toBe('/api/schedule/runner')
        expect(seen[0].init.method).toBe('DELETE')
        expect((seen[0].init.headers as Record<string, string>)['risu-auth']).toBe('auth')
        answers.push(json(200, { result: 'absent' }))
        expect(await runnerUnpair()).toBe('removed')
        answers.push(json(423, { code: 'schedule-lock' }))
        expect(await runnerUnpair()).toBe('not-holder')
        answers.push(json(403, { code: 'forbidden' }))
        expect(await runnerUnpair()).toBe('failed')
        answers.push(json(500, { code: 'schedule-runner-write-failed' }))
        expect(await runnerUnpair()).toBe('failed')
        answers.push(json(200, { nope: 1 }))
        expect(await runnerUnpair()).toBe('failed')
        answers.push(new Response('not json', { status: 200 }))
        expect(await runnerUnpair()).toBe('failed')
        setNodeRunnerTransportForTests({ fetch: async () => { throw new Error('down') }, authHeader: async () => 'auth' })
        expect(await runnerUnpair()).toBe('failed')
    })

    test('a 429 is retried; the heartbeat reads 204 ok, 403 replaced, anything else failed', async () => {
        answers.push(json(429, {}), new Response(null, { status: 204 }))
        expect(await runnerHeartbeat('UTC')).toBe('ok')
        expect(seen).toHaveLength(2)
        answers.push(json(403, { code: 'replaced' }))
        expect(await runnerHeartbeat('UTC')).toBe('replaced')
        answers.push(json(403, { code: 'other' }))
        expect(await runnerHeartbeat('UTC')).toBe('failed')
        answers.push(json(500, {}))
        expect(await runnerHeartbeat('UTC')).toBe('failed')
        setNodeRunnerTransportForTests({ fetch: async () => { throw new Error('down') }, authHeader: async () => 'auth' })
        expect(await runnerHeartbeat('UTC')).toBe('failed')
    })

    test('the outbox calls build the routes the server defines', async () => {
        answers.push(json(200, { stored: true }))
        const headerLine = JSON.stringify({ v: 1, key: 'k' })
        const appended = await outboxAppend(headerLine, 'AAAA')
        expect(appended).toEqual({ status: 200, body: { stored: true } })
        expect(seen[0].url).toBe('/api/schedule/outbox')
        expect(seen[0].init.method).toBe('POST')
        expect(JSON.parse(String(seen[0].init.body))).toEqual({ header: headerLine, body64: 'AAAA' })
        await outboxList({ cursor: 'c 1', limit: 5, cls: 'deliver' })
        expect(seen[1].url).toBe('/api/schedule/outbox?cursor=c%201&limit=5&class=deliver')
        await outboxList()
        expect(seen[2].url).toBe('/api/schedule/outbox')
        await outboxBody('abc', 10, 20)
        expect(seen[3].url).toBe('/api/schedule/outbox/abc/body?offset=10&len=20')
        await outboxConsume('abc', 'deliver', 3)
        expect(seen[4].url).toBe('/api/schedule/outbox/abc?as=deliver&restoreGen=3')
        expect(seen[4].init.method).toBe('DELETE')
    })

    test('a request that outlasts the timeout rejects', async () => {
        vi.useFakeTimers()
        setNodeRunnerTransportForTests({
            fetch: (_url, init) => new Promise<Response>((_resolve, reject) => { init.signal?.addEventListener('abort', () => reject(new Error('aborted'))) }),
            authHeader: async () => 'auth',
            timeoutMs: 1000,
        })
        const pending = expect(runnerGet()).rejects.toThrow('aborted')
        await vi.advanceTimersByTimeAsync(1000)
        await pending
    })
})

describe('the pauses seam of the booted runner', () => {
    /** Boots the bound runner and answers the seams it built. */
    async function bootedSeams(): Promise<Partial<ScheduledRunSeams>> {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await scheduledRunsAtBoot()
        await flush()
        return runner.seams[0] as Partial<ScheduledRunSeams>
    }

    test('the boot supplies the pauses member', async () => {
        const booted = await bootedSeams()
        expect(Object.keys(booted.nodeRunner!).sort()).toEqual(['append', 'baselineStamp', 'outboxFull', 'pauses', 'plugins', 'restoreGen', 'waitingReplies'])
    })

    test('the booted reader lists, reads the bodies and then proves the tree; a refusal gives none and a failure no answer', async () => {
        const booted = await bootedSeams()
        await setup()
        recordBootBaseline({ stamp: 'stamp-1' })
        const header = {
            v: 1, kind: 'reply', key: 'k1', restoreGen: 0, at: 1, bodyBytes: 2,
            blob: { kind: 'sched', v: 1, id: 'r1', slot: 's', slotAt: 7, conversationId: 'c1', stamp: 'stamp-1', text: 'message', readRule: { kind: 'node-text', v: 1, usage: null } },
        }
        net.outbox = { status: 200, list: { restoreGen: 0, next: null, items: [{ key: 'k1', class: 'deliver', header }] }, body: { b64: 'aGk=', total: 2 } }
        net.urls.length = 0
        const read = booted.nodeRunner!.waitingReplies!
        expect((await read('c1'))?.map((reply) => [reply.key, reply.pair?.assistant.content])).toEqual([['k1', 'hi']])
        expect(net.urls).toEqual(['GET /api/schedule/outbox?limit=64&class=deliver', 'GET /api/schedule/outbox/k1/body?offset=0&len=65536', 'PROOF'])

        net.outbox = { status: 403, list: { code: 'schedule-runner-refused' }, body: null }
        expect(await read('c1')).toEqual([])
        net.outbox = { status: 500, list: {}, body: null }
        expect(await read('c1')).toBeNull()
        resetBootBaselineForTests()
    })

    // The probe holds back the page's reload, so a ticket it cannot see lets the reload cut an approved change or a continued run.
    test('the page probe reads a ticket the pause seam holds as held, until its release', async () => {
        net.pauseCaps = true
        const booted = await bootedSeams()
        const pauses = await booted.nodeRunner!.pauses!()
        expect(pauses).not.toBeNull()
        const ticket = { id: 'r1', slot: 's', slotAt: 7 }
        expect(page.probe?.()).toBe(false)
        pauses!.hold(ticket, () => { })
        expect(page.probe?.()).toBe(true)
        pauses!.release(ticket)
        expect(page.probe?.()).toBe(false)
    })

    /**
     * One pass of the real runner over the booted seams, for an entry that says `pause`. The request plays a file write no saved
     * permission covers: it is put to the run's approver when the run has one.
     */
    async function runPausingEntry(capable: boolean) {
        const booted = await bootedSeams()
        net.pauseCaps = capable
        const harness = await setup({
            itemExtra: { tools: true, onException: 'pause', pauseHours: 5 }, auth: { tools: true, files: true },
            conversationExtra: { assistantId: ASSISTANT },
        })
        ;(DBState.db as unknown as { utilityAssistants: unknown[] }).utilityAssistants = [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Fixer' }]
        // The claim and the ledger are the harness's own, in its store; the boot's seams keep talking to the server.
        env.store = harness.store
        env.kind = 'tauri'
        const runs: LoopRun[] = []
        const request = vi.fn(async (_copy: unknown, rest: { previewBody?: boolean }) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            await runs[0].approve?.({
                kind: 'tool',
                call: { name: 'folder_write', url: 'internal:folder', cap: 'folder-write', args: { path: 'a.txt', text: 'new' }, pre: 'absent' },
                request: {
                    tool: 'folder_write', url: 'internal:folder', summary: 'write a.txt', kind: 'mutating',
                    view: { action: [], instructionTarget: false, replacement: null, offerAlways: false },
                },
            }, { signal: null })
            return { type: 'success', result: 'Good morning!' }
        })
        const scheduled = createScheduledRunner({
            ...harness.seams,
            ...booted,
            storeKind: async () => 'node',
            request: request as unknown as ScheduledRunSeams['request'],
            loopFor: (run) => {
                runs.push(run)
                return Promise.resolve({ state: newToolLoop(run.signal), executedTool: () => false })
            },
            // The stamp is the page load's, which no boot of a store recorded here.
            nodeRunner: { ...booted.nodeRunner!, baselineStamp: () => ({ known: true, stamp: 'stamp-1' }) },
        })
        await scheduled.trigger()
        scheduled.stop()
        return { runs, harness }
    }

    const pauseRequests = (): string[] => net.urls.filter((line) => line.includes('/api/schedule/pauses'))

    test('a file write of an entry that says pause is stored on the server', async () => {
        const { runs, harness } = await runPausingEntry(true)

        expect(runs.map((run) => [run.policy, typeof run.approve])).toEqual([['deny', 'function']])
        expect(pauseRequests()).toContain('POST /api/schedule/pauses')
        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
    })

    test('without the capability the entry runs as deny, with no approver and no pause request', async () => {
        const { runs, harness } = await runPausingEntry(false)

        expect(runs.map((run) => [run.policy, run.approve])).toEqual([['deny', undefined]])
        expect(harness.ledger()).toMatchObject({ state: 'done' })
        expect(pauseRequests()).toEqual([])
        expect(net.urls).toContain('POST /api/schedule/outbox')
    })
})

describe('the heartbeat watches the plugins allowed on the server', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }) })

    const store = (): { files: Map<string, Uint8Array> } => env.store as { files: Map<string, Uint8Array> }
    const changeFile = (): void => { store().files.set(RUNNER_PLUGINS_KEY, new TextEncoder().encode('{"v":1,"plugins":{}}')) }
    async function beat(): Promise<void> {
        vi.advanceTimersByTime(30_000)
        await flush()
    }
    async function boot(): Promise<void> {
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await loadRunnerPlugins()
        await scheduledRunsAtBoot()
        await flush()
    }

    test('an unchanged file asks for no reload, a changed one asks for the idle reload', async () => {
        await boot()
        await beat()
        expect(page.requestRunnerReload).not.toHaveBeenCalled()

        changeFile()
        await beat()

        expect(page.requestRunnerReload).toHaveBeenCalledWith('idle')
    })

    test('a blocked page is not asked to reload', async () => {
        await boot()
        page.state = 'blocked'
        changeFile()

        await beat()

        expect(page.requestRunnerReload).not.toHaveBeenCalled()
    })

    test('a replaced runner is not asked to reload', async () => {
        await boot()
        net.heartbeatStatus = 403
        changeFile()

        await beat()
        await beat()

        expect(runner.stop).toHaveBeenCalled()
        expect(page.requestRunnerReload).not.toHaveBeenCalled()
    })
})

describe('the runner asks before it claims whether a plugin may run', () => {
    const MODEL = 'pluginmodel:::echo'
    const PLUGIN = { name: 'echo', script: '//@name echo' }
    const files = (): Map<string, Uint8Array> => (env.store as { files: Map<string, Uint8Array> }).files
    const changeFile = (): void => { files().set(RUNNER_PLUGINS_KEY, new TextEncoder().encode('{"v":1,"plugins":{}}')) }

    /** Allows `script` as the user's own page stores it, then loads it as the runner page does. */
    async function boot(permissions: ('provider' | 'db')[] | null = ['provider'], script = PLUGIN.script) {
        if (permissions !== null) {
            page.isRunner = false
            const hash = await sha256Hex(new TextEncoder().encode(script))
            expect(await allowRunnerPlugin(hash, { name: PLUGIN.name, permissions, edits: false })).toBe('saved')
            page.isRunner = true
        }
        writeStateDoc(net.server.dir, 1, { v: 1, runs: { on: true } })
        await loadRunnerPlugins()
        await scheduledRunsAtBoot()
        await flush()
        const node = (runner.seams[0] as ScheduledRunSeams).nodeRunner!
        return (modelId: string | null) => node.plugins(modelId)
    }
    const registered = () => providers.pluginOfModel.mockImplementation((modelId) => (modelId === MODEL ? PLUGIN : null))

    test('an allowed script that registered the provider goes; an ordinary model goes; nothing reloads', async () => {
        registered()
        const plugins = await boot()

        expect(await plugins(MODEL)).toBe('go')
        expect(await plugins(null)).toBe('go')
        expect(page.requestRunnerReload).not.toHaveBeenCalled()
    })

    test.each<[string, ('provider' | 'db')[] | null, string]>([
        ['is not on the list', null, PLUGIN.script],
        ['has no provider permission', ['db'], PLUGIN.script],
        ['is allowed for another script', ['provider'], '//@name echo 2'],
    ])('a plugin that %s is refused', async (_label, permissions, script) => {
        registered()
        const plugins = await boot(permissions, script)

        expect(await plugins(MODEL)).toBe('refused')
    })

    test('a provider nobody registered is waited for during 2 minutes from the boot, then refused', async () => {
        const start = Date.now()
        const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
        const plugins = await boot()

        clock.mockReturnValue(start + 119_000)
        expect(await plugins(MODEL)).toBe('later')
        clock.mockReturnValue(start + 121_000)
        expect(await plugins(MODEL)).toBe('refused')
    })

    test('a changed list leaves every model for later and asks for the idle reload', async () => {
        registered()
        const plugins = await boot()
        changeFile()

        expect(await plugins(null)).toBe('later')
        expect(await plugins(MODEL)).toBe('later')
        expect(page.requestRunnerReload).toHaveBeenCalledWith('idle')
    })

    test('a blocked page with a changed list is not asked to reload', async () => {
        const plugins = await boot()
        page.state = 'blocked'
        changeFile()

        expect(await plugins(null)).toBe('later')
        expect(page.requestRunnerReload).not.toHaveBeenCalled()
    })

    test('a list that cannot be read holds back a plugin model only', async () => {
        registered()
        const plugins = await boot()
        vi.spyOn(env.store as ByteStore, 'read').mockRejectedValue(new Error('offline'))

        expect(await plugins(MODEL)).toBe('later')
        expect(await plugins(null)).toBe('go')
    })

    test('a check that throws leaves a plugin model for later', async () => {
        providers.pluginOfModel.mockImplementation(() => { throw new Error('boom') })
        const plugins = await boot()

        expect(await plugins(MODEL)).toBe('later')
    })
})
