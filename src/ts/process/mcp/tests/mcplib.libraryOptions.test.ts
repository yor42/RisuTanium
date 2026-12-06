// @vitest-environment node
/**
 * The `send` and `oauth` options of `MCPClient`: a library client (real `MCPClient`, real transport) sends
 * every request through the transport, never reaches an OAuth path and never names the helper.
 *
 * MOCKED: `fetchNative` (must stay uncalled: the transport's recording `fetch` seam is the only way out), the
 * alert helpers, the toggle store and the platform flag. The servers are scripted replies shaped like a real
 * streamable server (JSON bodies, Mcp-Session-Id) and a real legacy SSE server (`event: endpoint` framing, replies
 * on the event stream). `document` is an EventTarget because the client announces SSE events on it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    fetchNative: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertInput: vi.fn(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: h.fetchNative,
    globalFetch: vi.fn(),
    openURL: vi.fn(),
}))
vi.mock('src/ts/alert', () => ({
    alertInput: h.alertInput,
    alertConfirm: h.alertConfirm,
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))
vi.mock('src/ts/platform', () => ({
    isTauri: true,
}))

import type { libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { MCPClient } from '../mcplib'
import { createLibraryTransport, type LibraryTransport } from '../libraryTransport'

const ORIGIN = 'https://mcp.example.invalid'
const URL_OK = `${ORIGIN}/mcp`
const SECRET = 'slot-secret-value-1'

type SeamCall = { url: string, method: string, headers: Record<string, string>, body: string | undefined }
type Reply = (call: SeamCall) => Response | Promise<Response>

function setup(reply: Reply, slots = [{ use: 'header' as const, header: 'X-Api-Key', value: SECRET }]) {
    const calls: SeamCall[] = []
    const fetch = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
        const call: SeamCall = { url, method: arg.method, headers: arg.headers, body: arg.body }
        calls.push(call)
        return reply(call)
    }) as typeof libraryNativeFetch
    const transport = createLibraryTransport({ origin: ORIGIN, slots, allowPrivate: async () => false }, { fetch, isTauri: true })
    const client = new MCPClient(URL_OK, { send: transport.send, oauth: 'off' })
    return { calls, transport, client }
}

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
})

const parse = (call: SeamCall): { id?: string, method?: string } => (call.body ? JSON.parse(call.body) : {})

function resultFor(method: string | undefined, id: string | undefined) {
    if (method === 'initialize') {
        return { jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } }
    }
    if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', description: 'd', inputSchema: { type: 'object' } }] } }
    }
    if (method === 'tools/call') {
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'pong' }] } }
    }
    return { jsonrpc: '2.0', id, result: {} }
}

function streamableServer(): Reply {
    return (call) => {
        const { id, method } = parse(call)
        if (id === undefined) {
            return new Response('', { status: 202 })
        }
        return json(resultFor(method, id), 200, method === 'initialize' ? { 'Mcp-Session-Id': 'session-1' } : {})
    }
}

/** A legacy SSE server: the streamable POST is 404, the GET opens the stream, replies arrive on the stream. */
function sseServer(endpoint: string): { reply: Reply, opened: () => boolean } {
    let controller: ReadableStreamDefaultController<Uint8Array> | null = null
    const encoder = new TextEncoder()
    const frame = (event: string, data: string) => controller?.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`))
    return {
        opened: () => controller !== null,
        reply: (call) => {
            if (call.method === 'GET') {
                const stream = new ReadableStream<Uint8Array>({
                    start(c) {
                        controller = c
                        frame('endpoint', endpoint)
                    },
                })
                return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
            }
            if (call.url === URL_OK) {
                return json({}, 404)
            }
            const { id, method } = parse(call)
            if (id !== undefined) {
                frame('message', JSON.stringify(resultFor(method, id)))
            }
            return new Response('Accepted', { status: 202 })
        },
    }
}

let transports: LibraryTransport[] = []

beforeEach(() => {
    h.fetchNative.mockReset()
    h.alertConfirm.mockClear()
    h.alertInput.mockReset()
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    transports = []
})

afterEach(() => {
    for (const transport of transports) {
        transport.close()
    }
    vi.unstubAllGlobals()
})

function tracked<T extends { transport: LibraryTransport }>(value: T): T {
    transports.push(value.transport)
    return value
}

describe('T62 every request of a library client goes through the transport', () => {
    test('streamable handshake, list and call', async () => {
        const { calls, client, transport } = tracked(setup(streamableServer()))
        await client.checkHandshake()
        const tools = await client.getToolList()
        const content = await client.callTool('echo', {})

        expect(tools.map((tool) => tool.name)).toEqual(['echo'])
        expect(content).toEqual([{ type: 'text', text: 'pong' }])
        expect(calls.map((call) => parse(call).method)).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call'])
        expect(calls.every((call) => call.url === URL_OK)).toBe(true)
        expect(calls.every((call) => call.headers['X-Api-Key'] === SECRET)).toBe(true)
        expect(h.fetchNative).not.toHaveBeenCalled()
        expect(transport.lastFailure()).toBeNull()
    })

    test('SSE fallback handshake, list and call', async () => {
        const server = sseServer('/messages?session=1')
        const { calls, client } = tracked(setup(server.reply))
        await client.checkHandshake()
        const tools = await client.getToolList()
        const content = await client.callTool('echo', {})

        expect(server.opened()).toBe(true)
        expect(tools.map((tool) => tool.name)).toEqual(['echo'])
        expect(content).toEqual([{ type: 'text', text: 'pong' }])
        expect(calls.some((call) => call.method === 'GET' && call.url === URL_OK)).toBe(true)
        expect(calls.some((call) => call.url === `${ORIGIN}/messages?session=1`)).toBe(true)
        expect(calls.every((call) => new URL(call.url).origin === ORIGIN)).toBe(true)
        expect(calls.every((call) => call.headers['X-Api-Key'] === SECRET)).toBe(true)
        expect(h.fetchNative).not.toHaveBeenCalled()
    })

    test('the client object never holds the slot value', async () => {
        const { client } = tracked(setup(streamableServer()))
        await client.checkHandshake()
        expect(JSON.stringify(client)).not.toContain(SECRET)
        expect(client.accessToken).toBeNull()
    })
})

describe('T41 a 401 never starts a sign-in', () => {
    function guardNoOAuth(client: MCPClient, calls: SeamCall[]) {
        const registered = vi.fn()
        const refreshed = vi.fn(async () => null)
        client.registerRefreshToken = registered
        client.getRefreshToken = refreshed
        return () => {
            expect(h.alertConfirm).not.toHaveBeenCalled()
            expect(h.alertInput).not.toHaveBeenCalled()
            expect(registered).not.toHaveBeenCalled()
            expect(refreshed).not.toHaveBeenCalled()
            expect(h.fetchNative).not.toHaveBeenCalled()
            expect(calls.every((call) => call.url === URL_OK || call.url.startsWith(`${ORIGIN}/messages`))).toBe(true)
        }
    }

    test('streamable handshake 401', async () => {
        const { calls, client, transport } = tracked(setup(() => json({ error: 'unauthorized' }, 401)))
        const assertNone = guardNoOAuth(client, calls)
        await expect(client.checkHandshake()).rejects.toThrow('MCP server requires sign-in')
        assertNone()
        expect(transport.lastFailure()).toBe('auth-required')
        expect(calls).toHaveLength(1)
    })

    test('SSE GET 401', async () => {
        const { calls, client, transport } = tracked(setup((call) => (call.method === 'GET' ? json({}, 401) : json({}, 404))))
        const assertNone = guardNoOAuth(client, calls)
        await expect(client.checkHandshake()).rejects.toThrow('Failed to connect to MCP server')
        assertNone()
        expect(transport.lastFailure()).toBe('auth-required')
    })

    test('a call 401 becomes error text and is not retried or refreshed', async () => {
        let denied = false
        const server = streamableServer()
        const { calls, client, transport } = tracked(setup((call) => {
            if (parse(call).method === 'tools/call') {
                denied = true
                return json({ error: 'unauthorized' }, 401)
            }
            return server(call)
        }))
        await client.checkHandshake()
        const assertNone = guardNoOAuth(client, calls)
        const content = await client.callTool('echo', {})
        expect(denied).toBe(true)
        expect(content[0]).toMatchObject({ type: 'text' })
        expect(calls.filter((call) => parse(call).method === 'tools/call')).toHaveLength(1)
        assertNone()
        expect(transport.lastFailure()).toBe('auth-required')
    })

    test('oauthLogin itself refuses at entry and sends nothing', async () => {
        const { calls, client } = tracked(setup(streamableServer()))
        await expect(client.oauthLogin()).rejects.toThrow('MCP server requires sign-in')
        expect(calls).toHaveLength(0)
        expect(h.alertConfirm).not.toHaveBeenCalled()
    })
})

describe('T48 an SSE endpoint cannot leave the server origin', () => {
    for (const endpoint of ['@other.host/x', '.other.host/x', ':8443/x']) {
        test(`endpoint "${endpoint}" fails with no send there and no slot header off-origin`, async () => {
            const server = sseServer(endpoint)
            const { calls, client, transport } = tracked(setup(server.reply))
            await expect(client.checkHandshake()).rejects.toBeTruthy()
            expect(calls.every((call) => call.url === URL_OK)).toBe(true)
            expect(transport.lastFailure()).toBe('origin-refused')
            expect(h.fetchNative).not.toHaveBeenCalled()
        })
    }

    test('"//other.host/x" stays on the origin: it is a path', async () => {
        const server = sseServer('//other.host/x')
        const { calls, client } = tracked(setup(server.reply))
        await client.checkHandshake()
        const posts = calls.filter((call) => call.method === 'POST' && call.url !== URL_OK)
        expect(posts.length).toBeGreaterThan(0)
        expect(posts.every((call) => call.url === `${ORIGIN}//other.host/x`)).toBe(true)
    })

    test('"/x y" is sent as exactly the normalized href', async () => {
        const server = sseServer('/x y')
        const { calls, client } = tracked(setup(server.reply))
        await client.checkHandshake()
        const posts = calls.filter((call) => call.method === 'POST' && call.url !== URL_OK)
        expect(posts.length).toBeGreaterThan(0)
        expect(posts.every((call) => call.url === `${ORIGIN}/x%20y`)).toBe(true)
    })

    test('"/x" works', async () => {
        const server = sseServer('/x')
        const { calls, client } = tracked(setup(server.reply))
        await client.checkHandshake()
        expect(calls.some((call) => call.url === `${ORIGIN}/x`)).toBe(true)
    })
})
