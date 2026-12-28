// @vitest-environment jsdom

/**
 * The scheduled-run commands on a Node page whose server has a paired runner: after the server answers that no runner is paired
 * any more, the commands that arm or enable something (create, edit, resume, switch on) refuse with `unpaired` and write nothing,
 * while the commands that only reduce what runs (delete, pause, switch off, Stop, the limits) still go through, and a failed
 * status read proceeds to the write. REAL: the commands, the note module, the Node state backend and the state server modules
 * behind a route-shaped fetch. MOCKED: the store kind, the model request, the save loop and the transport's `runnerGet`.
 * The mutants "the pre-check is skipped in createRun", "a failed read refuses" and "the pre-check is added to delete or
 * pause" turn these red.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { RunnerStatus } from '../nodeRunnerTransport'
import { cleanupTempDirs, createStateRig, stateModule, type StateRig } from '../../../../storage/tests/scheduleTestHarness'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

const status = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../nodeRunnerTransport', () => ({ runnerGet: status.get }))
// The page's own zone is pinned, so no row depends on the host's zone.
vi.mock('../remindRuntime', async (importOriginal) => ({ ...(await importOriginal<typeof import('../remindRuntime')>()), localZone: () => 'UTC' }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => { }),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => false,
    isSaveLoopParked: () => false,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { readNodeRunnerNote, resetNodeRunnerNoteForTests } from '../nodeRunnerNote'
import { localZone } from '../remindRuntime'
import { createRun, deleteRun, editRun, listRuns, saveRunCaps, setRunPaused, setScheduleSwitch, stopRun, type RunDeps } from '../runCommands'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import { resetScheduleStateForTests } from '../scheduleState'
import { NOW, buildWorld, listOf, viewOf } from './runCommandsFixture'

type Req = { method: string, body: unknown }

const net = { server: null as unknown as StateRig, requests: [] as Req[] }
const json = (code: number, body: unknown): Response => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        return json(200, { checkOnly: true, scheduleState: 1, scheduleLock: 1, scheduleRunner: true })
    }
    const body: unknown = init.body === undefined ? null : JSON.parse(String(init.body))
    net.requests.push({ method: init.method ?? 'GET', body })
    if (init.method === 'PUT') {
        const parsed = stateModule.parsePutBody(body)
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(Object.fromEntries(target.searchParams))
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

const puts = (): number => net.requests.filter((req) => req.method === 'PUT').length
const paired = (extra: Partial<RunnerStatus> = {}): RunnerStatus => ({
    paired: true, holder: true, isMe: false, outboxFull: false, zone: 'UTC', heartbeatAgeMs: 1000, ...extra,
})

let ids = 0
const deps = (): Partial<RunDeps> => ({ now: () => NOW, zone: () => 'UTC', newId: () => `run${++ids}` })
const INPUT = { conversationId: 'c1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }
const CAPS = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 3, lateMinutes: 15 }

beforeEach(() => {
    buildWorld()
    rig.kind = 'node'
    rig.store = createMemoryByteStore()
    net.server = createStateRig()
    net.server.lease.ensure()
    net.requests.length = 0
    ids = 0
    status.get.mockReset()
    status.get.mockResolvedValue(paired())
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    resetNodeRunnerNoteForTests()
    resetNodeRunnerGateForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    setNodeRunnerGateForTests(true)
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    resetNodeRunnerGateForTests()
    resetNodeRunnerNoteForTests()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    setPageStorageMode({ kind: 'unset' })
    cleanupTempDirs()
})

describe('T4-9 the pre-check on a Node page', () => {
    test('control: with a runner paired a run is created, so the refusals below are not a broken fixture', async () => {
        const created = await createRun(INPUT, deps())
        expect(created).toMatchObject({ ok: true })
        expect(listOf()).toHaveLength(1)
        expect(puts()).toBeGreaterThan(0)
    })

    test('after unpairing, create, edit, resume and switch-on answer unpaired and write nothing', async () => {
        const created = await createRun(INPUT, deps())
        expect(created.ok).toBe(true)
        const id = (created as { id: string }).id
        expect(await setRunPaused(viewOf(id), true)).toEqual({ ok: true })
        const before = { puts: puts(), items: JSON.stringify(listOf()) }
        status.get.mockResolvedValue(paired({ paired: false }))

        expect(await createRun({ ...INPUT, text: 'Another' }, deps())).toMatchObject({ ok: false, reason: 'unpaired' })
        expect(await editRun(viewOf(id), { text: 'Edited', h: 14, m: 0, repeat: { kind: 'daily' } }, deps())).toMatchObject({ ok: false, reason: 'unpaired' })
        expect(await setRunPaused(viewOf(id), false)).toMatchObject({ ok: false, reason: 'unpaired' })
        expect(await setScheduleSwitch(true)).toMatchObject({ ok: false, reason: 'unpaired' })

        expect(puts()).toBe(before.puts)
        expect(JSON.stringify(listOf())).toBe(before.items)
    })

    test('after unpairing, delete, pause, switch-off, Stop and the limits still go through', async () => {
        const created = await createRun(INPUT, deps())
        const id = (created as { id: string }).id
        const second = await createRun({ ...INPUT, text: 'Second' }, deps())
        const secondId = (second as { id: string }).id
        expect(await setScheduleSwitch(true)).toEqual({ ok: true })
        status.get.mockResolvedValue(paired({ paired: false }))
        const reads = status.get.mock.calls.length

        expect(await setRunPaused(viewOf(id), true)).toEqual({ ok: true })
        const putsBefore = puts()
        expect(await setScheduleSwitch(false)).toEqual({ ok: true })
        expect(puts()).toBeGreaterThan(putsBefore)
        expect(await saveRunCaps(CAPS)).toEqual({ ok: true })
        expect(await stopRun(id)).toEqual({ ok: true })
        expect(await deleteRun(viewOf(secondId))).toEqual({ ok: true })
        expect(listOf()).toHaveLength(1)
        expect(status.get.mock.calls.length).toBe(reads)
    })

    test('a failed status read proceeds to the write', async () => {
        status.get.mockResolvedValue(null)
        expect(await createRun(INPUT, deps())).toMatchObject({ ok: true })
        status.get.mockRejectedValue(new Error('down'))
        expect(await createRun({ ...INPUT, text: 'Again' }, deps())).toMatchObject({ ok: true })
        expect(listOf()).toHaveLength(2)
    })

    test('a closed gate makes no status read: the run is saved unarmed, as on any server that cannot arm', async () => {
        setNodeRunnerGateForTests(false)
        const created = await createRun(INPUT, deps())
        expect(created).toMatchObject({ ok: true, armed: false })
        expect(status.get).not.toHaveBeenCalled()
    })
})

/**
 * The zone a Node page reads times in is the runner's, from the status read the command makes first. Default zone deps, the
 * page's own zone pinned to UTC, and a fixed clock of 2026-06-01T12:00Z: no row reads the host's zone. The mutants "the default
 * zone ignores the note cache" and "the pre-check runs after the field check" turn these red.
 */
describe('T4-23 and T4-24 the server zone on a Node page', () => {
    const CLOCK = Date.UTC(2026, 5, 1, 12, 0)
    const clock = (): Partial<RunDeps> => ({ now: () => CLOCK, newId: () => `run${++ids}` })

    beforeAll(() => {
        expect(localZone()).toBe('UTC')
        for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Seoul']) {
            expect(zone).not.toBe(localZone())
        }
    })

    test('T4-23 a once run already past in the server zone is refused, and one still ahead there is saved, though the page clock says the opposite', async () => {
        status.get.mockResolvedValue(paired({ zone: 'Pacific/Kiritimati' }))
        // 20:00 on 2026-06-01 in Kiritimati (UTC+14) is 06:00Z, before the clock; read in UTC it would be eight hours ahead.
        expect(await createRun({ ...INPUT, h: 20, m: 0, repeat: { kind: 'once', date: '2026-06-01' } }, clock())).toMatchObject({ ok: false, reason: 'past' })
        expect(listOf()).toHaveLength(0)

        resetNodeRunnerNoteForTests()
        status.get.mockResolvedValue(paired({ zone: 'Pacific/Pago_Pago' }))
        // 05:00 on 2026-06-01 in Pago Pago (UTC-11) is 16:00Z, ahead of the clock; read in UTC it would be seven hours past.
        expect(await createRun({ ...INPUT, h: 5, m: 0, repeat: { kind: 'once', date: '2026-06-01' } }, clock())).toMatchObject({ ok: true })
        expect(listOf()).toHaveLength(1)
    })

    test('with no answered zone the page zone validates, as before', async () => {
        status.get.mockResolvedValue(null)
        expect(await createRun({ ...INPUT, h: 5, m: 0, repeat: { kind: 'once', date: '2026-06-01' } }, clock())).toMatchObject({ ok: false, reason: 'past' })
        expect(await createRun({ ...INPUT, h: 20, m: 0, repeat: { kind: 'once', date: '2026-06-01' } }, clock())).toMatchObject({ ok: true })
    })

    test('T4-24 the next run is the instant of the wall time in the server zone', async () => {
        status.get.mockResolvedValue(paired({ zone: 'Asia/Seoul' }))
        expect(await createRun({ ...INPUT, h: 9, m: 0 }, clock())).toMatchObject({ ok: true })
        await readNodeRunnerNote()
        const listing = await listRuns(clock())
        expect(listing.entries).toHaveLength(1)
        expect(listing.entries[0].nextAt).toBe(Date.UTC(2026, 5, 2, 0, 0))
    })

    test('a zone this page cannot use leaves the page zone in force', async () => {
        status.get.mockResolvedValue(paired({ zone: 'Not/AZone' }))
        expect(await createRun({ ...INPUT, h: 5, m: 0, repeat: { kind: 'once', date: '2026-06-01' } }, clock())).toMatchObject({ ok: false, reason: 'past' })
    })
})
