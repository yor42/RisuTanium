// @vitest-environment node
/**
 * The Node backend of the schedule state: the attempt loop, the read-back of an unknown write, the answer table, the notice
 * merge in the same write, the Node restore clear, the Stop mark, the notify seam and the command gate. The server side is the
 * real S1 module (`scheduleState.cjs` with its lease) behind a route-shaped transport that a test can fault per request; a
 * scripted answer stands in only where the real server cannot be made to say it. Nothing here proves a real socket or a real
 * Windows rename: the fixture tests of the server own those.
 *
 * The mutants this file kills: a PUT without `ifRev`; a 409 taken as success; the budget not 5 or unbounded; `onEnd` skipped;
 * `after` per attempt or on exhaustion; a read-back that ignores `writeId`, skips the fallback or accepts `rev === ifRev + 1`
 * alone; an indeterminate answer taken as applied; the caps gate ignored or a failed caps read taken as a server without the
 * member; the lock checked before the absent rule; no `restoreGen` bump; the clear writing `approvals` or emptying the ledger;
 * the record guard skipped on Node; `ID_KEYED_MEMBERS` unchanged; a Stop mark without the claimed check; `notify` true before
 * the write is confirmed or never retried; the command gate open in production; no per-request timeout.
 */
import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import {
    cleanupTempDirs, createStateRig, foreignLockText, lockPathOf, statePathOf, stateModule, writeLockText, writeStateDoc, type StateRig,
} from '../../../../storage/tests/scheduleTestHarness'

const env = vi.hoisted(() => ({ kind: 'node' as 'tauri' | 'node' | 'unknown', store: null as unknown, auth: true }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => env.store as ByteStore,
        getAppStoreKind: async () => {
            if (env.kind === 'unknown') {
                throw new Error('The page\'s store was injected without a kind.')
            }
            return env.kind
        },
        nodeAuthAvailable: async () => env.auth,
    }
})

import { convertStrandedClaims, isInFlight, resetScheduleClaimsForTests, setStrandedClaimListener, ticketKey } from '../scheduleClaimRegistry'
import { createStateFileClaimPort } from '../scheduleClaimPort'
import type { ScheduleOutcomeReport, ScheduleOwner } from '../scheduleLedger'
import {
    clearScheduleArmsForRestore, createNodeNoticeNotifier, armAuthOf, markScheduleStop, patchScheduleState, resetScheduleStateForTests, updateScheduleState,
    writeScheduleArm,
} from '../scheduleState'
import {
    nodeCommandsOpen, resetNodeScheduleForTests, setNodeCommandsOpenForTests, setNodeScheduleTransportForTests,
} from '../scheduleStateNode'
import { SERVER_LIMITS } from '../../../mcp/library/mcpServerRecord'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'

type Doc = Record<string, unknown>
type Req = { method: string, path: string, query: Record<string, string>, body: Doc | null }
type Verdict = 'real' | 'drop-after' | 'throw' | 'hang' | Response

const net = {
    server: null as unknown as StateRig,
    requests: [] as Req[],
    capsCalls: 0,
    caps: null as null | (() => Response | 'throw'),
    onPut: null as null | ((req: Req, n: number) => Verdict),
    onGet: null as null | ((req: Req) => Verdict),
    putCount: 0,
    sleeps: [] as number[],
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response => (
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
)

function realCall(req: Req): Response {
    if (req.method === 'PUT') {
        const parsed = stateModule.parsePutBody(req.body)
        const result = 'ok' in parsed ? net.server.state.put(parsed.value) : parsed
        return json(result.status, result.body)
    }
    const query = stateModule.parseReadQuery(req.query)
    const result = 'ok' in query ? net.server.state.read(query.value) : query
    return json(result.status, result.body)
}

async function routeFetch(url: string, init: RequestInit): Promise<Response> {
    const target = new URL(url, 'http://page.invalid')
    if (target.pathname === '/api/caps') {
        net.capsCalls += 1
        const custom = net.caps?.() ?? null
        if (custom === 'throw') {
            throw new TypeError('network')
        }
        return custom ?? json(200, { checkOnly: true, scheduleState: 1, scheduleLock: 1, scheduleRunner: false })
    }
    const req: Req = {
        method: init.method ?? 'GET',
        path: target.pathname,
        query: Object.fromEntries(target.searchParams),
        body: init.body === undefined ? null : JSON.parse(String(init.body)) as Doc,
    }
    net.requests.push(req)
    let verdict: Verdict = 'real'
    if (req.method === 'PUT') {
        net.putCount += 1
        verdict = net.onPut?.(req, net.putCount) ?? 'real'
    } else {
        verdict = net.onGet?.(req) ?? 'real'
    }
    if (verdict instanceof Response) {
        return verdict
    }
    if (verdict === 'throw') {
        throw new TypeError('network')
    }
    if (verdict === 'hang') {
        return await new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
    }
    const answer = realCall(req)
    if (verdict === 'drop-after') {
        throw new TypeError('the reply was lost')
    }
    return answer
}

const puts = (): Req[] => net.requests.filter((req) => req.method === 'PUT')
const readBacks = (): Req[] => net.requests.filter((req) => req.method === 'GET' && req.query.writeId !== undefined)
const file = (): { rev: number, doc: Doc } | null => (
    existsSync(statePathOf(net.server.dir)) ? JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8')) as { rev: number, doc: Doc } : null
)
const seed = (doc: Doc, rev = 1): void => writeStateDoc(net.server.dir, rev, doc)

/** Another page's write, made on the server directly. */
function rival(change: (doc: Doc) => Doc): void {
    const current = file()
    const answer = net.server.state.put({
        kind: 'change', ifRev: current?.rev ?? 0, writeId: 'e'.repeat(32), doc: change(current?.doc ?? { v: 1 }),
    })
    expect(answer.status).toBe(200)
}

const REFUSALS = { sealed: 'sealed', unsupported: 'unsupported', unreadable: 'unreadable', failed: 'failed' } as const
const step = (change: (view: Doc) => Doc = (view) => ({ ...view, n: (typeof view.n === 'number' ? view.n : 0) + 1 })) => vi.fn(
    (view: Doc) => ({ next: change(view), result: 'wrote' as string }),
)

beforeEach(() => {
    net.server = createStateRig()
    net.requests.length = 0
    net.capsCalls = 0
    net.caps = null
    net.onPut = null
    net.onGet = null
    net.putCount = 0
    net.sleeps.length = 0
    env.kind = 'node'
    env.store = createMemoryByteStore()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async (ms) => { net.sleeps.push(ms) } })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    cleanupTempDirs()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('T7 and T8 the picked servers of a stored arm', () => {
    const pick = (i: number) => ({ id: `srv-${i}`, hash: 'a'.repeat(64) })
    /** The arm as the server's file stores it: JSON, read by the one reader of an arm's authority. */
    const authOfStored = (auth: unknown) => {
        seed({ v: 1, arms: { r1: { hv: 1, hash: 'H', at: 1, auth } } })
        return armAuthOf((file()?.doc.arms as Record<string, unknown>).r1)
    }

    test('a well-formed list of up to 64 picks is read', () => {
        expect(SERVER_LIMITS.records).toBe(64)
        const services = Array.from({ length: 64 }, (_unused, i) => pick(i))

        expect(authOfStored({ tools: true, files: true, services })).toEqual({ tools: true, files: true, services })
    })

    test.each([
        ['not a list', 'srv-1'],
        ['an empty list', []],
        ['a list with one bad entry', [pick(1), { id: 'srv-2', hash: 'short' }]],
        ['an entry that is not an object', [pick(1), 'srv-2']],
        ['a bad id', [pick(1), { id: 'srv:2', hash: 'a'.repeat(64) }]],
        ['an upper-case hash', [{ id: 'srv-1', hash: 'A'.repeat(64) }]],
        ['a duplicate id', [pick(1), pick(1)]],
        ['65 entries', Array.from({ length: 65 }, (_unused, i) => pick(i))],
    ])('%s reads as no services, and tools and files survive', (_label, services) => {
        expect(authOfStored({ tools: true, files: true, services })).toEqual({ tools: true, files: true })
    })

    test('(CG) an arm without the member reads as before, and a list on an arm with tools off is not read', () => {
        expect(authOfStored({ tools: true, files: false })).toEqual({ tools: true, files: false })
        expect(authOfStored({ tools: false, files: false, services: [pick(1)] })).toEqual({ tools: false, files: false })
    })
})

describe('a step on the Node server file', () => {
    test('reads fresh, decides on a copy and writes with ifRev, a 32-hex writeId and the kind; wrapper members it does not know survive', async () => {
        writeStateDoc(net.server.dir, 3, { v: 1, arms: {}, keep: { a: [1] } }, { future: { x: 1 } })
        const decide = step()
        const after = vi.fn((result: string) => `${result}!`)
        const onEnd = vi.fn()

        const result = await updateScheduleState(decide, REFUSALS, after, onEnd)

        expect(result).toBe('wrote!')
        expect(puts()).toHaveLength(1)
        expect(puts()[0].body).toMatchObject({ kind: 'change', ifRev: 3, doc: { v: 1, keep: { a: [1] }, n: 1 } })
        expect(puts()[0].body?.writeId).toMatch(/^[0-9a-f]{32}$/)
        expect(JSON.parse(readFileSync(statePathOf(net.server.dir), 'utf8'))).toMatchObject({ rev: 4, future: { x: 1 } })
        expect(after).toHaveBeenCalledTimes(1)
        expect(after).toHaveBeenCalledWith('wrote', false)
        expect(onEnd).toHaveBeenCalledTimes(1)
    })

    test('an absent file is created from an empty v1 at ifRev 0, and a decision of null writes nothing', async () => {
        expect(await updateScheduleState(step((view) => ({ ...view, n: 1 })), REFUSALS)).toBe('wrote')
        expect(puts()[0].body).toMatchObject({ ifRev: 0, doc: { v: 1, n: 1 } })
        const before = puts().length
        expect(await updateScheduleState(() => ({ next: null, result: 'noop' }), REFUSALS)).toBe('noop')
        expect(puts()).toHaveLength(before)
    })

    test('each step reads the file again: another page\'s change is never overwritten from a stale copy', async () => {
        seed({ v: 1, a: 1 })
        await updateScheduleState(step(), REFUSALS)
        rival((doc) => ({ ...doc, b: 2 }))
        await updateScheduleState(step(), REFUSALS)
        expect(file()?.doc).toMatchObject({ a: 1, b: 2, n: 2 })
    })

    test('a throwing decide answers failed with no PUT, and onEnd still runs once', async () => {
        const onEnd = vi.fn()
        const result = await updateScheduleState(() => { throw new Error('boom') }, REFUSALS, undefined, onEnd)
        expect(result).toBe('failed')
        expect(puts()).toHaveLength(0)
        expect(onEnd).toHaveBeenCalledTimes(1)
    })

    test('a sealed page answers sealed before any request', async () => {
        const cleared = await clearScheduleArmsForRestore()
        net.requests.length = 0
        net.capsCalls = 0
        expect(await updateScheduleState(step(), REFUSALS)).toBe('sealed')
        expect(net.requests).toHaveLength(0)
        expect(net.capsCalls).toBe(0)
        if (cleared.ok) {
            cleared.release()
        }
    })

    test('a seal that stands when decide has run writes nothing and tells after so', async () => {
        seed({ v: 1 })
        let sealNow: (() => void) | null = null
        const cleared = new Promise<void>((resolve) => { sealNow = resolve })
        const after = vi.fn((result: string, sealed: boolean) => `${result}:${sealed}`)
        const result = await updateScheduleState((view) => {
            void clearScheduleArmsForRestore().then(() => sealNow?.())
            return { next: { ...view, n: 1 }, result: 'x' }
        }, REFUSALS, after)
        await cleared
        expect(puts().map((req) => req.body?.kind)).toEqual(['restore-clear'])
        expect(result).toBe('x:true')
    })
})

describe('T2-7 the capability gate', () => {
    test('a server without scheduleState answers unsupported for an update and a patch, with zero requests to the state route', async () => {
        net.caps = () => json(200, { checkOnly: true })
        setNodeCommandsOpenForTests(true)
        expect(await updateScheduleState(step(), REFUSALS)).toBe('unsupported')
        expect(await patchScheduleState(() => ({ patch: { set: { a: 1 } }, result: 1 }))).toEqual({ ok: false, reason: 'unsupported' })
        expect(await writeScheduleArm('a', { hv: 1, hash: 'h', at: 1 })).toEqual({ ok: false, reason: 'unsupported' })
        expect(net.requests).toHaveLength(0)
    })

    test('a caps read that fails (5xx, a network error, a body that is not an object) is failed, never unsupported, and is asked again', async () => {
        net.caps = () => json(503, { error: 'x' })
        expect(await updateScheduleState(step(), REFUSALS)).toBe('failed')
        net.caps = () => 'throw'
        expect(await updateScheduleState(step(), REFUSALS)).toBe('failed')
        net.caps = () => json(200, [1])
        expect(await updateScheduleState(step(), REFUSALS)).toBe('failed')
        net.caps = null
        expect(await updateScheduleState(step(), REFUSALS)).toBe('wrote')
        expect(net.capsCalls).toBe(4)
    })

    test('a readable caps answer stands for the page life: one caps request for many steps', async () => {
        await updateScheduleState(step(), REFUSALS)
        await updateScheduleState(step(), REFUSALS)
        await updateScheduleState(step(), REFUSALS)
        expect(net.capsCalls).toBe(1)
    })
})

describe('T2-C the command gate in production', () => {
    test('patch, arm write and Stop answer unsupported with zero requests of any kind', async () => {
        expect(nodeCommandsOpen()).toBe(false)
        expect(await patchScheduleState(() => ({ patch: { set: { a: 1 } }, result: 1 }))).toEqual({ ok: false, reason: 'unsupported' })
        expect(await writeScheduleArm('a', { hv: 1, hash: 'h', at: 1 })).toEqual({ ok: false, reason: 'unsupported' })
        expect(await markScheduleStop('a')).toEqual({ ok: false, reason: 'unsupported' })
        expect(net.requests).toHaveLength(0)
        expect(net.capsCalls).toBe(0)
    })

    test('with the gate opened by the seam, the commands write the server file under the record guard', async () => {
        setNodeCommandsOpenForTests(true)
        expect(await writeScheduleArm('a', { hv: 1, hash: 'h', at: 1 })).toEqual({ ok: true })
        expect(await patchScheduleState(() => ({ patch: { set: { runs: { on: true } } }, result: 'p' }))).toEqual({ ok: true, result: 'p' })
        expect(await writeScheduleArm('a', null)).toEqual({ ok: true })
        expect(file()?.doc).toEqual({ v: 1, arms: {}, runs: { on: true } })
    })

    test('a patch that names v or arms, or a decide whose doc would not read back as v1, sends no PUT', async () => {
        setNodeCommandsOpenForTests(true)
        expect(await patchScheduleState(() => ({ patch: { set: { v: 2 } }, result: 1 }))).toEqual({ ok: false, reason: 'failed' })
        expect(await patchScheduleState(() => ({ patch: { remove: ['arms'] }, result: 1 }))).toEqual({ ok: false, reason: 'failed' })
        expect(await updateScheduleState(() => ({ next: { v: 1, arms: 5 }, result: 'x' }), REFUSALS)).toBe('failed')
        expect(await updateScheduleState(() => ({ next: { v: 2 }, result: 'x' }), REFUSALS)).toBe('failed')
        expect(puts()).toHaveLength(0)
    })
})

describe('T2-11 the attempt budget', () => {
    test('five forced 409s are exactly five decides and five PUTs, then failed: onEnd once, after never', async () => {
        net.onPut = () => json(409, { error: 'x', code: 'schedule-rev', rev: 9, mode: 'ok' })
        const decide = step()
        const after = vi.fn((result: string) => result)
        const onEnd = vi.fn()

        const result = await updateScheduleState(decide, REFUSALS, after, onEnd)

        expect(result).toBe('failed')
        expect(decide).toHaveBeenCalledTimes(5)
        expect(puts()).toHaveLength(5)
        expect(after).not.toHaveBeenCalled()
        expect(onEnd).toHaveBeenCalledTimes(1)
    })

    test('a refusal (locked, unreadable, too large, a bad request) never calls after and ends once', async () => {
        const cases: [Response, string][] = [
            [json(423, { code: 'schedule-lock', reason: 'not-holder' }), 'failed'],
            [json(409, { code: 'schedule-unreadable' }), 'unreadable'],
            [json(413, { code: 'schedule-too-large' }), 'failed'],
            [json(400, { code: 'schedule-bad-request' }), 'failed'],
        ]
        for (const [response, expected] of cases) {
            net.onPut = () => response.clone()
            const after = vi.fn((result: string) => result)
            const onEnd = vi.fn()
            expect(await updateScheduleState(step(), REFUSALS, after, onEnd)).toBe(expected)
            expect(after).not.toHaveBeenCalled()
            expect(onEnd).toHaveBeenCalledTimes(1)
        }
        expect(puts()).toHaveLength(4)
    })

    test('a 429 is waited out and sent again without a new decide', async () => {
        net.onPut = (_req, n) => (n === 1 ? json(429, { error: 'slow' }, { 'retry-after': '0' }) : 'real')
        const decide = step()
        expect(await updateScheduleState(decide, REFUSALS)).toBe('wrote')
        expect(decide).toHaveBeenCalledTimes(1)
        expect(puts()).toHaveLength(2)
    })

    test('a GET that fails is failed with no PUT; an unreadable wrapper is unreadable with no PUT and the bytes stay', async () => {
        net.onGet = () => 'throw'
        expect(await updateScheduleState(step(), REFUSALS)).toBe('failed')
        net.onGet = null
        const bytes = '{"v":2,"rev":1,"doc":{}}'
        const target = statePathOf(net.server.dir)
        await import('node:fs').then((fs) => fs.writeFileSync(target, bytes))
        expect(await updateScheduleState(step(), REFUSALS)).toBe('unreadable')
        expect(puts()).toHaveLength(0)
        expect(readFileSync(target, 'utf8')).toBe(bytes)
    })

    test('a doc the page cannot read (another v inside a readable wrapper) is unreadable too', async () => {
        seed({ v: 2, arms: {} })
        expect(await updateScheduleState(step(), REFUSALS)).toBe('unreadable')
        expect(puts()).toHaveLength(0)
    })
})

describe('T2-2 a lost compare-and-set re-decides on a fresh read', () => {
    test('the second attempt sees the other page\'s change; decide runs twice, after and onEnd once; a closure accumulator reset at the top is empty again', async () => {
        seed({ v: 1, a: 1 })
        net.server.lease.ensure()
        net.onPut = (_req, n) => {
            if (n === 1) {
                rival((doc) => ({ ...doc, b: 2 }))
            }
            return 'real'
        }
        const dropped: string[] = []
        const seen: unknown[] = []
        const after = vi.fn((result: string) => result)
        const onEnd = vi.fn()

        const result = await updateScheduleState((view) => {
            dropped.length = 0
            dropped.push('key')
            seen.push(view.b)
            return { next: { ...view, n: 1 }, result: 'ok' }
        }, REFUSALS, after, onEnd)

        expect(result).toBe('ok')
        expect(seen).toEqual([undefined, 2])
        expect(dropped).toEqual(['key'])
        expect(after).toHaveBeenCalledTimes(1)
        expect(onEnd).toHaveBeenCalledTimes(1)
        expect(file()?.doc).toMatchObject({ a: 1, b: 2, n: 1 })
        expect(puts().map((req) => req.body?.ifRev)).toEqual([1, 2])
        expect(new Set(puts().map((req) => req.body?.writeId)).size).toBe(2)
    })
})

describe('T2-6 an indeterminate write is settled by reading its writeId back', () => {
    test('a lost reply of an applied write: the read-back says applied, there is no second PUT, no second decide', async () => {
        seed({ v: 1 })
        net.onPut = (_req, n) => (n === 1 ? 'drop-after' : 'real')
        const decide = step()
        const after = vi.fn((result: string) => result)

        expect(await updateScheduleState(decide, REFUSALS, after)).toBe('wrote')

        expect(decide).toHaveBeenCalledTimes(1)
        expect(puts()).toHaveLength(1)
        expect(readBacks()).toHaveLength(1)
        expect(readBacks()[0].query.writeId).toBe(puts()[0].body?.writeId)
        expect(file()).toMatchObject({ rev: 2, doc: { n: 1 } })
        expect(after).toHaveBeenCalledTimes(1)
    })

    test('applied counts at any rev: a read-back that answers applied at ifRev + 2 is done', async () => {
        seed({ v: 1 })
        net.onPut = () => 'throw'
        net.onGet = (req) => (req.query.writeId === undefined ? 'real' : json(200, { applied: true, rev: 3, holder: true }))
        expect(await updateScheduleState(step(), REFUSALS)).toBe('wrote')
        expect(puts()).toHaveLength(1)
    })

    test('a 500 write-failed with nothing applied (a rename refused by another process): read back not applied, re-decide, then done', async () => {
        seed({ v: 1 })
        net.onPut = (_req, n) => (n === 1 ? json(500, { error: 'x', code: 'schedule-write-failed' }) : 'real')
        const decide = step()
        expect(await updateScheduleState(decide, REFUSALS)).toBe('wrote')
        expect(decide).toHaveBeenCalledTimes(2)
        expect(puts()).toHaveLength(2)
        expect(readBacks()).toHaveLength(1)
        expect(file()).toMatchObject({ rev: 2, doc: { n: 1 } })
    })

    test('a 500 flush-failed with applied:true is done without a read-back; any other 5xx and a 200 that is not JSON read back', async () => {
        seed({ v: 1 })
        net.onPut = () => json(500, { code: 'schedule-flush-failed', rev: 2, applied: true })
        expect(await updateScheduleState(step(), REFUSALS)).toBe('wrote')
        expect(readBacks()).toHaveLength(0)
        for (const odd of [new Response('upstream', { status: 502 }), new Response('<html>', { status: 200 }), json(200, { oops: true })]) {
            net.requests.length = 0
            net.putCount = 0
            net.onPut = (_req, n) => (n === 1 ? odd.clone() : 'real')
            expect(await updateScheduleState(step(), REFUSALS)).toBe('wrote')
            expect(readBacks()).toHaveLength(1)
        }
    })

    test('the holder restarted and forgot its write ids: rev === ifRev + 1 with exactly the doc sent is done', async () => {
        seed({ v: 1 })
        net.server.lease.ensure()
        net.onPut = (_req, n) => (n === 1 ? 'drop-after' : 'real')
        net.onGet = (req) => {
            if (req.query.writeId !== undefined) {
                const old = net.server
                old.lease.releaseSync()
                net.server = createStateRig({ dir: old.dir })
                net.onGet = null
            }
            return 'real'
        }
        const decide = step()
        expect(await updateScheduleState(decide, REFUSALS)).toBe('wrote')
        expect(decide).toHaveBeenCalledTimes(1)
        expect(puts()).toHaveLength(1)
        expect(file()).toMatchObject({ rev: 2, doc: { n: 1 } })
    })

    test('rev === ifRev + 1 alone is not proof: another page wrote a different doc at that rev, so the step decides again and writes once more', async () => {
        seed({ v: 1 })
        net.server.lease.ensure()
        net.onPut = (_req, n) => {
            if (n === 1) {
                rival((doc) => ({ ...doc, other: true }))
                return 'throw'
            }
            return 'real'
        }
        net.onGet = (req) => {
            if (req.query.writeId !== undefined) {
                // The holder lost its write ids: the fallback must compare the doc.
                const old = net.server
                old.lease.releaseSync()
                net.server = createStateRig({ dir: old.dir })
                net.onGet = null
            }
            return 'real'
        }
        const decide = step()
        expect(await updateScheduleState(decide, REFUSALS)).toBe('wrote')
        expect(decide).toHaveBeenCalledTimes(2)
        expect(puts()).toHaveLength(2)
        expect(file()).toMatchObject({ rev: 3, doc: { other: true, n: 1 } })
    })

    test('a read-back that stays unknown (three tries, waits of 250 ms and 1 s) answers failed, after never', async () => {
        seed({ v: 1 })
        net.onPut = () => 'drop-after'
        net.onGet = (req) => (req.query.writeId !== undefined ? 'throw' : 'real')
        const after = vi.fn((result: string) => result)
        const onEnd = vi.fn()

        expect(await updateScheduleState(step(), REFUSALS, after, onEnd)).toBe('failed')

        expect(readBacks()).toHaveLength(3)
        expect(net.sleeps).toEqual([250, 1000])
        expect(after).not.toHaveBeenCalled()
        expect(onEnd).toHaveBeenCalledTimes(1)
        expect(file()).toMatchObject({ rev: 2 })
    })

    test('a request that hangs is aborted at the timeout: a hung GET is failed, a hung PUT is read back and re-decided', async () => {
        setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { }, timeoutMs: 25 })
        seed({ v: 1 })
        net.onGet = () => 'hang'
        expect(await updateScheduleState(step(), REFUSALS)).toBe('failed')
        net.onGet = null
        net.onPut = (_req, n) => (n === 1 ? 'hang' : 'real')
        const decide = step()
        expect(await updateScheduleState(decide, REFUSALS)).toBe('wrote')
        expect(decide).toHaveBeenCalledTimes(2)
        expect(readBacks()).toHaveLength(1)
    })

    test('a claim whose answer stays unknown stays claimed by this owner: no grant, no registry entry, the same slot is never granted twice and a later slot converts it', async () => {
        const NOW = new Date(2026, 11, 19, 12, 0, 0).getTime()
        const ME: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
        const SLOT = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
        const LATER = { slot: '2026-12-19T11:59:30', slotAt: NOW - 30_000 }
        seed({ v: 1, arms: { r1: { hv: 1, hash: 'H', at: NOW - 3_600_000 } }, runs: { on: true } })
        const port = createStateFileClaimPort({ now: () => NOW, owner: ME })
        const listener = vi.fn((_reports: ScheduleOutcomeReport[]) => { })
        setStrandedClaimListener(listener)
        net.onPut = (_req, n) => (n === 1 ? 'drop-after' : 'real')
        net.onGet = (req) => (req.query.writeId !== undefined ? 'throw' : 'real')

        const lost = await port.claim({ id: 'r1', ...SLOT, armHash: 'H' })

        expect(lost).toEqual({ ok: false, reason: 'failed', reports: [] })
        expect((file()?.doc.ledger as Record<string, Doc>).r1).toMatchObject({ ...SLOT, state: 'claimed', owner: ME })
        expect(isInFlight(ticketKey({ id: 'r1', ...SLOT }))).toBe(false)
        await convertStrandedClaims()
        expect(listener).not.toHaveBeenCalled()
        expect((file()?.doc.ledger as Record<string, Doc>).r1.state).toBe('claimed')

        net.onGet = null
        expect(await port.claim({ id: 'r1', ...SLOT, armHash: 'H' })).toMatchObject({ ok: false, reason: 'resolved' })
        const next = await port.claim({ id: 'r1', ...LATER, armHash: 'H' })
        expect(next).toMatchObject({ ok: true })
        expect((file()?.doc.ledger as Record<string, Doc>).r1).toMatchObject({ ...LATER, state: 'claimed', prior: { ...SLOT, state: 'failed', reason: 'interrupted' } })
    })
})

describe('T2-G and T2-K the record guard on Node', () => {
    test('a decide that adds a grant member sends no PUT and answers failed; the file stays', async () => {
        seed({ v: 1, arms: {} })
        const before = readFileSync(statePathOf(net.server.dir), 'utf8')
        expect(await updateScheduleState((view) => ({ next: { ...view, grantX: { tool: 'x' } }, result: 'x' }), REFUSALS)).toBe('failed')
        expect(await updateScheduleState((view) => ({ next: { ...view, ledger: { a: { handle: 1 } } }, result: 'x' }), REFUSALS)).toBe('failed')
        expect(puts()).toHaveLength(0)
        expect(readFileSync(statePathOf(net.server.dir), 'utf8')).toBe(before)
    })

    test('an id such as grant-1 is an ordinary key of cancels and notices, and a member approval inside an item is refused', async () => {
        const marks = { 'grant-1': { slot: 's', slotAt: 1 } }
        const notices = { 'grant-1': { items: { 'report:1:missed': { id: 'grant-1', slot: 's', slotAt: 1, state: 'missed', at: 2 } } } }
        expect(await updateScheduleState((view) => ({ next: { ...view, cancels: marks, notices }, result: 'ok' }), REFUSALS)).toBe('ok')
        expect(file()?.doc).toMatchObject({ cancels: marks, notices })
        const refused = { 'grant-1': { items: { 'report:1:missed': { approval: { yes: true } } } } }
        expect(await updateScheduleState((view) => ({ next: { ...view, notices: refused }, result: 'ok' }), REFUSALS)).toBe('failed')
        expect(puts()).toHaveLength(1)
    })

    test('a forbidden member a newer build stored stays and never blocks a write', async () => {
        seed({ v: 1, grants: { kept: true } })
        expect(await updateScheduleState(step(), REFUSALS)).toBe('wrote')
        expect(file()?.doc).toMatchObject({ grants: { kept: true }, n: 1 })
    })
})

describe('displaced reports join the same write', () => {
    const owner = { host: 'h', incarnation: 'i', instance: 'n' }
    const unshown = { slot: 's1', slotAt: 10, state: 'missed', at: 11 }

    test('a report the new ledger no longer holds is a notice in the very doc that changes the ledger; one that it keeps is not', async () => {
        seed({ v: 1, ledger: { a: { ...unshown } } })
        const displaced: ScheduleOutcomeReport = { id: 'a', slot: 's1', slotAt: 10, state: 'missed', at: 11 }
        const kept: ScheduleOutcomeReport = { id: 'a', slot: 's2', slotAt: 20, state: 'failed', at: 21 }

        const result = await updateScheduleState(
            (view) => ({ next: { ...view, ledger: { a: { slot: 's3', slotAt: 30, state: 'claimed', at: 31, owner, prior: { slot: 's2', slotAt: 20, state: 'failed', at: 21 } } } }, result: [displaced, kept] }),
            { sealed: [], unsupported: [], unreadable: [], failed: [] },
            undefined,
            undefined,
            (reports) => reports,
        )

        expect(result).toHaveLength(2)
        expect(puts()).toHaveLength(1)
        expect(file()?.doc.notices).toEqual({ a: { items: { 'report:10:missed': { id: 'a', slot: 's1', slotAt: 10, state: 'missed', at: 11 } } } })
        expect((file()?.doc.ledger as Record<string, Doc>).a.state).toBe('claimed')
    })

    test('without displacedOf no notice is written', async () => {
        await updateScheduleState((view) => ({ next: { ...view, n: 1 }, result: 'x' }), REFUSALS)
        expect(file()?.doc.notices).toBeUndefined()
    })
})

describe('the Node restore clear', () => {
    test('arms emptied, restoreGen + 1, ledger and every other member kept, one restore-clear PUT', async () => {
        seed({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { a: { slot: 's' } }, cancels: { a: { slot: 's', slotAt: 1 } }, notices: { a: { items: {} } }, runs: { on: true }, restoreGen: 4, future: [1] })
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(puts()).toHaveLength(1)
        expect(puts()[0].body).toMatchObject({ kind: 'restore-clear', ifRev: 1 })
        expect(puts()[0].body).not.toHaveProperty('replaceUnreadable')
        expect(file()?.doc).toEqual({
            v: 1, arms: {}, ledger: { a: { slot: 's' } }, cancels: { a: { slot: 's', slotAt: 1 } }, notices: { a: { items: {} } }, runs: { on: true }, restoreGen: 5, future: [1],
        })
        expect(JSON.stringify(file()?.doc)).not.toMatch(/approv/i)
        if (result.ok) {
            result.release()
        }
    })

    test('a doc without restoreGen gets 1; a restoreGen that is not an integer counts as none', async () => {
        seed({ v: 1, arms: {} })
        const first = await clearScheduleArmsForRestore()
        if (first.ok) {
            first.release()
        }
        expect(file()?.doc.restoreGen).toBe(1)
        rival((doc) => ({ ...doc, restoreGen: 'x' }))
        resetNodeScheduleForTests()
        setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
        const again = await clearScheduleArmsForRestore()
        expect(again.ok).toBe(true)
        expect(file()?.doc.restoreGen).toBe(1)
    })

    test('an absent file: ok, no PUT, no lock file, nothing created, whatever lock another process holds', async () => {
        writeLockText(net.server.dir, foreignLockText())
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(puts()).toHaveLength(0)
        expect(existsSync(statePathOf(net.server.dir))).toBe(false)
        expect(readFileSync(lockPathOf(net.server.dir), 'utf8')).toBe(foreignLockText())
    })

    test('a server without the capability: ok with no request; a caps read that fails: ok:false and the seal is lifted', async () => {
        seed({ v: 1, arms: { a: 1 } })
        net.caps = () => json(200, { checkOnly: true })
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(net.requests).toHaveLength(0)
        resetNodeScheduleForTests()
        setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
        net.caps = () => json(502, {})
        expect(await clearScheduleArmsForRestore()).toEqual({ ok: false, detail: 'schedule-caps' })
        resetNodeScheduleForTests()
        setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
        net.caps = () => 'throw'
        expect(await clearScheduleArmsForRestore()).toEqual({ ok: false, detail: 'schedule-caps' })
        expect(file()?.doc.arms).toEqual({ a: 1 })
    })

    test('a file under a lock another process holds: ok:false with the lock detail, the doc untouched; an absent file under the same lock was ok above', async () => {
        seed({ v: 1, arms: { a: 1 } })
        writeLockText(net.server.dir, foreignLockText())
        net.server = createStateRig({ dir: net.server.dir })
        const result = await clearScheduleArmsForRestore()
        expect(result).toEqual({ ok: false, detail: 'schedule-lock' })
        expect(file()?.doc).toEqual({ v: 1, arms: { a: 1 } })
    })

    test('a GET that fails is ok:false; a PUT that stays unknown is ok:false; a lost reply that landed is ok', async () => {
        seed({ v: 1, arms: { a: 1 } })
        net.onGet = () => 'throw'
        expect(await clearScheduleArmsForRestore()).toEqual({ ok: false, detail: 'schedule-read' })
        net.onGet = (req) => (req.query.writeId !== undefined ? 'throw' : 'real')
        net.onPut = () => 'throw'
        expect(await clearScheduleArmsForRestore()).toEqual({ ok: false, detail: 'schedule-outcome-unknown' })
        net.onGet = null
        net.onPut = () => 'drop-after'
        const landed = await clearScheduleArmsForRestore()
        expect(landed.ok).toBe(true)
        expect(file()?.doc.arms).toEqual({})
    })

    test('a stale revision re-decides the clear on a fresh read', async () => {
        seed({ v: 1, arms: { a: 1 }, restoreGen: 1 })
        net.server.lease.ensure()
        net.onPut = (_req, n) => {
            if (n === 1) {
                rival((doc) => ({ ...doc, ledger: { late: 1 } }))
            }
            return 'real'
        }
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(puts()).toHaveLength(2)
        expect(file()?.doc).toEqual({ v: 1, arms: {}, restoreGen: 2, ledger: { late: 1 } })
    })

    test('an unreadable wrapper is replaced only here, with replaceUnreadable, by an empty v1 whose generation is above the last one this page saw (1 when it saw none)', async () => {
        seed({ v: 1, arms: {}, restoreGen: 5 })
        await updateScheduleState(() => ({ next: null, result: 'read' }), REFUSALS)
        await import('node:fs').then((fs) => fs.writeFileSync(statePathOf(net.server.dir), '{"v":2,"rev":9,"doc":{}}'))
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(puts()[0].body).toMatchObject({ kind: 'restore-clear', replaceUnreadable: true, doc: { v: 1, arms: {}, restoreGen: 6 } })
        expect(file()?.doc).toEqual({ v: 1, arms: {}, restoreGen: 6 })
        if (result.ok) {
            result.release()
        }

        resetNodeScheduleForTests()
        setNodeScheduleTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth', sleep: async () => { } })
        await import('node:fs').then((fs) => fs.writeFileSync(statePathOf(net.server.dir), 'not json'))
        net.server.lease.releaseSync()
        net.server = createStateRig({ dir: net.server.dir })
        const fresh = await clearScheduleArmsForRestore()
        expect(fresh.ok).toBe(true)
        expect(file()?.doc).toEqual({ v: 1, arms: {}, restoreGen: 1 })
    })

    test('a readable wrapper whose doc is another v is replaced without the unreadable flag, kept bytes never otherwise', async () => {
        seed({ v: 2, arms: { a: 1 } })
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(puts()[0].body).not.toHaveProperty('replaceUnreadable')
        expect(file()?.doc).toEqual({ v: 1, arms: {}, restoreGen: 1 })
    })

    test('the whole restore step: the state clear runs on the Node file before the Node arm clear and the seal holds until released', async () => {
        seed({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } } })
        const result = await disarmSchedulesForRestore()
        expect(result.ok).toBe(true)
        expect(file()?.doc).toMatchObject({ arms: {}, restoreGen: 1 })
        if (result.ok) {
            result.release()
        }
    })
})

describe('a store injected without a kind', () => {
    test('the restore clear keeps the byte-store path: the arms are emptied there and no request leaves', async () => {
        env.kind = 'unknown'
        const store = env.store as ReturnType<typeof createMemoryByteStore>
        store.files.set('consent/schedule-state.json', new TextEncoder().encode(JSON.stringify({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { x: 1 } })))
        const fetched = vi.fn()
        vi.stubGlobal('fetch', fetched)
        setNodeScheduleTransportForTests(null)

        const result = await clearScheduleArmsForRestore()

        expect(result.ok).toBe(true)
        expect(JSON.parse(new TextDecoder().decode(store.files.get('consent/schedule-state.json')))).toEqual({ v: 1, arms: {}, ledger: { x: 1 } })
        expect(fetched).not.toHaveBeenCalled()
        if (result.ok) {
            result.release()
        }
    })
})

describe('a Node-kind store injected without a request-auth producer', () => {
    beforeEach(() => {
        env.auth = false
    })
    afterEach(() => {
        env.auth = true
    })

    test('the restore clear keeps the byte-store path: the arms are emptied there and no request leaves', async () => {
        const store = env.store as ReturnType<typeof createMemoryByteStore>
        store.files.set('consent/schedule-state.json', new TextEncoder().encode(JSON.stringify({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { x: 1 } })))
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(JSON.parse(new TextDecoder().decode(store.files.get('consent/schedule-state.json')))).toEqual({ v: 1, arms: {}, ledger: { x: 1 } })
        expect(net.requests).toHaveLength(0)
        expect(net.capsCalls).toBe(0)
        if (result.ok) {
            result.release()
        }
    })

    test('a step answers unsupported as before the backend existed, and no request leaves', async () => {
        const refusals = { sealed: 'sealed', unsupported: 'unsupported', unreadable: 'unreadable', failed: 'failed' }
        expect(await updateScheduleState(() => ({ next: null, result: 'ran' }), refusals)).toBe('unsupported')
        setNodeCommandsOpenForTests(true)
        expect(await writeScheduleArm('a', { hv: 1, hash: 'h', at: 1 })).toEqual({ ok: false, reason: 'unsupported' })
        expect(await patchScheduleState(() => ({ patch: null, result: 1 }))).toEqual({ ok: false, reason: 'unsupported' })
        expect(net.requests).toHaveLength(0)
        expect(net.capsCalls).toBe(0)
    })
})

describe('the Stop mark', () => {
    const claimed = { slot: 's1', slotAt: 10, state: 'claimed', at: 11, owner: { host: 'h', incarnation: 'i', instance: 'n' }, attempts: 1 }

    test('only while the entry is claimed: cancels[id] = { slot, slotAt }, every other member kept', async () => {
        setNodeCommandsOpenForTests(true)
        seed({ v: 1, ledger: { a: claimed, b: { ...claimed, state: 'done' } }, runs: { on: true } })
        expect(await markScheduleStop('a')).toEqual({ ok: true, marked: true })
        expect(file()?.doc).toMatchObject({ cancels: { a: { slot: 's1', slotAt: 10 } }, runs: { on: true } })
        expect(Object.keys(file()?.doc.cancels as object)).toEqual(['a'])
    })

    test('a finished, absent or opaque entry is not running: marked false and no PUT', async () => {
        setNodeCommandsOpenForTests(true)
        seed({ v: 1, ledger: { b: { ...claimed, state: 'done' }, c: 5 } })
        for (const id of ['b', 'c', 'ghost']) {
            expect(await markScheduleStop(id)).toEqual({ ok: true, marked: false })
        }
        expect(puts()).toHaveLength(0)
    })

    test('Stop is refused sealed, and unsupported on a Tauri page', async () => {
        setNodeCommandsOpenForTests(true)
        seed({ v: 1, ledger: { a: claimed } })
        env.kind = 'tauri'
        expect(await markScheduleStop('a')).toEqual({ ok: false, reason: 'unsupported' })
        env.kind = 'node'
        const cleared = await clearScheduleArmsForRestore()
        expect(await markScheduleStop('a')).toEqual({ ok: false, reason: 'sealed' })
        if (cleared.ok) {
            cleared.release()
        }
        expect(file()?.doc.cancels).toBeUndefined()
    })
})

describe('T2-14 the notify seam', () => {
    const clock = { kind: 'clock-changed' as const, id: 'a', slotAt: 42 }

    test('false until the notice is confirmed written, true after it and with no second write; the notice is a clock item', async () => {
        const notify = await createNodeNoticeNotifier()
        expect(notify(clock)).toBe(false)
        await vi.waitFor(() => expect(notify(clock)).toBe(true))
        expect(puts()).toHaveLength(1)
        expect(puts()[0].body).toMatchObject({ kind: 'notice' })
        expect(file()?.doc.notices).toEqual({ a: { items: { 'clock:42': { id: 'a', slotAt: 42 } } } })
        expect(notify(clock)).toBe(true)
        expect(puts()).toHaveLength(1)
    })

    test('a second call while the first write is pending is false and sends no second write; a failed write is retried by the next call', async () => {
        let release: (() => void) | null = null
        const held = new Promise<void>((resolve) => { release = resolve })
        net.onPut = (_req, n) => (n === 1 ? json(400, { code: 'schedule-bad-request' }) : 'real')
        const realFetch = routeFetch
        setNodeScheduleTransportForTests({
            fetch: async (url, init) => {
                if (init.method === 'PUT' && net.putCount === 0) {
                    await held
                }
                return await realFetch(url, init)
            },
            authHeader: async () => 'auth',
            sleep: async () => { },
        })
        const notify = await createNodeNoticeNotifier()
        expect(notify(clock)).toBe(false)
        expect(notify(clock)).toBe(false)
        release?.()
        await vi.waitFor(() => expect(puts()).toHaveLength(1))
        await vi.waitFor(() => expect(notify(clock)).toBe(false))
        await vi.waitFor(() => expect(puts().length).toBeGreaterThanOrEqual(2))
        await vi.waitFor(() => expect(notify(clock)).toBe(true))
        expect(file()?.doc.notices).toEqual({ a: { items: { 'clock:42': { id: 'a', slotAt: 42 } } } })
    })

    test('an event that is not clock-changed answers false and writes nothing', async () => {
        const notify = await createNodeNoticeNotifier()
        expect(notify({ kind: 'outcome', report: { id: 'a', slot: 's', slotAt: 1, state: 'failed', at: 2 } })).toBe(false)
        expect(notify({ kind: 'probe-gave-up' })).toBe(false)
        await Promise.resolve()
        expect(net.requests).toHaveLength(0)
    })

    test('a server without the capability never confirms', async () => {
        net.caps = () => json(200, {})
        const notify = await createNodeNoticeNotifier()
        expect(notify(clock)).toBe(false)
        await vi.waitFor(() => expect(net.capsCalls).toBe(1))
        await Promise.resolve()
        expect(notify(clock)).toBe(false)
        expect(puts()).toHaveLength(0)
    })
})

describe('the Tauri path is never reached from a Node page and Node is never reached from a Tauri page', () => {
    test('on a Tauri page no request leaves and the byte store is used', async () => {
        env.kind = 'tauri'
        const fetched = vi.fn()
        vi.stubGlobal('fetch', fetched)
        setNodeScheduleTransportForTests(null)
        const store = env.store as ReturnType<typeof createMemoryByteStore>
        expect(await updateScheduleState(() => ({ next: { v: 1, n: 1 }, result: 'ok' }), REFUSALS)).toBe('ok')
        expect(fetched).not.toHaveBeenCalled()
        expect(store.writes).toHaveLength(1)
    })
})
