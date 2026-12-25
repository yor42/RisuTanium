// @vitest-environment node
/**
 * The Node folder backend over a fetch stub: the factory, the request gate (a handle or a foreign root sends nothing) and the
 * status map of reads and writes. The real routes are in `nodeFolderBackendServer.test.ts`.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createFolderBackend } from '../folderBackend'
import { createNodeFolderBackend, nodeFolderPage, nodeWorkspaceRequest, readBoundWorkspaceIds, setNodeFolderRequestLimit, setNodeFolderSourceForTests } from '../folderBackendNode'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const ROOT = `node-workspace:${ID}`
const HASH = 'a'.repeat(64)

type Answer = { status: number, body?: unknown, raw?: string } | 'network'

function stub(answer: Answer) {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
        if (answer === 'network') {
            throw new TypeError('fetch failed')
        }
        const text = answer.raw ?? JSON.stringify(answer.body ?? {})
        return new Response(text, { status: answer.status })
    })
    return { fetch, backend: createNodeFolderBackend({ fetch, authHeader: async () => 'tok', origin: 'http://h' }) }
}

afterEach(() => {
    vi.useRealTimers()
    setNodeFolderRequestLimit(null)
    setNodeFolderSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
})

describe('the request gate', () => {
    test('a handle, a foreign root and a malformed address send nothing', async () => {
        const { fetch, backend } = stub({ status: 200, body: { ok: true } })
        expect(await backend.checkRoot({ handle: 'h'.repeat(32) })).toEqual({ ok: false, code: 'folder-unsupported' })
        expect(await backend.list({ handle: 'h' }, '', 10)).toEqual({ ok: false, code: 'folder-unsupported' })
        expect(await backend.hash('/work/proj', 'a.md')).toEqual({ ok: false, code: 'invalid' })
        expect(await backend.hash(`node-workspace:${ID.toUpperCase()}`, 'a.md')).toEqual({ ok: false, code: 'invalid' })
        expect(await backend.hash({ root: ROOT, handle: 'x' } as never, 'a.md')).toEqual({ ok: false, code: 'invalid' })
        expect(await backend.write('/work/proj', 'a.md', new Uint8Array(1), 'absent', '.rt-0000000000000000.tmp')).toEqual({ ok: false, code: 'invalid' })
        expect(await backend.write({ handle: 'h' }, 'a.md', new Uint8Array(1), 'absent', '.rt-0000000000000000.tmp')).toEqual({ ok: false, code: 'folder-unsupported' })
        expect(await backend.move('C:\\x', 'a', 'b', HASH, '0'.repeat(16))).toEqual({ ok: false, code: 'invalid' })
        expect(await backend.delete({ handle: 'h' }, 'a', HASH, '0'.repeat(16))).toEqual({ ok: false, code: 'folder-unsupported' })
        expect(await backend.removeTemp('/x', '', '.rt-0000000000000000.tmp', '0'.repeat(16))).toEqual({ ok: false, code: 'invalid' })
        expect(fetch).not.toHaveBeenCalled()
    })

    test('pick, retain, forget and forgetAll are unsupported without a request', async () => {
        const { fetch, backend } = stub({ status: 200 })
        for (const call of [backend.pick(), backend.retain([]), backend.forget(ROOT), backend.forgetAll()]) {
            expect(await call).toEqual({ ok: false, code: 'folder-unsupported' })
        }
        expect(fetch).not.toHaveBeenCalled()
    })

    test('writesOutstanding answers false', async () => {
        expect(await stub({ status: 500 }).backend.writesOutstanding()).toBe(false)
    })
})

describe('the read status map', () => {
    test('a 200 parses and the request names the root, the route and the auth', async () => {
        const { fetch, backend } = stub({ status: 200, body: { ok: true, hash: HASH, size: 3, mode: null } })
        expect(await backend.hash(ROOT, 'a.md')).toEqual({ ok: true, hash: HASH, size: 3, mode: null })
        const [url, init] = fetch.mock.calls[0]
        expect(url).toBe('http://h/api/workspace/fs/hash')
        expect(init.headers).toMatchObject({ 'risu-auth': 'tok', 'content-type': 'application/json' })
        expect(JSON.parse(init.body as string)).toEqual({ root: ROOT, rel: 'a.md' })
    })

    test.each([
        ['a malformed 200 body', { status: 200, raw: 'not json' }, 'io'],
        ['a 200 of another shape', { status: 200, body: { hash: 5 } }, 'io'],
        ['a 400 with a known code', { status: 400, body: { ok: false, code: 'invalid' } }, 'invalid'],
        ['a 409 with a known code', { status: 409, body: { ok: false, code: 'link' } }, 'link'],
        ['a 409 with an unknown code', { status: 409, body: { ok: false, code: 'bogus' } }, 'io'],
        ['a 409 with no body', { status: 409, raw: '' }, 'io'],
        ['a 404', { status: 404, body: { ok: false, code: 'workspace-unavailable' } }, 'folder-unsupported'],
        ['a 500', { status: 500 }, 'io'],
        ['a 401', { status: 401 }, 'io'],
        ['a network failure', 'network', 'io'],
    ] as [string, Answer, string][])('%s', async (_label, answer, code) => {
        expect(await stub(answer).backend.hash(ROOT, 'a.md')).toEqual({ ok: false, code })
    })
})

describe('the write status map', () => {
    const write = (answer: Answer) => stub(answer).backend.write(ROOT, 'a.md', new Uint8Array([1, 2]), 'absent', '.rt-0000000000000000.tmp')

    test('a 200 is flushed and the request carries the raw body and the header arguments', async () => {
        const { fetch, backend } = stub({ status: 200, body: { ok: true, flushed: true } })
        expect(await backend.write(ROOT, 'a.md', new Uint8Array([1, 2]), 'absent', '.rt-0000000000000000.tmp', 0o644)).toEqual({ ok: true, flushed: true })
        const [url, init] = fetch.mock.calls[0]
        expect(url).toBe('http://h/api/workspace/fs/write')
        const header = (init.headers as Record<string, string>)['x-risu-folder-args']
        expect(JSON.parse(decodeURIComponent(header))).toEqual({ root: ROOT, rel: 'a.md', expectPreHash: 'absent', tmp: '.rt-0000000000000000.tmp', size: 2, mode: 0o644 })
        expect(init.body).toEqual(new Uint8Array([1, 2]))
    })

    test.each([
        ['a known 409 code is definite', { status: 409, body: { ok: false, code: 'changed' } }, { ok: false, code: 'changed' }],
        ['workspace-full is definite', { status: 409, body: { ok: false, code: 'workspace-full' } }, { ok: false, code: 'workspace-full' }],
        ['a known 400 code is definite', { status: 400, body: { ok: false, code: 'invalid' } }, { ok: false, code: 'invalid' }],
        ['an unknown 409 code leaves the outcome unknown', { status: 409, body: { ok: false, code: 'bogus' } }, { ok: false, unknown: true }],
        ['a 409 with no readable body is unknown', { status: 409, raw: '<html>' }, { ok: false, unknown: true }],
        ['a 404 is unsupported', { status: 404 }, { ok: false, code: 'folder-unsupported' }],
        ['a 413 is too large', { status: 413 }, { ok: false, code: 'too-large' }],
        ['a 401 is io', { status: 401 }, { ok: false, code: 'io' }],
        ['a 403 is io', { status: 403 }, { ok: false, code: 'io' }],
        ['a 429 is io', { status: 429 }, { ok: false, code: 'io' }],
        ['a 500 is unknown', { status: 500 }, { ok: false, unknown: true }],
        ['a 502 is unknown', { status: 502 }, { ok: false, unknown: true }],
        ['a network failure is unknown', 'network', { ok: false, unknown: true }],
        ['a malformed 200 is unknown', { status: 200, body: { ok: true } }, { ok: false, unknown: true }],
        ['a 200 that is not json is unknown', { status: 200, raw: 'x' }, { ok: false, unknown: true }],
        ['an unclassified status is unknown', { status: 418 }, { ok: false, unknown: true }],
    ] as [string, Answer, unknown][])('%s', async (_label, answer, expected) => {
        expect(await write(answer)).toEqual(expected)
    })

    test('remove-temp, move and delete use the same map', async () => {
        expect(await stub({ status: 200, body: { ok: true, removed: true, flushed: false } }).backend.removeTemp(ROOT, '', '.rt-0000000000000000.tmp', '0'.repeat(16))).toEqual({ ok: true, removed: true, flushed: false })
        expect(await stub({ status: 500 }).backend.move(ROOT, 'a', 'b', HASH, '0'.repeat(16))).toEqual({ ok: false, unknown: true })
        expect(await stub({ status: 409, body: { code: 'in-use' } }).backend.delete(ROOT, 'a', HASH, '0'.repeat(16))).toEqual({ ok: false, code: 'in-use' })
    })
})

describe('the factory and the bound ids', () => {
    test('a Node page that is not a Tauri shell gets the Node backend; any other page does not send to the server', async () => {
        const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true, hash: HASH, size: 1, mode: null }), { status: 200 }))
        setNodeFolderSourceForTests({ fetch, authHeader: async () => 't', origin: 'http://h' })
        expect(nodeFolderPage()).toBe(false)
        await createFolderBackend().hash(ROOT, 'a.md')
        expect(fetch).not.toHaveBeenCalled()
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        expect(nodeFolderPage()).toBe(true)
        expect(await createFolderBackend().hash(ROOT, 'a.md')).toMatchObject({ ok: true })
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    test('the bound ids are the lowercase uuids of `on`, and `epochs` is ignored', async () => {
        const answer = (body: unknown, status = 200) => setNodeFolderSourceForTests({ fetch: async () => new Response(JSON.stringify(body), { status }), authHeader: async () => 't', origin: 'http://h' })
        answer({ ok: true, on: [ID], epochs: { [ID]: 'zz' } })
        expect(await readBoundWorkspaceIds()).toEqual([ID])
        answer({ ok: true, on: [] })
        expect(await readBoundWorkspaceIds()).toEqual([])
        for (const body of [{ ok: true }, { on: 'x' }, { on: [5] }, { on: [ID.toUpperCase()] }, { on: ['not-an-id'] }]) {
            answer(body)
            expect(await readBoundWorkspaceIds()).toBeNull()
        }
        answer({ on: [ID] }, 404)
        expect(await readBoundWorkspaceIds()).toBeNull()
        setNodeFolderSourceForTests({ fetch: async () => { throw new TypeError('down') }, authHeader: async () => 't' })
        expect(await readBoundWorkspaceIds()).toBeNull()
    })
})

describe('the time limit of the runner page', () => {
    const LIMIT = 30_000
    const TMP = '.rt-0000000000000000.tmp'
    const UNKNOWN = { ok: false, unknown: true }

    /** A server that takes the request and never answers. It ignores the abort, so only the page's own limit can end the wait. */
    const silent = () => vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => { }))
    /** A server that answers `status` and starts a body that never ends. */
    const endless = (status: number) => vi.fn(async (_url: string, _init: RequestInit) => new Response(new ReadableStream<Uint8Array>({
        start: (controller) => { controller.enqueue(new TextEncoder().encode('{"ok":true,')) },
    }), { status }))

    /** The answer of `call` once `ms` have passed on the fake clock, or 'pending'. */
    async function after<T>(call: Promise<T>, ms: number): Promise<T | 'pending'> {
        let answer: T | 'pending' = 'pending'
        void call.then((value) => { answer = value })
        await vi.advanceTimersByTimeAsync(ms)
        return answer
    }

    test.each([
        ['never answers', silent],
        ['starts a 200 whose body never ends', () => endless(200)],
        ['starts a 409 whose body never ends', () => endless(409)],
    ] as [string, () => ReturnType<typeof silent>][])('a server that %s: a read is io and a write unknown at the limit, and the request is aborted', async (_label, make) => {
        vi.useFakeTimers()
        setNodeFolderRequestLimit(LIMIT)
        const fetch = make()
        const backend = createNodeFolderBackend({ fetch, authHeader: async () => 't', origin: 'http://h' })
        const early = backend.list(ROOT, '', 10)
        expect(await after(early, LIMIT - 1)).toBe('pending')
        expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false)
        expect(await after(early, 1)).toEqual({ ok: false, code: 'io' })
        expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true)
        for (const read of [() => backend.checkRoot(ROOT), () => backend.walk(ROOT, '', {} as never), () => backend.readMany(ROOT, ['a'], {} as never), () => backend.hash(ROOT, 'a')]) {
            expect(await after(read() as Promise<unknown>, LIMIT)).toEqual({ ok: false, code: 'io' })
        }
        for (const write of [
            () => backend.write(ROOT, 'a', new Uint8Array(1), 'absent', TMP), () => backend.move(ROOT, 'a', 'b', HASH, '0'.repeat(16)),
            () => backend.delete(ROOT, 'a', HASH, '0'.repeat(16)), () => backend.removeTemp(ROOT, '', TMP, '0'.repeat(16)),
        ]) {
            expect(await after(write() as Promise<unknown>, LIMIT)).toEqual(UNKNOWN)
        }
        expect(await after(nodeWorkspaceRequest('GET', '', undefined, { fetch, authHeader: async () => 't' }), LIMIT)).toBeNull()
        setNodeFolderSourceForTests({ fetch, authHeader: async () => 't' })
        expect(await after(readBoundWorkspaceIds(), LIMIT)).toBeNull()
        expect(fetch.mock.calls.every(([, init]) => init.signal?.aborted === true)).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('an auth that comes after the limit sends no request: a write reported unknown is not sent afterwards', async () => {
        vi.useFakeTimers()
        setNodeFolderRequestLimit(LIMIT)
        const fetch = silent()
        const backend = createNodeFolderBackend({ fetch, authHeader: () => new Promise((resolve) => setTimeout(() => resolve('t'), LIMIT + 5)) })
        expect(await after(backend.write(ROOT, 'a', new Uint8Array(1), 'absent', TMP), LIMIT)).toEqual(UNKNOWN)
        await vi.advanceTimersByTimeAsync(10)
        expect(fetch).not.toHaveBeenCalled()
    })

    test('an answer in time is read as without a limit, a refusal and an answer without a body included, and leaves no timer', async () => {
        vi.useFakeTimers()
        setNodeFolderRequestLimit(LIMIT)
        expect(await stub({ status: 200, body: { ok: true, hash: HASH, size: 3, mode: null } }).backend.hash(ROOT, 'a')).toEqual({ ok: true, hash: HASH, size: 3, mode: null })
        expect(await stub({ status: 409, body: { ok: false, code: 'link' } }).backend.hash(ROOT, 'a')).toEqual({ ok: false, code: 'link' })
        expect(await stub({ status: 404 }).backend.hash(ROOT, 'a')).toEqual({ ok: false, code: 'folder-unsupported' })
        const gone = await nodeWorkspaceRequest('DELETE', `/${ID}`, undefined, { fetch: async () => new Response(null, { status: 204 }), authHeader: async () => 't' })
        expect(gone?.status).toBe(204)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('compatibility guard: an attended page sets no limit: no signal, no timer, and a slow answer is waited for', async () => {
        // A fresh module, as a page that never sets a limit loads it.
        vi.resetModules()
        const fresh = await import('../folderBackendNode')
        vi.useFakeTimers()
        let answer: (response: Response) => void = () => { }
        const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((resolve) => { answer = resolve }))
        const backend = fresh.createNodeFolderBackend({ fetch, authHeader: async () => 't' })
        const call = backend.hash(ROOT, 'a')
        expect(await after(call, 60 * 60_000)).toBe('pending')
        expect(fetch.mock.calls[0][1]).not.toHaveProperty('signal')
        expect(vi.getTimerCount()).toBe(0)
        answer(new Response(JSON.stringify({ ok: true, hash: HASH, size: 1, mode: null }), { status: 200 }))
        expect(await call).toMatchObject({ ok: true })
    })
})
