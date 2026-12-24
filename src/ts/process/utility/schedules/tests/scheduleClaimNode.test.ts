// @vitest-environment jsdom
/**
 * The claim port, the claim registry and the run commands over the Node server file (the real S1 server modules behind a
 * route-shaped transport). T2-2: a step that loses its compare-and-set runs again, so each closure accumulator is empty when a
 * decide starts. T2-S: the settle and both conversions remove the Stop mark of their own slot and no other. T2-3: two pages
 * claiming one slot through one server file get one grant. T2-C: in production the Node commands answer `unsupported` without a
 * request. The mutants "claim `dropped` not reset", "recordOutcome `dropped` not reset", "resolveAbandonedClaims `settled` not
 * reset", "convertStrandedClaims `reports` not reset", "settle keeps the mark", "a conversion keeps the mark", "a mark removed
 * whatever its slot", "PUT without ifRev" and "the Node command gate open" turn these red. The `settled` list of
 * `convertStrandedClaims` only feeds an idempotent delete, so its reset has no observable mutant.
 */
import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { cleanupTempDirs, createStateRig, statePathOf, stateModule, writeStateDoc, type StateRig } from '../../../../storage/tests/scheduleTestHarness'

const env = vi.hoisted(() => ({ kind: 'node' as 'tauri' | 'node', store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => env.store as ByteStore,
        getAppStoreKind: async () => env.kind,
    }
})
vi.mock('../scheduleClaimRegistry', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../scheduleClaimRegistry')>()
    return { ...actual, dropGranted: vi.fn(actual.dropGranted) }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: vi.fn(), requestChatData: vi.fn() }))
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

import { dropGranted, convertStrandedClaims, leaveInFlight, resetScheduleClaimsForTests, setStrandedClaimListener, ticketKey } from '../scheduleClaimRegistry'
import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import { claimKey, type ScheduleOutcomeReport, type ScheduleOwner } from '../scheduleLedger'
import { markScheduleStop, patchScheduleState, removeMatchingStopMark, resetScheduleStateForTests, writeScheduleArm } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeCommandsOpenForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'
import { readRunState, stopRun } from '../runCommands'
import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'

type Doc = Record<string, unknown>
type Req = { method: string, query: Record<string, string>, body: Doc | null }

const net = {
    server: null as unknown as StateRig,
    requests: [] as Req[],
    capsCalls: 0,
    putCount: 0,
    onPut: null as null | ((req: Req, n: number) => void),
    /** A promise every plain state GET waits for, so two pages read the same revision before either writes. */
    hold: null as null | (() => Promise<void>),
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        net.capsCalls += 1
        return json(200, { checkOnly: true, scheduleState: 1, scheduleLock: 1, scheduleRunner: false })
    }
    const req: Req = { method: init.method ?? 'GET', query: Object.fromEntries(target.searchParams), body: init.body === undefined ? null : JSON.parse(String(init.body)) as Doc }
    net.requests.push(req)
    if (req.method === 'PUT') {
        net.putCount += 1
        net.onPut?.(req, net.putCount)
        const parsed = stateModule.parsePutBody(req.body)
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    if (req.query.writeId === undefined && net.hold !== null) {
        await net.hold()
    }
    const query = stateModule.parseReadQuery(req.query)
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

const transport = { fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } }
const puts = (): Req[] => net.requests.filter((req) => req.method === 'PUT')
const file = (): { rev: number, doc: Doc } => JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc }
const ledger = (): Record<string, Doc> => file().doc.ledger as Record<string, Doc>

/** Another page's write between this page's read and write, made on the server directly. */
function rival(): void {
    const current = file()
    const answer = net.server.state.put({ kind: 'change', ifRev: current.rev, writeId: 'e'.repeat(32), doc: { ...current.doc, rivalWrites: Number(current.doc.rivalWrites ?? 0) + 1 } })
    expect(answer.status).toBe(200)
}
const loseFirstWrite = (): void => {
    net.server.lease.ensure()
    net.onPut = (_req, n) => {
        if (n === 1) {
            rival()
        }
    }
}

const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const OLD: ScheduleOwner = { host: 'desktop', incarnation: 'inc-0', instance: 'ins-0' }
const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const S0 = { slot: '2026-12-19T11:58', slotAt: NOW - 120_000 }
const S1 = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const S2 = { slot: '2026-12-19T11:59:30', slotAt: NOW - 30_000 }
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
const claimed = (slot: { slot: string, slotAt: number }, owner: ScheduleOwner = ME) => ({ ...slot, state: 'claimed', at: slot.slotAt, owner, attempts: 1 })
const seed = (extra: Doc = {}, rev = 1): void => writeStateDoc(net.server.dir, rev, { v: 1, arms: { r1: ARM, r2: ARM }, runs: { on: true }, ...extra })
let port: ScheduleClaimPort

beforeEach(() => {
    net.server = createStateRig()
    net.requests.length = 0
    net.capsCalls = 0
    net.putCount = 0
    net.onPut = null
    net.hold = null
    env.kind = 'node'
    env.store = createMemoryByteStore()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests(transport)
    vi.mocked(dropGranted).mockClear()
    port = createStateFileClaimPort({ now: () => NOW, owner: ME })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    setStrandedClaimListener(null)
    resetNodeRunnerGateForTests()
    setPageStorageMode({ kind: 'unset' })
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    cleanupTempDirs()
    vi.restoreAllMocks()
})

describe('T2-2 the accumulators of a step that loses its compare-and-set', () => {
    const keyOf = (id: string, slot: { slot: string, slotAt: number }): string => claimKey(id, slot.slot, slot.slotAt)

    test('claim: a stranded claim it replaces is dropped from the registry once, not once per attempt', async () => {
        seed({ ledger: { r1: claimed(S0) } })
        loseFirstWrite()
        const result = await port.claim({ id: 'r1', ...S2, armHash: 'H' })
        expect(result).toMatchObject({ ok: true })
        expect(puts()).toHaveLength(2)
        expect(vi.mocked(dropGranted).mock.calls.map(([key]) => key)).toEqual([keyOf('r1', S0)])
        expect(ledger().r1).toMatchObject({ ...S2, state: 'claimed', prior: { ...S0, state: 'failed', reason: 'interrupted' } })
    })

    test('recordOutcome: the same, for the stranded claim an outcome replaces', async () => {
        seed({ ledger: { r1: claimed(S0) } })
        loseFirstWrite()
        const result = await port.recordOutcome({ id: 'r1', ...S1, state: 'missed', reason: 'late' })
        expect(result).toMatchObject({ ok: true })
        expect(puts()).toHaveLength(2)
        expect(vi.mocked(dropGranted).mock.calls.map(([key]) => key)).toEqual([keyOf('r1', S0)])
    })

    test('resolveAbandonedClaims: each abandoned claim is settled and dropped once', async () => {
        seed({ ledger: { r1: claimed(S0, OLD), r2: claimed(S1, OLD) } })
        loseFirstWrite()
        const result = await port.resolveAbandonedClaims()
        expect(result).toMatchObject({ ok: true })
        expect(puts()).toHaveLength(2)
        expect(result.ok && result.reports).toHaveLength(2)
        expect(vi.mocked(dropGranted).mock.calls.map(([key]) => key).sort()).toEqual([keyOf('r1', S0), keyOf('r2', S1)].sort())
        expect(ledger().r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(ledger().r2).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('convertStrandedClaims: every converted claim is reported once, not once per attempt', async () => {
        seed()
        const a = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        const b = await port.claim({ id: 'r2', ...S2, armHash: 'H' })
        if (!a.ok || !b.ok) {
            throw new Error('claims refused')
        }
        leaveInFlight(ticketKey(a.ticket))
        leaveInFlight(ticketKey(b.ticket))
        const delivered: ScheduleOutcomeReport[][] = []
        setStrandedClaimListener((reports) => { delivered.push(reports) })
        net.putCount = 0
        net.requests.length = 0
        loseFirstWrite()

        await convertStrandedClaims()

        expect(puts()).toHaveLength(2)
        expect(delivered).toHaveLength(1)
        expect(delivered[0].map((report) => report.id).sort()).toEqual(['r1', 'r2'])
        expect(ledger().r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(ledger().r2).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('the notice of a displaced report is in the very write of the claim, and the same write is not noticed twice by a re-decide', async () => {
        const earlier = { slot: 's-old', slotAt: 5, state: 'missed', at: 6 }
        seed({ ledger: { r1: { ...claimed(S0), prior: earlier } } })
        loseFirstWrite()
        const result = await port.claim({ id: 'r1', ...S2, armHash: 'H' })
        expect(result).toMatchObject({ ok: true })
        const notices = file().doc.notices as Record<string, { items: Record<string, Doc> }>
        expect(Object.keys(notices.r1.items)).toEqual(['report:5:missed'])
        expect(ledger().r1.prior).toMatchObject({ ...S0, state: 'failed' })
        expect(puts()).toHaveLength(2)
    })
})

describe('T2-S the Stop mark leaves with the claim it names', () => {
    const mark = (slot: { slot: string, slotAt: number }) => ({ slot: slot.slot, slotAt: slot.slotAt })

    test('settle removes the mark of its own slot, keeps the mark of an other slot and the members around it', async () => {
        seed()
        setNodeCommandsOpenForTests(true)
        const granted = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        if (!granted.ok) {
            throw new Error('claim refused')
        }
        expect(await markScheduleStop('r1')).toEqual({ ok: true, marked: true })
        expect(file().doc.cancels).toEqual({ r1: mark(S1) })
        expect(await port.settle(granted.ticket, () => ({ state: 'done', tokens: 0 }))).toEqual({ ok: true })
        expect(file().doc.cancels).toBeUndefined()
        expect(ledger().r1.state).toBe('done')

        const again = await port.claim({ id: 'r1', ...S2, armHash: 'H' })
        if (!again.ok) {
            throw new Error('claim refused')
        }
        const current = file()
        net.server.state.put({ kind: 'change', ifRev: current.rev, writeId: 'd'.repeat(32), doc: { ...current.doc, cancels: { r1: mark(S0), r2: mark(S1) } } })
        expect(await port.settle(again.ticket, () => ({ state: 'done', tokens: 0 }))).toEqual({ ok: true })
        expect(file().doc.cancels).toEqual({ r1: mark(S0), r2: mark(S1) })

        const S3 = { slot: '2026-12-19T11:59:45', slotAt: NOW - 15_000 }
        const third = await port.claim({ id: 'r1', ...S3, armHash: 'H' })
        if (!third.ok) {
            throw new Error('claim refused')
        }
        const stale = { slot: S3.slot, slotAt: S3.slotAt + 1 }
        const latest = file()
        net.server.state.put({ kind: 'change', ifRev: latest.rev, writeId: 'b'.repeat(32), doc: { ...latest.doc, cancels: { r1: stale } } })
        expect(await port.settle(third.ticket, () => ({ state: 'done', tokens: 0 }))).toEqual({ ok: true })
        expect(file().doc.cancels).toEqual({ r1: stale })
    })

    test('resolveAbandonedClaims removes the mark of the claim it converts and no other', async () => {
        seed({ ledger: { r1: claimed(S0, OLD), r2: claimed(S1, OLD) }, cancels: { r1: mark(S0), r2: mark(S2) } })
        expect(await port.resolveAbandonedClaims()).toMatchObject({ ok: true })
        expect(file().doc.cancels).toEqual({ r2: mark(S2) })
    })

    test('convertStrandedClaims removes the mark of the claim it converts', async () => {
        seed()
        const granted = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        if (!granted.ok) {
            throw new Error('claim refused')
        }
        const current = file()
        net.server.state.put({ kind: 'change', ifRev: current.rev, writeId: 'c'.repeat(32), doc: { ...current.doc, cancels: { r1: mark(S1) } } })
        leaveInFlight(ticketKey(granted.ticket))
        await convertStrandedClaims()
        expect(file().doc.cancels).toBeUndefined()
        expect(ledger().r1).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('removeMatchingStopMark: a doc without the member is left byte for byte, another slot stays, an emptied member goes', () => {
        const bare: Doc = { v: 1, arms: {} }
        removeMatchingStopMark(bare, 'r1', S1.slot, S1.slotAt)
        expect(Object.keys(bare)).toEqual(['v', 'arms'])
        const odd: Doc = { v: 1, cancels: 'x' }
        removeMatchingStopMark(odd, 'r1', S1.slot, S1.slotAt)
        expect(odd).toEqual({ v: 1, cancels: 'x' })
        const other: Doc = { v: 1, cancels: { r1: mark(S0) } }
        removeMatchingStopMark(other, 'r1', S1.slot, S1.slotAt)
        expect(other).toEqual({ v: 1, cancels: { r1: mark(S0) } })
        // The same slot at another instant is another claim: its mark stays.
        const later: Doc = { v: 1, cancels: { r1: { slot: S1.slot, slotAt: S1.slotAt + 1 } } }
        removeMatchingStopMark(later, 'r1', S1.slot, S1.slotAt)
        expect(later).toEqual({ v: 1, cancels: { r1: { slot: S1.slot, slotAt: S1.slotAt + 1 } } })
        const same: Doc = { v: 1, cancels: { r1: mark(S1), r2: mark(S1) } }
        removeMatchingStopMark(same, 'r1', S1.slot, S1.slotAt)
        expect(same).toEqual({ v: 1, cancels: { r2: mark(S1) } })
        removeMatchingStopMark(same, 'r2', S1.slot, S1.slotAt)
        expect(same).toEqual({ v: 1 })
    })
})

describe('T2-C the Node commands in production', () => {
    test('readRunState, the arm write, a patch and Stop answer unsupported or ok-without-effect, with no request of any kind', async () => {
        seed()
        expect(await readRunState([{ id: 'r1', armHash: 'H' }])).toEqual({ ok: false, reason: 'unsupported' })
        expect(await writeScheduleArm('r1', { hv: 1, hash: 'h', at: 1 })).toEqual({ ok: false, reason: 'unsupported' })
        expect(await patchScheduleState(() => ({ patch: { set: { a: 1 } }, result: 1 }))).toEqual({ ok: false, reason: 'unsupported' })
        expect(await stopRun('r1')).toEqual({ ok: true })
        expect(net.requests).toHaveLength(0)
        expect(net.capsCalls).toBe(0)
    })

    test('T4-5 with the real gate open on a Node store2 page, Stop marks the claimed run on the server file', async () => {
        seed({ ledger: { r1: claimed(S1) } })
        setNodeRunnerGateForTests(true)
        setPageStorageMode({ kind: 'store2' })
        expect(await stopRun('r1')).toEqual({ ok: true })
        expect(file().doc.cancels).toEqual({ r1: { slot: S1.slot, slotAt: S1.slotAt } })
    })

    test('with the gate opened by the seam, Stop marks the claimed run on the server file', async () => {
        seed({ ledger: { r1: claimed(S1) } })
        setNodeCommandsOpenForTests(true)
        expect(await stopRun('r1')).toEqual({ ok: true })
        expect(file().doc.cancels).toEqual({ r1: { slot: S1.slot, slotAt: S1.slotAt } })
        expect(existsSync(statePathOf(net.server.dir))).toBe(true)
    })
})

// Last on purpose: i.resetModules gives the pages their own module sets, and this file's statically imported modules would then
// load a fresh Node backend with no transport seam.
describe('T2-3 two pages, one slot, one server file', () => {
    async function page(owner: ScheduleOwner): Promise<ScheduleClaimPort> {
        vi.resetModules()
        const node = await import('../scheduleStateNode')
        node.setNodeScheduleTransportForTests(transport)
        const claims = await import('../scheduleClaimPort')
        return claims.createStateFileClaimPort({ now: () => NOW, owner })
    }

    test('both pages read the same revision, then both write: one grant, the other is resolved, and the file holds one claim', async () => {
        seed()
        net.server.lease.ensure()
        const a = await page(ME)
        const b = await page({ host: 'desktop', incarnation: 'inc-2', instance: 'ins-2' })
        let arrived = 0
        let release: () => void = () => { }
        const both = new Promise<void>((resolve) => { release = resolve })
        net.hold = async () => {
            arrived += 1
            if (arrived >= 2) {
                release()
                net.hold = null
            }
            await both
        }

        const [first, second] = await Promise.all([a.claim({ id: 'r1', ...S1, armHash: 'H' }), b.claim({ id: 'r1', ...S1, armHash: 'H' })])

        expect([first.ok, second.ok].sort()).toEqual([false, true])
        expect([first, second].find((result) => !result.ok)).toMatchObject({ reason: 'resolved' })
        expect(puts().length).toBeGreaterThanOrEqual(2)
        expect(ledger().r1).toMatchObject({ ...S1, state: 'claimed', attempts: 1 })
        expect((file().doc.day as Doc).runs).toBe(1)
        expect(puts()[0].body?.ifRev).toBe(puts()[1].body?.ifRev)
    })
})
