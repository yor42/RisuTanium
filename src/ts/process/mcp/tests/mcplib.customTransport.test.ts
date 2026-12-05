// @vitest-environment node
/**
 * A custom (stdio) transport whose send fails settles the request with an RPC error and drops its reply
 * listener, so the call neither hangs nor leaks. A successful send still resolves on the matching reply id.
 *
 * Drives the REAL `MCPClient.request`. MOCKED: the network helpers (never reached on this path) and the
 * transport itself. Nothing here says anything about the native stdio child process.
 */
import { describe, expect, test, vi } from 'vitest'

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

import { MCPClient, type JsonRPC } from '../mcplib'

type Listener = (message: JsonRPC) => void

function clientWithTransport(send: (data: JsonRPC) => Promise<void>) {
    const listeners = new Set<Listener>()
    const client = new MCPClient('https://mcp.example.invalid/mcp')
    client.customTransport = {
        send,
        addListener: (callback: Listener) => { listeners.add(callback) },
        removeListener: (callback: Listener) => { listeners.delete(callback) },
    }
    return { client, listeners }
}

describe('MCPClient custom transport send', () => {
    test('a rejected send resolves with an RPC error and removes the listener', async () => {
        const { client, listeners } = clientWithTransport(async () => { throw new Error('pipe closed') })

        const result = await client.request('tools/call', { name: 'x' })

        expect(result.rpc.error?.message).toContain('pipe closed')
        expect(result.http.status).toBe(500)
        expect(listeners.size).toBe(0)
    })

    test('a failing addListener also settles the call', async () => {
        const { client } = clientWithTransport(async () => {})
        client.customTransport.addListener = async () => { throw new Error('no listener slot') }

        const result = await client.request('tools/list')

        expect(result.rpc.error?.message).toContain('no listener slot')
    })

    test('a successful send resolves on the reply with the matching id', async () => {
        const sent: JsonRPC[] = []
        const { client, listeners } = clientWithTransport(async (data) => { sent.push(data) })

        const pending = client.request('tools/list')
        await vi.waitFor(() => expect(sent.length).toBe(1))
        for (const listener of [...listeners]) listener({ jsonrpc: '2.0', id: sent[0].id, result: { tools: [] } })

        const result = await pending
        expect(result.rpc.result).toEqual({ tools: [] })
        expect(listeners.size).toBe(0)
    })
})
