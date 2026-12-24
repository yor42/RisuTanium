// @vitest-environment jsdom

/**
 * T4-33 Stop for a run the server's runner holds, end to end over the Node state file (the real S1 server modules behind a
 * route-shaped fetch): the runner-owner port claims a slot, the viewer's listing shows it as claimed, stopRun writes the Stop
 * mark for that slot and instant, and the runner's own poll, holding that ticket, aborts it as cancelled. The abort is observed
 * only through the poll's abort spy: stopRun also aborts the page's own registry, which would hide a missing mark.
 * MOCKED: the store kind, the model request, the save loop. The mutant "Stop on a Node page writes no mark" turns it red.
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
import { createRun, listRuns, stopRun, type RunDeps } from '../runCommands'
import { startRunnerPoll } from '../nodeRunnerPoll'
import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import type { ScheduleOwner } from '../scheduleLedger'
import { resetScheduleStateForTests } from '../scheduleState'
import { readNodeStateDoc, resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import { NOW, buildWorld } from './runCommandsFixture'

type Req = { method: string }
type Doc = Record<string, unknown>

const net = { server: null as unknown as StateRig, requests: [] as Req[], failReads: false }
const json = (code: number, body: unknown): Response => new Response(JSON.stringify(body), { status: code, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        return json(200, { checkOnly: true, scheduleState: 1, scheduleLock: 1, scheduleRunner: true })
    }
    const body: unknown = init.body === undefined ? null : JSON.parse(String(init.body))
    net.requests.push({ method: init.method ?? 'GET' })
    if (net.failReads && init.method !== 'PUT') {
        return json(500, {})
    }
    if (init.method === 'PUT') {
        const parsed = stateModule.parsePutBody(body)
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(Object.fromEntries(target.searchParams))
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}


const file = (): { rev: number, doc: Doc } => JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc }

const RUNNER: ScheduleOwner = { host: 'node', incarnation: 'runner-1', instance: 'runner-1' }
const S1 = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
const INPUT = { conversationId: 'c1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }

let ids = 0
let runner: ScheduleClaimPort
const deps = (): Partial<RunDeps> => ({ now: () => NOW, zone: () => 'UTC', newId: () => `run${++ids}` })

beforeEach(async () => {
    buildWorld()
    rig.kind = 'node'
    rig.store = createMemoryByteStore()
    net.server = createStateRig()
    net.server.lease.ensure()
    net.requests.length = 0
    ids = 0
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    resetNodeRunnerGateForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    setNodeRunnerGateForTests(true)
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    expect(await createRun(INPUT, deps())).toMatchObject({ ok: true })
    const answer = net.server.state.put({ kind: 'change', ifRev: file().rev, writeId: 'f'.repeat(32), doc: { v: 1, arms: { run1: ARM }, runs: { on: true } } })
    expect(answer.status).toBe(200)
    runner = createStateFileClaimPort({ now: () => NOW, owner: RUNNER })
})

afterEach(() => {
    resetNodeRunnerGateForTests()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    setPageStorageMode({ kind: 'unset' })
    vi.restoreAllMocks()
    cleanupTempDirs()
})

describe('T4-33 Stop for a server-held run', () => {
    test('the listing shows the claim, Stop marks that slot, and the runner poll holding the ticket aborts it', async () => {
        const claim = await runner.claim({ id: 'run1', ...S1, armHash: 'H' })
        expect(claim).toMatchObject({ ok: true })
        if (claim.ok === false) {
            return
        }
        const listing = await listRuns(deps())
        expect(listing.entries.find((entry) => entry.fields?.id === 'run1')?.last).toMatchObject({ state: 'claimed', slot: S1.slot })

        expect(await stopRun('run1')).toEqual({ ok: true })
        expect(file().doc.cancels).toEqual({ run1: { slot: S1.slot, slotAt: S1.slotAt } })

        const abort = vi.fn()
        const stop = startRunnerPoll({
            held: () => [{ id: 'run1', slot: claim.ticket.slot, slotAt: claim.ticket.slotAt }],
            read: readNodeStateDoc,
            abort,
            intervalMs: 5,
        })
        try {
            await vi.waitFor(() => expect(abort).toHaveBeenCalledWith('cancelled', ['run1']))
        } finally {
            stop()
        }
    })

    test('a poll holding another slot of that run is not aborted by the mark', async () => {
        const claim = await runner.claim({ id: 'run1', ...S1, armHash: 'H' })
        expect(claim).toMatchObject({ ok: true })
        expect(await stopRun('run1')).toEqual({ ok: true })
        const abort = vi.fn()
        const stop = startRunnerPoll({
            held: () => [{ id: 'run1', slot: 'another-slot', slotAt: S1.slotAt + 1 }],
            read: readNodeStateDoc,
            abort,
            intervalMs: 5,
        })
        try {
            await new Promise((resolve) => setTimeout(resolve, 60))
            expect(abort).not.toHaveBeenCalled()
        } finally {
            stop()
        }
    })
})
