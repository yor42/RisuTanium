// @vitest-environment node
/**
 * `/proxy-library` on the real `server/node/server.cjs` (a child process): the
 * route that carries the app's HTTP MCP requests. Every server loads the
 * `nodeNetGuard.cjs` preload: synthetic host names resolve locally, and a
 * connection to an address other than loopback fails before a socket opens and
 * is logged to `connect-attempts.jsonl`. A refused destination therefore shows
 * as a coded answer with no logged attempt; loopback targets are the fake
 * upstreams of this file, so "not sent" on loopback is proven by the answer code
 * and the fakes' hit counts.
 *
 * Every fake upstream binds 127.0.0.1 explicitly, so a probe at another loopback
 * address finds nothing listening.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'

const GUARD = join(dirname(fileURLToPath(import.meta.url)), 'nodeNetGuard.cjs')
const LIBRARY_MODULE = fileURLToPath(new URL('../../../../server/node/libraryProxy.cjs', import.meta.url))
const NAMES = {
    'private.test': [['10.0.0.7']],
    'public.test': [['93.184.216.34']],
}
const SECRET = 'lib-secret-value'
const MARK = 'risu-proxy-error'
const REFERENCE = '${RISU_X_KEY}'

interface Hit {
    method: string | undefined
    url: string | undefined
    headers: IncomingHttpHeaders
    body: Buffer
}

interface Fake {
    server: Server
    port: number
    hits: Hit[]
    closedUrls: string[]
    sseRelease: (() => void) | undefined
}

type Handler = (req: unknown, res: unknown) => Promise<void>

/** The part of express the unit rows use. */
interface ExpressFactory {
    (): { get(path: string, handler: Handler): void, post(path: string, ...handlers: unknown[]): void, listen(port: number, host: string, ready: () => void): Server }
    raw(options: { type: () => boolean }): unknown
}

interface Answer {
    status: number
    headers: Headers
    text: string
}

let a: Fake
let b: Fake
let main: NodeServerFixture
let privateOn: NodeServerFixture
let runner: TestKeyPair
let sseOpen: Promise<void>

function origin(fake: Fake): string {
    return `http://127.0.0.1:${fake.port}`
}

/** A loopback upstream that records every request and answers by path. */
async function startFake(): Promise<Fake> {
    const fake: Fake = { server: undefined as unknown as Server, port: 0, hits: [], closedUrls: [], sseRelease: undefined }
    fake.server = createServer((incoming, response: ServerResponse) => {
        const chunks: Buffer[] = []
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
        incoming.on('end', () => {
            fake.hits.push({ method: incoming.method, url: incoming.url, headers: incoming.headers, body: Buffer.concat(chunks) })
            response.on('close', () => {
                if (!response.writableFinished) {
                    fake.closedUrls.push(incoming.url ?? '')
                }
            })
            const url = new URL(incoming.url ?? '/', 'http://fake.invalid')
            const path = url.pathname
            if (path === '/r') {
                response.writeHead(Number(url.searchParams.get('code')), { location: url.searchParams.get('to') ?? '/' })
                response.end()
            } else if (path === '/loop') {
                response.writeHead(307, { location: '/loop' })
                response.end()
            } else if (path.startsWith('/status/')) {
                const code = Number(path.slice('/status/'.length))
                response.writeHead(code, { 'content-type': 'application/json' })
                response.end(JSON.stringify({ e: String(code) }))
            } else if (path === '/mark') {
                response.writeHead(200, { 'content-type': 'text/plain', [MARK]: 'PROXY_DESTINATION_BLOCKED' })
                response.end('marked')
            } else if (path === '/hang') {
                // Never answers.
            } else if (path === '/sse') {
                response.writeHead(200, { 'content-type': 'text/event-stream' })
                response.write('data: one\n\n')
                fake.sseRelease = () => {
                    response.write('data: two\n\n')
                    response.end()
                }
            } else if (path === '/ctype') {
                response.writeHead(200, { 'content-type': 'text/event-stream', 'Mcp-Session-Id': 's-2' })
                response.end('data: x\n\n')
            } else {
                response.writeHead(200, { 'content-type': 'text/plain' })
                response.end('ok')
            }
        })
    })
    await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve))
    fake.port = (fake.server.address() as AddressInfo).port
    return fake
}

async function stopFake(fake: Fake | undefined): Promise<void> {
    await new Promise<void>((resolve) => {
        fake?.server.closeAllConnections()
        fake?.server.close(() => resolve())
        if (fake === undefined) {
            resolve()
        }
    })
}

function attempts(fx: NodeServerFixture): Array<{ host: string, address: string }> {
    const file = join(fx.saveDir, '..', 'connect-attempts.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf-8').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line)) : []
}

interface LibOptions {
    map?: unknown
    body?: Uint8Array | string
    /** The `risu-auth` value; null sends none. */
    auth?: string | null
    headers?: Record<string, string>
    rawUrl?: string
    noUrl?: boolean
    signal?: AbortSignal
}

/** A request the way the app sends it: the target and the header map in headers, an opaque outer content type. */
async function lib(fx: NodeServerFixture, method: 'GET' | 'POST', url: string, options: LibOptions = {}): Promise<Answer> {
    const headers: Record<string, string> = { ...options.headers }
    const auth = options.auth === undefined ? await fx.authHeader() : options.auth
    if (auth !== null) {
        headers['risu-auth'] = auth
    }
    if (!options.noUrl) {
        headers['risu-url'] = options.rawUrl ?? encodeURIComponent(url)
    }
    if (options.map !== undefined) {
        headers['risu-header'] = typeof options.map === 'string' ? options.map : encodeURIComponent(JSON.stringify(options.map))
    }
    if (method === 'POST') {
        headers['content-type'] = 'application/octet-stream'
    }
    const response = await fetch(`${fx.baseUrl}/proxy-library`, { method, headers, body: method === 'POST' ? new Blob([(options.body ?? '{}') as BlobPart]) : undefined, signal: options.signal })
    return { status: response.status, headers: response.headers, text: await response.text() }
}

function expectMarked(answer: Answer, status: number, code: string): void {
    expect(answer.status).toBe(status)
    expect(answer.headers.get(MARK)).toBe(code)
}

function everything(answer: Answer): string {
    return [...answer.headers.entries()].map(([name, value]) => `${name}: ${value}`).join('\n') + '\n' + answer.text
}

beforeAll(async () => {
    a = await startFake()
    b = await startFake()
    main = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_X_KEY: SECRET, ...FAST_RUNNER_POLL } })
    privateOn = await startNodeServer({ nodeArgs: ['--require', GUARD], env: { RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_PROXY_ALLOW_PRIVATE: '1', RISU_X_KEY: SECRET } })
    runner = await createKeyPair()
    await loginAndPair(main.baseUrl, main.saveDir, runner)
}, 90_000)

afterEach(() => {
    a.hits.length = 0
    b.hits.length = 0
    a.closedUrls.length = 0
    a.sseRelease = undefined
})

afterAll(async () => {
    await main?.stop()
    await privateOn?.stop()
    await stopFake(a)
    await stopFake(b)
}, 60_000)

describe('redirects stay inside the first origin', { timeout: 30_000 }, () => {
    const crossTargets = (): Array<[string, string]> => [
        ['another port', `http://127.0.0.1:${b.port}/next`],
        ['another host, the same port', `http://localhost:${a.port}/next`],
        ['another scheme', `https://127.0.0.1:${a.port}/next`],
    ]

    test.each([301, 302, 303, 307, 308])('M1-T1 a %i to another port is refused before anything is sent there', async (code) => {
        const answer = await lib(main, 'POST', `${origin(a)}/r?code=${code}&to=${encodeURIComponent(`${origin(b)}/next`)}`, { map: { 'content-type': 'application/json', 'x-mcp-key': 'k' }, body: '{"a":1}' })
        expectMarked(answer, 502, 'PROXY_REDIRECT_CROSS_ORIGIN')
        expect(JSON.parse(answer.text)).toMatchObject({ code: 'PROXY_REDIRECT_CROSS_ORIGIN' })
        expect(b.hits).toHaveLength(0)
        expect(a.hits).toHaveLength(1)
    })

    test.each([0, 1, 2])('M1-T1 a 307 to another host, another port or another scheme is refused (%i)', async (index) => {
        const [, target] = crossTargets()[index]
        const answer = await lib(main, 'POST', `${origin(a)}/r?code=307&to=${encodeURIComponent(target)}`, { map: { 'content-type': 'application/json', 'x-mcp-key': 'k' }, body: '{"a":1}' })
        expectMarked(answer, 502, 'PROXY_REDIRECT_CROSS_ORIGIN')
        expect(b.hits).toHaveLength(0)
        expect(a.hits).toHaveLength(1)
    })

    test('M1-T1 the same 307 through /proxy2 still reaches the other origin with the header', async () => {
        const response = await fetch(`${main.baseUrl}/proxy2`, {
            method: 'POST',
            headers: {
                'risu-auth': await main.authHeader(),
                'risu-url': encodeURIComponent(`${origin(a)}/r?code=307&to=${encodeURIComponent(`${origin(b)}/next`)}`),
                'risu-header': encodeURIComponent(JSON.stringify({ 'content-type': 'application/json', 'x-mcp-key': 'k' })),
                'content-type': 'application/json',
            },
            body: '{"a":1}',
        })
        await response.text()
        expect(response.status).toBe(200)
        expect(b.hits).toHaveLength(1)
        expect(b.hits[0].headers['x-mcp-key']).toBe('k')
    })

    test('M1-T1c a cross-origin redirect to a refused literal is a cross-origin refusal, not a destination refusal', { timeout: 30_000 }, async () => {
        const before = attempts(main).length
        const privateLiteral = await lib(main, 'POST', `${origin(a)}/r?code=307&to=${encodeURIComponent('http://10.0.0.9:8080/')}`)
        expectMarked(privateLiteral, 502, 'PROXY_REDIRECT_CROSS_ORIGIN')
        const otherLoopback = await lib(main, 'POST', `${origin(a)}/r?code=307&to=${encodeURIComponent(`http://127.0.0.2:${b.port}/`)}`)
        expectMarked(otherLoopback, 502, 'PROXY_REDIRECT_CROSS_ORIGIN')
        expect(attempts(main)).toHaveLength(before)
        expect(b.hits).toHaveLength(0)
    })

    test('M1-T1c the same with private destinations allowed still makes no attempt', async () => {
        const before = attempts(privateOn).length
        const answer = await lib(privateOn, 'POST', `${origin(a)}/r?code=307&to=${encodeURIComponent('http://10.0.0.9:8080/')}`)
        expectMarked(answer, 502, 'PROXY_REDIRECT_CROSS_ORIGIN')
        expect(attempts(privateOn)).toHaveLength(before)
    })

    test('M1-T2 a same-origin 307 and 308 keep the method, the body and the headers', async () => {
        for (const code of [307, 308]) {
            a.hits.length = 0
            const answer = await lib(main, 'POST', `${origin(a)}/r?code=${code}&to=/next`, { map: { 'content-type': 'application/json', 'x-mcp-key': 'k' }, body: '{"a":1}' })
            expect(answer.status).toBe(200)
            const next = a.hits.find((hit) => hit.url === '/next')
            expect(next?.method).toBe('POST')
            expect(next?.body.toString('utf-8')).toBe('{"a":1}')
            expect(next?.headers['content-type']).toBe('application/json')
            expect(next?.headers['x-mcp-key']).toBe('k')
        }
    })

    test('M1-T2 a same-origin 302 on POST becomes a GET without a body', async () => {
        const answer = await lib(main, 'POST', `${origin(a)}/r?code=302&to=/next`, { map: { 'content-type': 'application/json' }, body: '{"a":1}' })
        expect(answer.status).toBe(200)
        const next = a.hits.find((hit) => hit.url === '/next')
        expect(next?.method).toBe('GET')
        expect(next?.body).toHaveLength(0)
    })

    test('M1-T2 a redirect loop ends after the sixth request with a marked 502', async () => {
        const answer = await lib(main, 'GET', `${origin(a)}/loop`)
        expectMarked(answer, 502, 'PROXY_TOO_MANY_REDIRECTS')
        expect(a.hits.filter((hit) => hit.url === '/loop')).toHaveLength(6)
    })
})

describe('destinations', { timeout: 30_000 }, () => {
    test('M1-T3 private literals and names are refused with a marked 403 and no attempt', async () => {
        const before = attempts(main).length
        for (const url of ['http://10.255.255.1/', 'http://private.test:8080/']) {
            expectMarked(await lib(main, 'GET', url), 403, 'PROXY_DESTINATION_BLOCKED')
        }
        expect(attempts(main)).toHaveLength(before)
    })

    test('M1-T3 loopback and localhost are attempted by default', async () => {
        expect((await lib(main, 'GET', `${origin(a)}/x`)).status).toBe(200)
        expect((await lib(main, 'GET', `http://localhost:${a.port}/x`)).status).toBe(200)
    })

    test('M1-T3 a public name is attempted', async () => {
        const answer = await lib(main, 'GET', 'http://public.test:8080/')
        expectMarked(answer, 502, 'PROXY_UPSTREAM_UNREACHABLE')
        expect(attempts(main).some((attempt) => attempt.address === '93.184.216.34')).toBe(true)
    })

    test('M1-T3 a private literal is attempted when the server allows it', async () => {
        const answer = await lib(privateOn, 'GET', 'http://10.0.0.5:8080/')
        expectMarked(answer, 502, 'PROXY_UPSTREAM_UNREACHABLE')
        expect(attempts(privateOn).some((attempt) => attempt.address === '10.0.0.5')).toBe(true)
    })
})

describe('answers and marks', { timeout: 30_000 }, () => {
    test.each([401, 403, 404, 502])('M1-T4a an upstream %i passes with its body and no mark', async (code) => {
        const answer = await lib(main, 'GET', `${origin(a)}/status/${code}`)
        expect(answer.status).toBe(code)
        expect(answer.text).toBe(JSON.stringify({ e: String(code) }))
        expect(answer.headers.get(MARK)).toBeNull()
    })

    test('M1-T4a an upstream mark is not passed on', async () => {
        const answer = await lib(main, 'GET', `${origin(a)}/mark`)
        expect(answer.status).toBe(200)
        expect(answer.text).toBe('marked')
        expect(answer.headers.get(MARK)).toBeNull()
    })

    describe.each(['GET', 'POST'] as const)('M1-T4b the refusals of the handler on %s are marked', (method) => {
        test('a missing or undecodable risu-url', async () => {
            expectMarked(await lib(main, method, '', { noUrl: true }), 400, 'PROXY_REQUEST_INVALID')
            expectMarked(await lib(main, method, '', { rawUrl: '%E0%A4%A' }), 400, 'PROXY_REQUEST_INVALID')
        })

        test('an unreadable risu-header', async () => {
            expectMarked(await lib(main, method, `${origin(a)}/x`, { map: 'not-json' }), 400, 'PROXY_REQUEST_INVALID')
        })

        test('the deadline', async () => {
            expectMarked(await lib(main, method, `${origin(a)}/hang`, { headers: { 'risu-timeout-ms': '300' } }), 504, 'PROXY_TIMEOUT')
        })

        test('credentials in the URL', async () => {
            expectMarked(await lib(main, method, `http://u:p@127.0.0.1:${a.port}/x`), 400, 'PROXY_URL_INVALID')
        })
    })

    test('M1-T4c an unreachable upstream answers a marked 502 with no message, and the server lives', { timeout: 15_000 }, async () => {
        const closed = await startFake()
        const port = closed.port
        await stopFake(closed)
        const answer = await lib(main, 'GET', `http://127.0.0.1:${port}/x`)
        expectMarked(answer, 502, 'PROXY_UPSTREAM_UNREACHABLE')
        expect(answer.text).toBe('{"code":"PROXY_UPSTREAM_UNREACHABLE"}')
        expect((await fetch(`${main.baseUrl}/api/test_auth`)).status).toBe(200)
    })
})

describe('bodies and streaming', { timeout: 30_000 }, () => {
    const everyByte = new Uint8Array(Array.from({ length: 256 }, (_, index) => index))

    test.each([
        ['JSON', Buffer.from('{"jsonrpc":"2.0","id":1}')],
        ['a form', Buffer.from('a=1&b=%20')],
        ['256 bytes', Buffer.from(everyByte)],
    ])('M1-T5 a POST body of %s arrives byte for byte', async (_name, body) => {
        const answer = await lib(main, 'POST', `${origin(a)}/echo`, { body })
        expect(answer.status).toBe(200)
        expect(answer.headers.get(MARK)).toBeNull()
        expect(a.hits[0].body.equals(body)).toBe(true)
    })

    test('M1-T5 a GET arrives without a body or framing headers', async () => {
        await lib(main, 'GET', `${origin(a)}/echo`)
        const hit = a.hits[0]
        expect(hit.method).toBe('GET')
        expect(hit.headers['content-length']).toBeUndefined()
        expect(hit.headers['transfer-encoding']).toBeUndefined()
        expect(hit.body).toHaveLength(0)
    })

    test('M1-T5 an event stream is delivered before it ends', async () => {
        const response = await fetch(`${main.baseUrl}/proxy-library`, { headers: { 'risu-auth': await main.authHeader(), 'risu-url': encodeURIComponent(`${origin(a)}/sse`) } })
        expect(response.status).toBe(200)
        expect(response.headers.get(MARK)).toBeNull()
        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let text = ''
        while (!text.includes('data: one')) {
            const chunk = await reader.read()
            expect(chunk.done).toBe(false)
            text += decoder.decode(chunk.value)
        }
        await vi.waitFor(() => expect(a.sseRelease).toBeDefined())
        a.sseRelease!()
        for (;;) {
            const chunk = await reader.read()
            if (chunk.done) {
                break
            }
            text += decoder.decode(chunk.value)
        }
        expect(text).toBe('data: one\n\ndata: two\n\n')
    })

    test('M1-T6 the session id and the content type pass both ways', async () => {
        await lib(main, 'POST', `${origin(a)}/echo`, { map: { 'mcp-session-id': 's-1', 'content-type': 'application/json' } })
        expect(a.hits[0].headers['mcp-session-id']).toBe('s-1')
        expect(a.hits[0].headers['content-type']).toBe('application/json')
        const answer = await lib(main, 'GET', `${origin(a)}/ctype`)
        expect(answer.headers.get('mcp-session-id')).toBe('s-2')
        expect(answer.headers.get('content-type')?.startsWith('text/event-stream')).toBe(true)
    })

    test('M1-T7a a client that leaves before the headers ends the upstream request', async () => {
        const controller = new AbortController()
        const pending = lib(main, 'GET', `${origin(a)}/hang`, { signal: controller.signal }).catch(() => undefined)
        await vi.waitFor(() => expect(a.hits.some((hit) => hit.url === '/hang')).toBe(true), { timeout: 5000 })
        controller.abort()
        await pending
        await vi.waitFor(() => expect(a.closedUrls).toContain('/hang'), { timeout: 3000 })
    })

    test('M1-T7a a client that leaves after the first event ends the upstream request', async () => {
        const controller = new AbortController()
        const response = await fetch(`${main.baseUrl}/proxy-library`, { headers: { 'risu-auth': await main.authHeader(), 'risu-url': encodeURIComponent(`${origin(a)}/sse`) }, signal: controller.signal })
        const reader = response.body!.getReader()
        await reader.read()
        controller.abort()
        await reader.read().catch(() => undefined)
        await vi.waitFor(() => expect(a.closedUrls).toContain('/sse'), { timeout: 3000 })
    })
})

describe('the handler, with its dependencies injected', () => {
    interface Calls {
        requestChecked: Array<Record<string, unknown>>
        createProxyAbort: Array<[unknown, unknown]>
        timeoutInputs: unknown[]
        cleanups: number
        bodies: unknown[]
    }

    async function withApp(run: (base: string, calls: Calls, signal: AbortSignal, deps: Record<string, unknown>) => Promise<void>): Promise<void> {
        const express = createRequire(import.meta.url)('express') as ExpressFactory
        const { createLibraryProxy } = createRequire(import.meta.url)(LIBRARY_MODULE) as { createLibraryProxy: (deps: Record<string, unknown>) => { get: Handler, post: Handler } }
        const calls: Calls = { requestChecked: [], createProxyAbort: [], timeoutInputs: [], cleanups: 0, bodies: [] }
        const signal = new AbortController().signal
        const deps: Record<string, unknown> = {
            checkAuth: async (req: { body: unknown }) => {
                calls.bodies.push(req.body)
                return true
            },
            readProxyRequest: () => ({ urlParam: 'http://127.0.0.1:1/x', header: { a: 'b' } }),
            applySecretRefs: () => ['x-secret'],
            requestChecked: async (_url: string, arg: Record<string, unknown>) => {
                calls.requestChecked.push(arg)
                return { status: 200, headers: {}, body: Readable.from([Buffer.from('ok')]) }
            },
            createProxyAbort: (res: unknown, timeout: unknown) => {
                calls.createProxyAbort.push([res, timeout])
                return { signal, cleanup: () => { calls.cleanups++ } }
            },
            proxyResponseHeaders: () => ({}),
            policyErrorBody: () => ({}),
            getRequestTimeoutMs: (header: unknown) => {
                calls.timeoutInputs.push(header)
                return header === undefined ? null : 4242
            },
            policy: { allowPrivate: false, allowPublic: true },
            maxRedirects: 7,
            log: () => undefined,
        }
        const handlers = createLibraryProxy(deps)
        const app = express()
        app.get('/p', handlers.get)
        app.post('/p', express.raw({ type: () => true }), handlers.post)
        const server = await new Promise<Server>((resolve) => {
            const started = app.listen(0, '127.0.0.1', () => resolve(started))
        })
        try {
            await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/p`, calls, signal, deps)
        } finally {
            server.closeAllConnections()
            await new Promise<void>((resolve) => server.close(() => resolve()))
        }
    }

    test('M1-T7b it passes its own policy, redirect cap, idle limit and the abort signal to the request', async () => {
        await withApp(async (base, calls, signal, deps) => {
            for (const init of [{ method: 'GET' }, { method: 'POST', body: 'abc' }]) {
                calls.requestChecked.length = 0
                const response = await fetch(base, init)
                await response.text()
                expect(response.status).toBe(200)
                const arg = calls.requestChecked[0]
                expect(arg.idleTimeoutMs).toBe(600000)
                expect(arg.sameOriginOnly).toBe(true)
                expect(arg.maxRedirects).toBe(deps.maxRedirects)
                expect(arg.policy).toBe(deps.policy)
                expect(arg.signal).toBe(signal)
                expect(arg.substitutedHeaders).toEqual(['x-secret'])
            }
            expect(calls.cleanups).toBe(2)
        })
    })

    test('M1-T7b the abort gets the timeout the injected parser returns', async () => {
        await withApp(async (base, calls) => {
            await (await fetch(base)).text()
            await (await fetch(base, { headers: { 'risu-timeout-ms': '250' } })).text()
            expect(calls.timeoutInputs).toEqual([undefined, '250'])
            expect(calls.createProxyAbort.map(([, timeout]) => timeout)).toEqual([null, 4242])
        })
    })

    test('M1-T7b a POST passes the parsed body buffer itself, and an empty one as a zero-length buffer', async () => {
        await withApp(async (base, calls) => {
            await (await fetch(base, { method: 'POST', body: 'abc' })).text()
            expect(Buffer.isBuffer(calls.requestChecked[0].body)).toBe(true)
            expect(calls.requestChecked[0].body).toBe(calls.bodies[0])
            await (await fetch(base, { method: 'POST' })).text()
            const empty = calls.requestChecked[1].body as Buffer
            expect(Buffer.isBuffer(empty)).toBe(true)
            expect(empty).toHaveLength(0)
        })
    })
})

describe('authentication, limits and secrets', { timeout: 30_000 }, () => {
    test('M1-T8b a request without risu-auth is refused unmarked and reaches nothing', async () => {
        for (const method of ['GET', 'POST'] as const) {
            const answer = await lib(main, method, `${origin(a)}/echo`, { auth: null })
            expect(answer.status).toBe(400)
            expect(answer.headers.get(MARK)).toBeNull()
        }
        expect(a.hits).toHaveLength(0)
    })

    test('M1-T8b the page key and the runner key are accepted', async () => {
        for (const auth of [await main.authHeader(), await runner.token()]) {
            for (const method of ['GET', 'POST'] as const) {
                expect((await lib(main, method, `${origin(a)}/echo`, { auth })).status).toBe(200)
            }
        }
    })

    test('M1-T8d an answer carries the proxy limiter bucket', async () => {
        expect((await lib(main, 'GET', `${origin(a)}/echo`)).headers.get('ratelimit-limit')).toBe('2000')
    })

    test('M1-T9 references arrive substituted upstream', async () => {
        await lib(main, 'GET', `${origin(a)}/echo?k=${REFERENCE}`, { map: { authorization: `Bearer ${REFERENCE}` } })
        expect(a.hits[0].headers.authorization).toBe(`Bearer ${SECRET}`)
        expect(a.hits[0].url).toContain(`k=${SECRET}`)
    })

    test('M1-T9 no answer carries the value', { timeout: 30_000 }, async () => {
        const map = { authorization: `Bearer ${REFERENCE}` }
        const closed = await startFake()
        const closedPort = closed.port
        await stopFake(closed)
        const answers = [
            await lib(main, 'GET', `${origin(a)}/echo?k=${REFERENCE}`, { map }),
            await lib(main, 'POST', `${origin(a)}/r?code=307&to=${encodeURIComponent(`${origin(b)}/next?k=${REFERENCE}`)}`, { map }),
            await lib(main, 'POST', `${origin(a)}/r?code=307&to=${encodeURIComponent('http://10.0.0.9:8080/')}`, { map }),
            await lib(main, 'GET', `http://10.255.255.1/?k=${REFERENCE}`, { map }),
            await lib(main, 'GET', `http://127.0.0.1:${closedPort}/?k=${REFERENCE}`, { map }),
        ]
        expect(answers.map((answer) => answer.status)).toEqual([200, 502, 502, 403, 502])
        for (const answer of answers) {
            expect(everything(answer)).not.toContain(SECRET)
        }
    })

    test('M1-T9 an unresolvable name is a coded 400 that names only the reference', async () => {
        for (const [auth, name] of [[await main.authHeader(), 'RISU_NOPE_KEY'], [await runner.token(), 'RISU_X_KEY']]) {
            const answer = await lib(main, 'GET', `${origin(a)}/echo`, { auth, map: { authorization: `Bearer \${${name}}` } })
            expectMarked(answer, 400, 'SECRET_REF_UNAVAILABLE')
            expect(answer.headers.get('risu-secret-ref-error')).toBe('unavailable')
            expect(everything(answer)).not.toContain(SECRET)
        }
        expect(a.hits).toHaveLength(0)
    })
})
