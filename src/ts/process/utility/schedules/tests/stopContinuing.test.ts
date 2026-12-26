// @vitest-environment jsdom

/**
 * Stop of a run that went on after a person's answer. The ledger holds no claim for it, so the mark names the slot of its
 * question, and only while a fresh read of the question says it is still going on. REAL: the commands, the Node state file
 * over the real server modules behind a route-shaped fetch, the day charge and the question's reader. FAKE: the route of one
 * waiting call, which answers what a row says.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanupTempDirs, createStateRig, statePathOf, stateModule, type StateRig } from '../../../../storage/tests/scheduleTestHarness'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => rig.kind,
    }
})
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
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { createRun, stopRun, type RunDeps } from '../runCommands'
import { chargeScheduleDay } from '../scheduleClaimPort'
import { resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import { NOW, buildWorld } from './runCommandsFixture'

type Doc = Record<string, unknown>

const net = { server: null as unknown as StateRig, question: { status: 200, state: 'continuing' }, read: [] as string[] }
const json = (code: number, body: unknown): Response => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        return json(200, { checkOnly: true, scheduleState: 1, scheduleLock: 1, scheduleRunner: true })
    }
    const body: unknown = init.body === undefined ? null : JSON.parse(String(init.body))
    if (init.method === 'PUT') {
        const parsed = stateModule.parsePutBody(body)
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(Object.fromEntries(target.searchParams))
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

async function questionFetch(url: string): Promise<Response> {
    if (url.startsWith('/api/schedule/pauses')) {
        net.read.push(url)
    }
    return json(net.question.status, net.question.status === 200 ? { class: 'live', restoreGen: 0, state: net.question.state } : {})
}

const file = (): { rev: number, doc: Doc } => JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc }

const SLOT = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const WAITING = { key: 'k1', ...SLOT }

beforeEach(async () => {
    buildWorld()
    rig.kind = 'node'
    rig.store = createMemoryByteStore()
    net.server = createStateRig()
    net.server.lease.ensure()
    net.question = { status: 200, state: 'continuing' }
    net.read.length = 0
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    resetNodeRunnerGateForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    setNodeRunnerTransportForTests({ fetch: questionFetch, authHeader: async () => 'auth' })
    setNodeRunnerGateForTests(true)
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    const deps: Partial<RunDeps> = { now: () => NOW, zone: () => 'UTC', newId: () => 'run1' }
    expect(await createRun({ conversationId: 'c1', text: 'Check', h: 13, m: 0, repeat: { kind: 'daily' } }, deps)).toMatchObject({ ok: true })
})

afterEach(() => {
    resetNodeRunnerGateForTests()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    setNodeRunnerTransportForTests(null)
    setPageStorageMode({ kind: 'unset' })
    vi.restoreAllMocks()
    cleanupTempDirs()
})

describe('T42 Stop of a run that went on', () => {
    test('marks the slot of the question although the ledger holds no claim', async () => {
        expect(file().doc.ledger).toBeUndefined()

        expect(await stopRun('run1', WAITING)).toEqual({ ok: true })

        expect(net.read).toEqual(['/api/schedule/pauses/k1'])
        expect(file().doc.cancels).toEqual({ run1: SLOT })
    })

    test.each([
        ['waiting', 200, 'waiting'], ['answered', 200, 'answered'], ['resuming', 200, 'resuming'], ['gone', 404, ''],
    ])('a question that is %s writes nothing', async (_name, status, state) => {
        net.question = { status, state }
        const before = file().rev

        expect(await stopRun('run1', WAITING)).toEqual({ ok: true })

        expect(file().rev).toBe(before)
        expect(file().doc.cancels).toBeUndefined()
    })

    test('a read without a clear answer is a failure the row shows, and writes nothing', async () => {
        net.question = { status: 500, state: '' }

        expect(await stopRun('run1', WAITING)).toMatchObject({ ok: false, reason: 'store-refused' })

        expect(file().doc.cancels).toBeUndefined()
    })

    test('the end of the part removes this mark, not another slot\'s, and the first charge keeps it', async () => {
        expect(await stopRun('run1', WAITING)).toEqual({ ok: true })

        await chargeScheduleDay({ id: 'run1', ...SLOT }, 0, false, () => NOW)
        expect(file().doc.cancels).toEqual({ run1: SLOT })

        await chargeScheduleDay({ id: 'run1', slot: 'another-slot', slotAt: SLOT.slotAt + 1 }, 5, true, () => NOW)
        expect(file().doc.cancels).toEqual({ run1: SLOT })

        await chargeScheduleDay({ id: 'run1', ...SLOT }, 5, true, () => NOW)
        expect(file().doc.cancels).toBeUndefined()
    })

    test('Stop without a question marks only a claimed slot, as before', async () => {
        expect(await stopRun('run1')).toEqual({ ok: true })

        expect(net.read).toEqual([])
        expect(file().doc.cancels).toBeUndefined()
    })
})
