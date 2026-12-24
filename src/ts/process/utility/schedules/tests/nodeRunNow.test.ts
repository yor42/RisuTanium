// @vitest-environment jsdom

/**
 * Run now on a Node page: the attended page has no claim port, so with the gate open `runNow` snapshots and records through the
 * Node state file (the real S1 server modules behind a route-shaped fetch). T4-19: the open gate lets it send once and write one
 * `done`/`by-you` entry; a closed gate answers `not-ready` with no request; a failed first request does not strand a later tap.
 * T4-21: a skip the runner writes as `runner-plugin-model` is listed and offered, a later runner claim of that slot is
 * `resolved`, and a runner claim of the next slot during the send makes the record `resolved` and the person told so.
 * REAL: the commands, the runner-owner state-file port, the eligibility and the Node backend. MOCKED: the store kind, the model
 * request and the save loop. The mutants "runNowPort ignores the gate", "runNowPort is null on a Node viewer" and "the skip
 * list lacks runner-plugin-model" turn these red.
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
import type { SendResult } from '../../utilityConversation.svelte'
import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { createRun, listRuns, runNow, type RunDeps, type RunListEntry } from '../runCommands'
import { runNowOutcome } from '../runNowAction'
import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import type { ScheduleOwner } from '../scheduleLedger'
import { runNowEligibility } from '../scheduleRunNow'
import { resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import { language } from '../../../../../lang'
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

const puts = (): number => net.requests.filter((req) => req.method === 'PUT').length
const file = (): { rev: number, doc: Doc } => JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc }
const ledger = (): Record<string, Doc> => file().doc.ledger as Record<string, Doc>

const RUNNER: ScheduleOwner = { host: 'node', incarnation: 'runner-1', instance: 'runner-1' }
const S1 = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const S2 = { slot: '2026-12-19T11:59:30', slotAt: NOW - 30_000 }
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
const SENT: SendResult = { status: 'sent', saved: true }
const INPUT = { conversationId: 'c1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }
const text = language.scheduledRuns

let ids = 0
let runner: ScheduleClaimPort
const deps = (): Partial<RunDeps> => ({ now: () => NOW, zone: () => 'UTC', newId: () => `run${++ids}` })

/** The state file as the runner leaves it: the item's arm replaced by a known one, the switch on, no ledger entry yet. */
function runnerDoc(extra: Doc = {}): void {
    const current = file()
    const answer = net.server.state.put({ kind: 'change', ifRev: current.rev, writeId: 'f'.repeat(32), doc: { v: 1, arms: { run1: ARM }, runs: { on: true }, ...extra } })
    expect(answer.status).toBe(200)
}

function target(state: 'missed' | 'skipped' = 'skipped', reason: string | null = 'runner-plugin-model') {
    return { id: 'run1', conversationId: 'c1', text: 'Check the plants', ...S1, state, reason }
}

beforeEach(async () => {
    buildWorld()
    rig.kind = 'node'
    rig.store = createMemoryByteStore()
    net.server = createStateRig()
    net.server.lease.ensure()
    net.requests.length = 0
    net.failReads = false
    ids = 0
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    resetNodeRunnerGateForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
    setNodeRunnerGateForTests(true)
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    expect(await createRun(INPUT, deps())).toMatchObject({ ok: true })
    runnerDoc()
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

async function skipped(reason = 'runner-plugin-model'): Promise<void> {
    const result = await runner.recordOutcome({ id: 'run1', ...S1, state: 'skipped', reason })
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true })
}

describe('T4-19 Run now through the Node state file', () => {
    test('with the gate open: one send, then one PUT that writes the entry done by you', async () => {
        await skipped('paused')
        const before = puts()
        const send = vi.fn(async (): Promise<SendResult> => {
            expect(ledger().run1).toMatchObject({ state: 'skipped', reason: 'paused' })
            return SENT
        })
        await expect(runNow(target('skipped', 'paused'), send)).resolves.toEqual({ ok: true, already: false })
        expect(send).toHaveBeenCalledTimes(1)
        expect(puts() - before).toBe(1)
        expect(ledger().run1).toMatchObject({ slot: S1.slot, state: 'done', reason: 'by-you', at: expect.any(Number) })
    })

    test('no viewer boot ran on this page and a failed read does not strand it: the refusal is the stores, the next tap goes through', async () => {
        await skipped('paused')
        net.failReads = true
        const send = vi.fn(async (): Promise<SendResult> => SENT)
        const first = await runNow(target('skipped', 'paused'), send)
        expect(first).toMatchObject({ ok: false, sent: false })
        expect(first).not.toMatchObject({ reason: 'not-ready' })
        expect(send).not.toHaveBeenCalled()
        net.failReads = false
        await expect(runNow(target('skipped', 'paused'), send)).resolves.toEqual({ ok: true, already: false })
        expect(send).toHaveBeenCalledTimes(1)
    })

    test('with the gate closed: not-ready, no request, nothing sent', async () => {
        await skipped('paused')
        setNodeRunnerGateForTests(false)
        net.requests.length = 0
        const send = vi.fn(async (): Promise<SendResult> => SENT)
        await expect(runNow(target('skipped', 'paused'), send)).resolves.toEqual({ ok: false, sent: false, reason: 'not-ready' })
        expect(send).not.toHaveBeenCalled()
        expect(net.requests).toHaveLength(0)
    })
})

describe('T4-21 a runner-plugin-model skip', () => {
    async function listedRow(): Promise<RunListEntry> {
        const listing = await listRuns(deps())
        const row = listing.entries.find((entry) => entry.fields?.id === 'run1')
        expect(row).toBeDefined()
        return row as RunListEntry
    }

    test('the viewer lists the runner\'s skip and offers Run now; the send happens once and the slot is marked by you', async () => {
        await skipped()
        const row = await listedRow()
        expect(row.last).toMatchObject({ state: 'skipped', reason: 'runner-plugin-model' })
        expect(runNowEligibility(row)).toMatchObject({ ok: true })
        const send = vi.fn(async (): Promise<SendResult> => SENT)
        await expect(runNow(target(), send)).resolves.toEqual({ ok: true, already: false })
        expect(send).toHaveBeenCalledTimes(1)
        expect(ledger().run1).toMatchObject({ state: 'done', reason: 'by-you' })
    })

    test('a later runner claim of that slot is resolved: the runner does not run what the person ran', async () => {
        await skipped()
        await runNow(target(), vi.fn(async () => SENT))
        const claim = await runner.claim({ id: 'run1', ...S1, armHash: 'H' })
        expect(claim).toMatchObject({ ok: false, reason: 'resolved' })
    })

    test('the runner claiming the next slot during the send makes the record resolved, and the person is told', async () => {
        await skipped()
        let claimed: unknown = null
        const result = await runNow(target(), async () => {
            claimed = await runner.claim({ id: 'run1', ...S2, armHash: 'H' })
            return SENT
        })
        expect(claimed).toMatchObject({ ok: true })
        expect(result).toEqual({ ok: false, sent: true, reason: 'not-recorded', code: 'resolved' })
        expect(runNowOutcome(result, 'opened')).toEqual({ kind: 'note', text: text.runNowSentSettled })
        expect(ledger().run1).toMatchObject({ slot: S2.slot, state: 'claimed' })
    })
})
