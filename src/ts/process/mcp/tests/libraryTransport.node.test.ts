// @vitest-environment node
/**
 * The workspace-server transport on a Node-served page: it sends when the server offers the library route and refuses
 * with nothing sent when it does not; the OAuth egress stays app-only.
 *
 * Real: `createLibraryTransport`, `createOAuthEgress`, `nodeLibraryAvailable`. MOCKED: the platform flags, `nodeCaps`
 * (a controllable answer) and `fetchNative`; a recording `fetch` seam stands in for `libraryNativeFetch`. Rows marked
 * guard pass with and without the Node route.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    capsReads: 0,
    libraryProxy: true,
    gate: null as null | Promise<void>,
}))

vi.mock('src/ts/globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn() }))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('src/ts/storage/nodeStorage', () => ({
    nodeCaps: async () => {
        h.capsReads++
        if (h.gate !== null) {
            await h.gate
        }
        return { ok: true, workspace: true, libraryProxy: h.libraryProxy, privateProxy: false, serverClockOffset: 0 }
    },
    nodeServerAuthHeader: async () => 'auth',
}))

import type { libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { createLibraryTransport, createOAuthEgress, OAuthEgressError } from '../libraryTransport'

const ORIGIN = 'https://mcp.example.invalid'

function recorder() {
    const calls: string[] = []
    const fetch = (async (url: string) => {
        calls.push(url)
        return new Response('{}')
    }) as unknown as typeof libraryNativeFetch
    return { calls, fetch }
}

beforeEach(() => {
    h.capsReads = 0
    h.libraryProxy = true
    h.gate = null
})

describe('M2-T2c the transport gate', () => {
    test('off Tauri it sends when the server offers the route', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: false })
        const response = await transport.send(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' })
        expect(await response.text()).toBe('{}')
        expect(calls).toEqual([`${ORIGIN}/mcp`])
    })

    test('off Tauri it refuses as a network failure, with nothing sent, when the server lacks the route', async () => {
        h.libraryProxy = false
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: false })
        await expect(transport.send(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' })).rejects.toThrow()
        expect(transport.lastFailure()).toBe('network')
        expect(calls).toHaveLength(0)
    })

    test('a close during the availability wait ends the send as closed, with nothing sent', async () => {
        let release = () => {}
        h.gate = new Promise<void>((resolve) => { release = resolve })
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: false })
        const pending = transport.send(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' }).catch((error: unknown) => error)
        await vi.waitFor(() => expect(h.capsReads).toBe(1))
        transport.close()
        release()
        expect(await pending).toBeInstanceOf(Error)
        expect(transport.lastFailure()).toBe('closed')
        expect(calls).toHaveLength(0)
    })

    test('guard: on Tauri the gate reads no capabilities and sends', async () => {
        const { calls, fetch } = recorder()
        const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate: async () => false }, { fetch, isTauri: true })
        await transport.send(`${ORIGIN}/mcp`, { method: 'POST', body: '{}' })
        expect(h.capsReads).toBe(0)
        expect(calls).toHaveLength(1)
    })
})

describe('M2-T12 the OAuth egress stays app-only', () => {
    test('on a Node page with the route, the egress answers app-only and sends nothing', async () => {
        const { calls, fetch } = recorder()
        const egress = createOAuthEgress('srv-1', { fetch, isTauri: false })
        const error = await egress.request(`${ORIGIN}/token`, { method: 'POST', form: { a: 'b' } }, { allowed: () => true, signal: new AbortController().signal }).catch((reason: unknown) => reason)
        expect(error).toBeInstanceOf(OAuthEgressError)
        expect((error as OAuthEgressError).kind).toBe('app-only')
        expect(calls).toHaveLength(0)
        expect(h.capsReads).toBe(0)
    })
})
