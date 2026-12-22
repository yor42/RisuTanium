// @vitest-environment node
/**
 * `MCPClient.connectSSE` dispatches the same `mcp-sse` events for a server that writes CRLF, lone CR, space-less `data:`
 * and `event:` and chunks cut between CR and LF as for the LF form with spaces. T6 is a regression reproducer. The wire
 * bytes are synthetic, written the way a CRLF server writes them. MOCKED: `document` (the event sink) and the app modules.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    openURL: vi.fn(),
}))
vi.mock('src/ts/alert', () => ({
    alertInput: vi.fn(),
    alertConfirm: vi.fn(),
}))
vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))

import { MCPClient } from '../mcplib'

const encoder = new TextEncoder()
const MSG = '{"jsonrpc":"2.0","id":1,"result":{}}'

const events: unknown[] = []

beforeEach(() => {
    events.length = 0
    vi.stubGlobal('document', { dispatchEvent: (event: CustomEvent) => { events.push(event.detail); return true } })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

async function dispatched(chunks: string[]): Promise<unknown[]> {
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(encoder.encode(chunk))
            }
            controller.close()
        },
    })
    const client = new MCPClient('https://mcp.example.invalid/mcp')
    await client.connectSSE(stream)
    return events.map((detail) => {
        const { data } = detail as { data: unknown }
        return data
    })
}

const EXPECTED = [
    { jsonrpc: '2.0', id: 'connected', result: { endpoint: '/msg' } },
    JSON.parse(MSG),
]

describe('MCP SSE event syntax', () => {
    test('guard: LF with spaces dispatches the endpoint and the message', async () => {
        expect(await dispatched([`event: endpoint\ndata: /msg\n\n`, `data: ${MSG}\n\n`])).toEqual(EXPECTED)
    })

    test('T6 CRLF, space-less fields and a chunk cut after CR dispatch the same events', async () => {
        const body = `event:endpoint\r\ndata:/msg\r\n\r\ndata:${MSG}\r\n\r\n`
        expect(await dispatched([body])).toEqual(EXPECTED)
        const bytes = encoder.encode(body)
        for (let cut = 1; cut < bytes.length; cut++) {
            events.length = 0
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(bytes.subarray(0, cut))
                    controller.enqueue(bytes.subarray(cut))
                    controller.close()
                },
            })
            await new MCPClient('https://mcp.example.invalid/mcp').connectSSE(stream)
            expect(events.map((d) => (d as { data: unknown }).data)).toEqual(EXPECTED)
        }
    })

    test('T6 lone CR line ends dispatch the same events', async () => {
        // A CR that ends the buffer waits for the next byte, so a trailing comment chunk follows the last event.
        expect(await dispatched([`event: endpoint\rdata: /msg\r\r`, `data: ${MSG}\r\r`, `: keepalive\r`])).toEqual(EXPECTED)
    })

    test('T6 a CR chunk end followed by the LF in the next chunk does not split the event', async () => {
        expect(await dispatched([`event: endpoint\r`, `\ndata: /msg\r\n\r`, `\n`, `data: ${MSG}\r\n\r\n`])).toEqual(EXPECTED)
    })
})
