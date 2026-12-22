// @vitest-environment node
/**
 * The Node schedule backend of a page over the REAL `server/node/server.cjs` (a child process and its own save directory, started
 * through `nodeServerFixture`). The page side is the real state module, claim port and viewer behind the backend's transport
 * seam, pointed at the server's base URL; a "page" is one module set (`vi.resetModules`). T2-3: two pages claiming one slot
 * through one file get one grant. T2-5: the restore clear empties `arms`, raises `restoreGen` and keeps everything else; an
 * absent doc writes nothing and creates no lock. T2-6: a lost reply is settled by the write id (or, after a server restart, by the
 * doc), never by a second grant. T2-9: the clear's refusals (a non-holder with a doc, a foreign lock without a doc, caps without
 * the member, caps that fail). T2-10: a displaced prior report is noticed in the claim's own revision, and the viewer drain
 * removes it. T2-13: a doc built to the stored maxima is accepted and stays small. The mutants "the clear checks the lock before
 * the absent rule" and "the read-back ignores the write id" turn T2-9 and T2-6 red.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { createReplyDropper, startNodeServer, type NodeServerFixture } from '../../../../storage/tests/nodeServerFixture'

const env = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => env.store as ByteStore,
        getAppStoreKind: async () => 'node',
        nodeRequestAuth: async () => async () => 'unused',
    }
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

import type { ScheduleClaimPort } from '../scheduleClaimPort'
import type { ScheduleOwner } from '../scheduleLedger'
import { addClockNotice, mergeReportNotices } from '../scheduleNotices'
import type { ScheduleRunEvent } from '../scheduleRunEvents'

const requireCjs = createRequire(import.meta.url)
const { encodeLock } = requireCjs('../../../../../../server/node/scheduleLease.cjs') as {
    encodeLock(input: { nonce: string, lockBeat: number, refreshMs: number, staleMs: number, pid: number, host: string, startedAt: number }): string
}

type Doc = Record<string, unknown>
const MIB = 1024 * 1024
const STATE_NAME = '__schedule-state.json'
const LOCK_NAME = '__schedule.lock'
const SHORT_LOCK = { RISU_SCHEDULE_LOCK_REFRESH_MS: '200', RISU_SCHEDULE_LOCK_STALE_MS: '2000', RISU_SCHEDULE_LOCK_POLL_MS: '100' }

const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
const S0 = { slot: '2026-12-19T11:58', slotAt: NOW - 120_000 }
const S1 = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const S2 = { slot: '2026-12-19T11:59:30', slotAt: NOW - 30_000 }
const ARM = { hv: 1, hash: 'H', at: NOW - 3_600_000 }
const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const OTHER: ScheduleOwner = { host: 'desktop', incarnation: 'inc-2', instance: 'ins-2' }
const claimed = (slot: { slot: string, slotAt: number }, owner: ScheduleOwner = ME) => ({ ...slot, state: 'claimed', at: slot.slotAt, owner, attempts: 1 })

let fixtures: NodeServerFixture[] = []
let scratchDirs: string[] = []

beforeEach(() => {
    env.store = createMemoryByteStore()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
    for (const dir of scratchDirs) {
        await rm(dir, { recursive: true, force: true })
    }
    scratchDirs = []
    vi.restoreAllMocks()
}, 60_000)

async function start(workDir?: string, launchEnv: Record<string, string> = {}): Promise<NodeServerFixture> {
    const fixture = await startNodeServer({ workDir, env: launchEnv })
    fixtures.push(fixture)
    return fixture
}

async function newWorkDir(files: Record<string, string> = {}): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'risu-schedule-page-'))
    scratchDirs.push(dir)
    await mkdir(join(dir, 'save'))
    for (const [name, content] of Object.entries(files)) {
        await writeFile(join(dir, 'save', name), content)
    }
    return dir
}

const stateFile = (fixture: NodeServerFixture): string => join(fixture.saveDir, STATE_NAME)
const lockFile = (fixture: NodeServerFixture): string => join(fixture.saveDir, LOCK_NAME)
const file = (fixture: NodeServerFixture): { rev: number, doc: Doc } => JSON.parse(readFileSync(stateFile(fixture), 'utf8')) as { rev: number, doc: Doc }

/** A write straight to the server, the way another page's would arrive. */
async function serverPut(fixture: NodeServerFixture, ifRev: number, doc: Doc, kind: 'change' | 'notice' = 'change'): Promise<number> {
    const response = await fetch(`${fixture.baseUrl}/api/schedule/state`, {
        method: 'PUT',
        headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ kind, ifRev, writeId: randomBytes(16).toString('hex'), doc }),
    })
    return response.status
}

async function seed(fixture: NodeServerFixture, extra: Doc = {}): Promise<void> {
    expect(await serverPut(fixture, 0, { v: 1, arms: { r1: ARM, r2: ARM }, runs: { on: true }, ...extra })).toBe(200)
}

type Hook = (info: { method: string, path: string, nth: number, response: Response }) => Promise<void>
type Wire = {
    log: { method: string, path: string }[]
    fetch: (url: string, init: RequestInit) => Promise<Response>
}

/** The page's transport over the server: every request logged, an optional answer for `/api/caps`, an optional hook after a request is applied. */
function wire(fixture: NodeServerFixture, options: { caps?: () => Response, after?: Hook, reply?: (url: string, init: RequestInit) => Promise<Response> } = {}): Wire {
    const log: { method: string, path: string }[] = []
    const counts = new Map<string, number>()
    const send = options.reply ?? ((url: string, init: RequestInit) => globalThis.fetch(url, init))
    return {
        log,
        fetch: async (url, init) => {
            const method = init.method ?? 'GET'
            const path = new URL(url, 'http://page.invalid').pathname
            log.push({ method, path })
            if (path === '/api/caps' && options.caps !== undefined) {
                return options.caps()
            }
            const response = await send(`${fixture.baseUrl}${url}`, init)
            const nth = (counts.get(method) ?? 0) + 1
            counts.set(method, nth)
            await options.after?.({ method, path, nth, response })
            return response
        },
    }
}

async function page(fixture: NodeServerFixture, transport: Wire, owner: ScheduleOwner = ME) {
    vi.resetModules()
    const node = await import('../scheduleStateNode')
    node.setNodeScheduleTransportForTests({ fetch: transport.fetch, authHeader: () => fixture.authHeader(), sleep: async () => { } })
    const claims = await import('../scheduleClaimPort')
    const state = await import('../scheduleState')
    const viewer = await import('../scheduleNoticeViewer')
    const events = await import('../scheduleRunEvents')
    const seen: ScheduleRunEvent[] = []
    events.onScheduleRunEvent((event) => { seen.push(event) })
    const port: ScheduleClaimPort = claims.createStateFileClaimPort({ now: () => NOW, owner })
    return { port, state, viewer, seen }
}

const puts = (transport: Wire): number => transport.log.filter((entry) => entry.method === 'PUT').length

describe('T2-3 two pages, one slot, one real server file', () => {
    test('both pages read the same revision, then both write: one grant, the other is resolved, and the file holds one claim', async () => {
        const fixture = await start()
        await seed(fixture)
        let arrived = 0
        let release: () => void = () => { }
        const both = new Promise<void>((resolve) => { release = resolve })
        const barrier: Hook = async ({ method, path }) => {
            if (method === 'GET' && path === '/api/schedule/state') {
                arrived += 1
                if (arrived >= 2) {
                    release()
                }
                await both
            }
        }
        const wireA = wire(fixture, { after: barrier })
        const wireB = wire(fixture, { after: barrier })
        const a = await page(fixture, wireA, ME)
        const b = await page(fixture, wireB, OTHER)
        // The pages' module sets are separate, so `b`'s import left `a`'s transport seam intact.
        const [first, second] = await Promise.all([a.port.claim({ id: 'r1', ...S1, armHash: 'H' }), b.port.claim({ id: 'r1', ...S1, armHash: 'H' })])
        expect([first.ok, second.ok].sort()).toEqual([false, true])
        expect([first, second].find((result) => !result.ok)).toMatchObject({ reason: 'resolved' })
        const stored = file(fixture)
        expect((stored.doc.ledger as Record<string, Doc>).r1).toMatchObject({ ...S1, state: 'claimed', attempts: 1 })
        expect((stored.doc.day as Doc).runs).toBe(1)
        expect(puts(wireA) + puts(wireB)).toBeGreaterThanOrEqual(2)
    })
})

describe('T3b-9 the arm auth on the real server file', () => {
    test('an arm written with auth keeps it in the server doc and the restore clear removes it', async () => {
        const fixture = await start()
        await seed(fixture)
        const { state } = await page(fixture, wire(fixture))
        ;(await import('../scheduleStateNode')).setNodeCommandsOpenForTests(true)
        const { makeArm } = await import('../scheduleArmHash')
        expect(await state.writeScheduleArm('r3', makeArm('H3', NOW, { tools: true, files: true }))).toEqual({ ok: true })
        expect((file(fixture).doc.arms as Doc).r3).toEqual({ hv: 1, hash: 'H3', at: NOW, auth: { tools: true, files: true } })
        const cleared = await state.clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
        expect(file(fixture).doc.arms).toEqual({})
        expect(JSON.stringify(file(fixture).doc)).not.toContain('"auth"')
    })
})

describe('T2-5 the restore clear on the real file', () => {
    test('arms are emptied, restoreGen rises by one, and the ledger, cancels, notices and an unknown member are kept as they were', async () => {
        const fixture = await start()
        const kept: Doc = {
            ledger: { r1: claimed(S1) },
            cancels: { r1: { slot: S1.slot, slotAt: S1.slotAt } },
            future: { nested: [1, 2, { deep: true }] },
            restoreGen: 2,
        }
        const noticed: Doc = {}
        addClockNotice(noticed, 'r2', 77)
        await seed(fixture, { ...kept, notices: noticed.notices })
        const transport = wire(fixture)
        const { state } = await page(fixture, transport)
        const cleared = await state.clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
        const stored = file(fixture)
        expect(stored.rev).toBe(2)
        expect(stored.doc.arms).toEqual({})
        expect(stored.doc.restoreGen).toBe(3)
        expect(stored.doc.runs).toEqual({ on: true })
        for (const member of ['ledger', 'cancels', 'future'] as const) {
            expect(stored.doc[member], member).toEqual(kept[member])
        }
        expect(stored.doc.notices).toEqual(noticed.notices)
        expect(transport.log.filter((entry) => entry.method === 'PUT')).toHaveLength(1)
    })

    test('a second clear raises restoreGen again; a doc with no generation starts at one', async () => {
        const fixture = await start()
        await seed(fixture)
        const { state } = await page(fixture, wire(fixture))
        for (const expected of [1, 2]) {
            const cleared = await state.clearScheduleArmsForRestore()
            expect(cleared.ok).toBe(true)
            if (cleared.ok) {
                cleared.release()
            }
            expect(file(fixture).doc.restoreGen).toBe(expected)
        }
    })

    test('an absent doc writes nothing: no PUT, no state file and no lock file', async () => {
        const fixture = await start()
        const transport = wire(fixture)
        const { state } = await page(fixture, transport)
        const cleared = await state.clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
        expect(puts(transport)).toBe(0)
        expect(existsSync(stateFile(fixture))).toBe(false)
        expect(existsSync(lockFile(fixture))).toBe(false)
    })
})

describe('T2-6 a reply lost after the server applied the write', () => {
    test('the write id settles it: the claim is granted once and a second claim of the slot is refused', async () => {
        const fixture = await start()
        await seed(fixture)
        const dropper = createReplyDropper({ kindOf: (_url, init) => init?.method ?? 'GET', drops: { PUT: (nth) => nth === 1 } })
        const transport = wire(fixture, { reply: dropper.fetch })
        const { port } = await page(fixture, transport)
        const first = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        expect(first.ok).toBe(true)
        expect(dropper.dropped.get('PUT')).toBe(1)
        expect(transport.log.some((entry) => entry.method === 'GET')).toBe(true)
        const second = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        expect(second.ok).toBe(false)
        const stored = file(fixture)
        expect((stored.doc.ledger as Record<string, Doc>).r1).toMatchObject({ ...S1, state: 'claimed', attempts: 1 })
        expect((stored.doc.day as Doc).runs).toBe(1)
        expect(stored.rev).toBe(2)
    })

    test('another page writes between the lost reply and the read-back: the write id still proves it applied', async () => {
        const fixture = await start()
        await seed(fixture)
        let rivalled = false
        const transport = wire(fixture, {
            after: async ({ method, path, response }) => {
                if (method === 'PUT' && path === '/api/schedule/state' && !rivalled) {
                    rivalled = true
                    await response.clone().arrayBuffer()
                    const current = file(fixture)
                    expect(await serverPut(fixture, current.rev, { ...current.doc, rival: 1 })).toBe(200)
                    throw new TypeError('fetch failed: the reply was lost')
                }
            },
        })
        const { port } = await page(fixture, transport)
        const first = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        expect(first.ok).toBe(true)
        const stored = file(fixture)
        expect(stored.rev).toBe(3)
        expect((stored.doc.day as Doc).runs).toBe(1)
        expect((await port.claim({ id: 'r1', ...S1, armHash: 'H' })).ok).toBe(false)
    })

    test('a server that restarted forgot its write ids: the doc itself proves the write, and the slot is never granted twice', async () => {
        const fixture = await start(undefined, SHORT_LOCK)
        await seed(fixture)
        let restarted = false
        const transport = wire(fixture, {
            after: async ({ method, response }) => {
                if (method === 'PUT' && !restarted) {
                    restarted = true
                    await response.clone().arrayBuffer()
                    await fixture.halt('hard')
                    await fixture.restart({ env: SHORT_LOCK })
                    throw new TypeError('fetch failed: the reply was lost')
                }
            },
        })
        const { port } = await page(fixture, transport)
        const first = await port.claim({ id: 'r1', ...S1, armHash: 'H' })
        expect(first.ok).toBe(true)
        expect((await port.claim({ id: 'r1', ...S1, armHash: 'H' })).ok).toBe(false)
        const stored = file(fixture)
        expect(stored.rev).toBe(2)
        expect((stored.doc.day as Doc).runs).toBe(1)
    }, 60_000)
})

describe('T2-9 the restore clear refuses what it cannot do safely', () => {
    test('a non-holder server with a doc refuses with schedule-lock and the doc is unchanged', async () => {
        const shared = await newWorkDir()
        const holder = await start(shared, {})
        await seed(holder)
        const other = await start(shared, {})
        const { state } = await page(other, wire(other))
        const cleared = await state.clearScheduleArmsForRestore()
        expect(cleared).toEqual({ ok: false, detail: 'schedule-lock' })
        const stored = file(holder)
        expect(stored.rev).toBe(1)
        expect(stored.doc.arms).toEqual({ r1: ARM, r2: ARM })
    })

    test('a foreign lock and no doc: the clear is ok, sends no PUT and leaves the lock as it was', async () => {
        const foreign = encodeLock({ nonce: randomBytes(16).toString('hex'), lockBeat: 9, refreshMs: 60000, staleMs: 180000, pid: 1, host: 'other-host', startedAt: 1 })
        const dir = await newWorkDir({ [LOCK_NAME]: foreign })
        const fixture = await start(dir, {})
        const transport = wire(fixture)
        const { state } = await page(fixture, transport)
        const cleared = await state.clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
        expect(puts(transport)).toBe(0)
        expect(existsSync(stateFile(fixture))).toBe(false)
        expect(readFileSync(lockFile(fixture), 'utf8')).toBe(foreign)
    })

    test('caps without the schedule member: ok, and nothing past the capability is requested', async () => {
        const fixture = await start()
        await seed(fixture)
        const transport = wire(fixture, { caps: () => new Response(JSON.stringify({ checkOnly: true }), { status: 200 }) })
        const { state } = await page(fixture, transport)
        const cleared = await state.clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
        expect(transport.log.map((entry) => entry.path)).toEqual(['/api/caps'])
        expect(file(fixture).doc.arms).toEqual({ r1: ARM, r2: ARM })
    })

    test('caps that fail with a 5xx: the clear refuses and the doc is unchanged', async () => {
        const fixture = await start()
        await seed(fixture)
        const transport = wire(fixture, { caps: () => new Response('{}', { status: 503 }) })
        const { state } = await page(fixture, transport)
        expect(await state.clearScheduleArmsForRestore()).toEqual({ ok: false, detail: 'schedule-caps' })
        expect(file(fixture).doc.arms).toEqual({ r1: ARM, r2: ARM })
    })
})

describe('T2-10 a displaced prior report is noticed in the claim revision', () => {
    test('the notice is in the very revision of the claim, and the viewer drain shows it and removes it', async () => {
        const fixture = await start()
        const earlier = { slot: 's-old', slotAt: 5, state: 'missed', at: 6 }
        await seed(fixture, { ledger: { r1: { ...claimed(S0), prior: earlier } } })
        const { port, viewer, seen } = await page(fixture, wire(fixture))
        const claim = await port.claim({ id: 'r1', ...S2, armHash: 'H' })
        expect(claim.ok).toBe(true)
        const afterClaim = file(fixture)
        expect(afterClaim.rev).toBe(2)
        expect((afterClaim.doc.ledger as Record<string, Doc>).r1).toMatchObject({ ...S2, state: 'claimed' })
        const notices = afterClaim.doc.notices as Record<string, { items: Record<string, Doc> }>
        expect(Object.keys(notices.r1.items)).toEqual(['report:5:missed'])
        await viewer.drainNotices()
        expect(seen.filter((event) => event.kind === 'outcome')).toHaveLength(1)
        const drained = file(fixture)
        expect(drained.rev).toBe(3)
        expect(drained.doc.notices).toBeUndefined()
        expect((drained.doc.ledger as Record<string, Doc>).r1).toMatchObject({ ...S2, state: 'claimed' })
    })
})

describe('T2-13 a doc at the stored maxima', () => {
    test('fifty schedules with arms, ledger entries with priors, stop marks and the capped notices are accepted, stay under 2 MiB, and drain to nothing', async () => {
        const fixture = await start()
        const doc: Doc = { v: 1, arms: {}, runs: { on: true }, ledger: {}, cancels: {}, restoreGen: 9 }
        const reports = []
        for (let index = 0; index < 50; index++) {
            const id = `r${String(index).padStart(2, '0')}-${'x'.repeat(30)}`
            ;(doc.arms as Doc)[id] = { hv: 1, hash: randomBytes(32).toString('hex'), at: NOW - index }
            ;(doc.ledger as Doc)[id] = {
                ...claimed({ slot: S1.slot, slotAt: S1.slotAt }),
                prior: { slot: S0.slot, slotAt: S0.slotAt, state: 'failed', reason: 'interrupted', at: S0.slotAt },
            }
            ;(doc.cancels as Doc)[id] = { slot: S1.slot, slotAt: S1.slotAt }
            for (let item = 0; item < 4; item++) {
                reports.push({ id, slot: `${S0.slot}:${item}`, slotAt: item + 1, state: 'failed' as const, reason: 'interrupted', at: item + 2 })
            }
        }
        mergeReportNotices(doc, reports)
        ;((doc.notices as Record<string, { more?: number }>)['r01-' + 'x'.repeat(30)]).more = 1_000_000
        expect(await serverPut(fixture, 0, doc)).toBe(200)
        const size = statSync(stateFile(fixture)).size
        expect(size).toBeLessThan(2 * MIB)
        const { viewer, seen } = await page(fixture, wire(fixture))
        await viewer.drainNotices()
        expect(seen.filter((event) => event.kind === 'outcome')).toHaveLength(200)
        expect(seen.filter((event) => event.kind === 'outcomes-not-kept')).toEqual([{ kind: 'outcomes-not-kept', id: 'r01-' + 'x'.repeat(30), count: 1_000_000 }])
        const drained = file(fixture)
        expect(drained.rev).toBe(2)
        expect(drained.doc.notices).toBeUndefined()
        expect(Object.keys(drained.doc.arms as Doc)).toHaveLength(50)
    })
})
