// @vitest-environment node
/**
 * `nodeCaps()`: one memoized read of `/api/caps` per page life, never rejecting, with the server clock offset.
 * The stub rows are offline; the offset rows run against the real server with tokens signed on the real clock while
 * the page's `Date` is faked.
 */
import { createRequire } from 'node:module'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { forgetUnusableNodeCaps, nodeCaps, setNodeCapsLimit, setNodeCapsSourceForTests } from '../nodeStorage'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { realClockAuth } from './realClockAuth'

// nodeStorage imports the alert and language modules, which read `window`; every request here carries an explicit auth source.
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(), waitAlert: vi.fn(async () => { }) }))
vi.mock('src/ts/util', () => ({
    base64url: (source: Uint8Array | ArrayBuffer) => Buffer.from(source as Uint8Array).toString('base64url'),
    getKeypairStore: vi.fn(),
    saveKeypairStore: vi.fn(),
}))

function reply(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

afterEach(() => {
    vi.useRealTimers()
    setNodeCapsLimit(null)
    setNodeCapsSourceForTests()
})

describe('nodeCaps with a fetch stub', () => {
    test('reads once per page life and parses the flags', async () => {
        const fetch = vi.fn(async () => reply({ workspace: 1, libraryProxy: 1, privateProxy: true, now: 1_000 }))
        setNodeCapsSourceForTests({ url: 'u', fetch, authHeader: async () => 'tok' })
        const first = await nodeCaps()
        const second = await nodeCaps()
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(second).toBe(first)
        expect(first).toMatchObject({ ok: true, workspace: true, libraryProxy: true, privateProxy: true })
        expect(fetch).toHaveBeenCalledWith('u', expect.objectContaining({ headers: { 'risu-auth': 'tok' } }))
    })

    test('a flag is true only for its exact value', async () => {
        setNodeCapsSourceForTests({ fetch: async () => reply({ workspace: true, libraryProxy: 2, privateProxy: 1 }), authHeader: async () => 't' })
        expect(await nodeCaps()).toMatchObject({ ok: true, workspace: false, libraryProxy: false, privateProxy: false, serverClockOffset: 0 })
    })

    test('mcpTokens is true only for the JSON value 1; a failed read has none', async () => {
        for (const value of [true, '1', 2, 0, null, undefined]) {
            setNodeCapsSourceForTests({ fetch: async () => reply({ mcpTokens: value }), authHeader: async () => 't' })
            expect((await nodeCaps()).mcpTokens, JSON.stringify(value) ?? 'undefined').toBe(false)
        }
        setNodeCapsSourceForTests({ fetch: async () => reply({ mcpTokens: 1 }), authHeader: async () => 't' })
        expect((await nodeCaps()).mcpTokens).toBe(true)
        setNodeCapsSourceForTests({ fetch: async () => { throw new TypeError('down') }, authHeader: async () => 't' })
        expect((await nodeCaps()).mcpTokens).toBeUndefined()
    })

    test('mcpPrograms is `on` for 1, `off` for 0 and `absent` for anything else; a failed read has none', async () => {
        for (const [value, expected] of [[1, 'on'], [0, 'off'], [true, 'absent'], ['1', 'absent'], [2, 'absent'], [null, 'absent'], [undefined, 'absent']] as const) {
            setNodeCapsSourceForTests({ fetch: async () => reply({ mcpPrograms: value }), authHeader: async () => 't' })
            expect((await nodeCaps()).mcpPrograms, JSON.stringify(value) ?? 'undefined').toBe(expected)
        }
        setNodeCapsSourceForTests({ fetch: async () => { throw new TypeError('down') }, authHeader: async () => 't' })
        expect((await nodeCaps()).mcpPrograms).toBeUndefined()
    })

    test('scheduleRunner is true only for the JSON value true; a failed read is false', async () => {
        for (const value of [1, '1', 'true', 0, null, undefined]) {
            setNodeCapsSourceForTests({ fetch: async () => reply({ scheduleRunner: value }), authHeader: async () => 't' })
            expect((await nodeCaps()).scheduleRunner, JSON.stringify(value) ?? 'undefined').toBe(false)
        }
        setNodeCapsSourceForTests({ fetch: async () => reply({ scheduleRunner: true }), authHeader: async () => 't' })
        expect((await nodeCaps()).scheduleRunner).toBe(true)
        setNodeCapsSourceForTests({ fetch: async () => { throw new TypeError('down') }, authHeader: async () => 't' })
        expect((await nodeCaps()).scheduleRunner).toBe(false)
    })

    test('a failure is memoized as ok:false with no flags and no offset, and never rejects', async () => {
        const fetch = vi.fn(async () => { throw new TypeError('down') })
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        const caps = await nodeCaps()
        expect(caps).toEqual({ ok: false, workspace: false, libraryProxy: false, privateProxy: false, scheduleRunner: false, serverClockOffset: 0, workspaceUndo: null })
        await nodeCaps()
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    test('a refusal, a rejected auth and a non-object body are all ok:false', async () => {
        setNodeCapsSourceForTests({ fetch: async () => reply({}, 401), authHeader: async () => 't' })
        expect((await nodeCaps()).ok).toBe(false)
        setNodeCapsSourceForTests({ fetch: async () => reply({}), authHeader: async () => { throw new Error('no key') } })
        expect((await nodeCaps()).ok).toBe(false)
        setNodeCapsSourceForTests({ fetch: async () => new Response('null', { status: 200 }), authHeader: async () => 't' })
        expect((await nodeCaps()).ok).toBe(false)
    })

    test('the offset is server time minus the page time at the request midpoint, and a malformed now gives 0', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(10_000)
        setNodeCapsSourceForTests({ fetch: async () => reply({ now: 14_500 }), authHeader: async () => 't' })
        expect((await nodeCaps()).serverClockOffset).toBe(4_500)
        setNodeCapsSourceForTests({ fetch: async () => reply({ now: 5_000 }), authHeader: async () => 't' })
        expect((await nodeCaps()).serverClockOffset).toBe(-5_000)
        for (const now of ['x', null, Number.NaN, undefined]) {
            setNodeCapsSourceForTests({ fetch: async () => reply({ now }), authHeader: async () => 't' })
            expect((await nodeCaps()).serverClockOffset).toBe(0)
        }
    })

    test('a slow request is measured at its midpoint, not at its start or end', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(10_000)
        // The server stamps `now` as the request passes its middle: 1 s after the start of a 2 s round trip.
        const fetch = vi.fn(async () => {
            vi.setSystemTime(12_000)
            return reply({ now: 15_000 })
        })
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        expect((await nodeCaps()).serverClockOffset).toBe(4_000)
    })

    test('the setter drops the memo', async () => {
        setNodeCapsSourceForTests({ fetch: async () => reply({ workspace: 1 }), authHeader: async () => 't' })
        expect((await nodeCaps()).workspace).toBe(true)
        setNodeCapsSourceForTests({ fetch: async () => reply({}), authHeader: async () => 't' })
        expect((await nodeCaps()).workspace).toBe(false)
    })
})

describe('nodeCaps on the runner page', () => {
    const LIMIT = 30_000
    const FAILED = { ok: false, workspace: false, libraryProxy: false, serverClockOffset: 0, workspaceUndo: null }
    const bodyWithoutEnd = (): Response => new Response(new ReadableStream<Uint8Array>({ start: () => { } }), { status: 200 })

    test.each([
        ['never answers', () => new Promise<Response>(() => { })],
        ['never ends its body', async () => bodyWithoutEnd()],
    ] as [string, () => Promise<Response>][])('a server that %s is a failed read at the limit, and the request is aborted', async (_label, answer) => {
        vi.useFakeTimers()
        const fetch = vi.fn((_url: string, _init: RequestInit) => answer())
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        setNodeCapsLimit(LIMIT)
        let caps: unknown = 'pending'
        void nodeCaps().then((value) => { caps = value })
        await vi.advanceTimersByTimeAsync(LIMIT - 1)
        expect(caps).toBe('pending')
        await vi.advanceTimersByTimeAsync(1)
        expect(caps).toMatchObject(FAILED)
        expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true)
    })

    test('setting the limit drops a read begun without one', async () => {
        const fetch = vi.fn<() => Promise<Response>>(() => new Promise<Response>(() => { }))
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        void nodeCaps()
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
        setNodeCapsLimit(LIMIT)
        fetch.mockImplementation(async () => reply({ workspace: 1 }))
        expect((await nodeCaps()).workspace).toBe(true)
    })

    test.each([
        ['a failed read', () => { throw new TypeError('down') }],
        ['an answer without a workspace', () => reply({ libraryProxy: 1 })],
    ] as [string, () => Response][])('%s stands until the next run, which asks again', async (_label, first) => {
        const fetch = vi.fn(async () => first())
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        setNodeCapsLimit(LIMIT)
        const early = await nodeCaps()
        fetch.mockImplementation(async () => reply({ workspace: 1, libraryProxy: 1, now: 5 }))
        // Within one run every reader sees the first answer, though the server would answer otherwise now.
        expect(await nodeCaps()).toBe(early)
        expect(fetch).toHaveBeenCalledTimes(1)
        forgetUnusableNodeCaps()
        expect(await nodeCaps()).toMatchObject({ ok: true, workspace: true })
        expect(fetch).toHaveBeenCalledTimes(2)
    })

    test('an answer with a workspace stands for the page life, and a read under way is not asked twice', async () => {
        let answer: (response: Response) => void = () => { }
        const fetch = vi.fn(() => new Promise<Response>((resolve) => { answer = resolve }))
        setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        setNodeCapsLimit(LIMIT)
        const first = nodeCaps()
        forgetUnusableNodeCaps()
        const second = nodeCaps()
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
        answer(reply({ workspace: 1, now: 1 }))
        const caps = await first
        expect(await second).toBe(caps)
        forgetUnusableNodeCaps()
        expect(await nodeCaps()).toBe(caps)
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    test('compatibility guard: with no limit the request carries no signal and a silent server is waited for', async () => {
        // A fresh module, as a page that never sets a limit loads it.
        vi.resetModules()
        const fresh = await import('../nodeStorage')
        vi.useFakeTimers()
        const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => { }))
        fresh.setNodeCapsSourceForTests({ fetch, authHeader: async () => 't' })
        let settled = false
        void fresh.nodeCaps().then(() => { settled = true })
        await vi.advanceTimersByTimeAsync(60 * 60_000)
        expect(settled).toBe(false)
        expect(fetch.mock.calls[0][1]).not.toHaveProperty('signal')
        expect(vi.getTimerCount()).toBe(0)
    })
})

/** `nodeCaps()` over a server that answers `body`. */
async function capsOfBody(body: unknown) {
    setNodeCapsSourceForTests({ fetch: async () => reply(body), authHeader: async () => 't' })
    return await nodeCaps()
}

describe('the Undo limits in the caps answer', () => {
    const limits = { changes: 200, bytes: 6_000_000, days: 60 }

    test('the three numbers are read, and unknown keys beside them are ignored', async () => {
        expect((await capsOfBody({ workspaceUndo: limits })).workspaceUndo).toEqual(limits)
        expect((await capsOfBody({ workspaceUndo: { ...limits, bytes: Number.MAX_SAFE_INTEGER } })).workspaceUndo)
            .toEqual({ ...limits, bytes: Number.MAX_SAFE_INTEGER })
        expect((await capsOfBody({ workspaceUndo: { ...limits, total: 1 } })).workspaceUndo).toEqual(limits)
    })

    test('a server without the field has the fixed limits', async () => {
        expect((await capsOfBody({ workspace: 1 })).workspaceUndo).toBe('default')
    })

    test('a field that does not hold all three numbers is unknown as a whole', async () => {
        const bad: unknown[] = [null, [], 'x', {}]
        for (const key of ['changes', 'bytes', 'days'] as const) {
            bad.push({ ...limits, [key]: undefined })
            for (const value of ['200', 0, -1, 1.5, 1e20, null]) {
                bad.push({ ...limits, [key]: value })
            }
        }
        for (const workspaceUndo of bad) {
            expect((await capsOfBody({ workspaceUndo })).workspaceUndo, JSON.stringify(workspaceUndo)).toBeNull()
        }
    })

    test('a read that fails, is refused or answers no object leaves the limits unknown', async () => {
        setNodeCapsSourceForTests({ fetch: async () => { throw new TypeError('down') }, authHeader: async () => 't' })
        expect((await nodeCaps()).workspaceUndo).toBeNull()
        setNodeCapsSourceForTests({ fetch: async () => reply({}, 401), authHeader: async () => 't' })
        expect((await nodeCaps()).workspaceUndo).toBeNull()
        expect((await capsOfBody(7)).workspaceUndo).toBeNull()
    })

    test.each([
        { label: 'of 400 digits', bytes: '9'.repeat(400) },
        { label: 'one above the largest safe integer', bytes: '9007199254740992' },
    ])('a byte limit $label reaches the page as the largest safe integer', async ({ bytes }) => {
        const { resolveUndoLimits } = createRequire(import.meta.url)('../../../../server/node/undoLimits.cjs') as {
            resolveUndoLimits(env: Record<string, string>, log: (line: string) => void): unknown
        }
        const sent = resolveUndoLimits({ RISU_WORKSPACE_UNDO_MAX_CHANGES: '200', RISU_WORKSPACE_UNDO_MAX_BYTES: bytes, RISU_WORKSPACE_UNDO_MAX_DAYS: '60' }, () => { })
        expect((await capsOfBody({ workspaceUndo: sent })).workspaceUndo).toEqual({ changes: 200, bytes: 9007199254740991, days: 60 })
    })
})

describe('the server clock offset against the real server', () => {
    let fixture: NodeServerFixture

    beforeAll(async () => {
        fixture = await startNodeServer()
    }, 60_000)

    afterAll(async () => {
        await fixture?.stop()
    })

    async function serverNow(): Promise<number> {
        const response = await fetch(`${fixture.baseUrl}/api/caps`, { headers: { 'risu-auth': await realClockAuth(fixture)() } })
        const body = await response.json() as { now: number }
        return body.now
    }

    test.each([
        { label: 'a page 15 minutes fast', skew: 15 * 60_000 },
        { label: 'a page 2 hours slow', skew: -2 * 60 * 60_000 },
    ])('$label measures an offset of the negated skew', async ({ skew }) => {
        const auth = realClockAuth(fixture)
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(vi.getRealSystemTime() + skew)
        setNodeCapsSourceForTests({ url: `${fixture.baseUrl}/api/caps`, authHeader: auth })
        const before = await serverNow()
        const caps = await nodeCaps()
        const after = await serverNow()
        expect(caps.ok).toBe(true)
        // offset = server - page, and the page runs `skew` ahead of the server.
        expect(caps.serverClockOffset).toBeGreaterThan(-skew - 2_000)
        expect(caps.serverClockOffset).toBeLessThan(-skew + 2_000)
        expect(before).toBeLessThanOrEqual(after)
        expect(Math.abs(Date.now() + caps.serverClockOffset - after)).toBeLessThan(2_000)
    })
})
