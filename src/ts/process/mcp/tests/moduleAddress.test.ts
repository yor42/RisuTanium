/**
 * The address rule of a module's MCP server: only an address the user confirmed in Import MCP leaves the untrusted path, only
 * for that module and origin, and then with same-origin redirects. REAL: the rule, the consent store over an in-memory byte
 * store, the URL admission. MOCKED: the two fetch wrappers, which record the path a request took, and the module list.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    db: { modules: [] as { id: string, mcp?: { url: string } }[] },
    platform: { isTauri: true },
    library: vi.fn(async (..._args: unknown[]) => new Response('')),
    untrusted: vi.fn(async (..._args: unknown[]) => new Response('')),
}))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } } }))
vi.mock('src/ts/platform', () => ({ get isTauri() { return h.platform.isTauri } }))
vi.mock('src/ts/network/untrustedFetch', () => ({ libraryNativeFetch: h.library, untrustedNativeFetch: h.untrusted }))

import { recordServerConsent } from 'src/ts/network/mcpServerNetworkConsent'
import { beginModuleImport, moduleConsentId, moduleSend } from '../moduleAddress'

const NAS = 'http://nas.local:3000/mcp'
const send = (url: string, mcp = NAS, address = mcp) => moduleSend(mcp, address)(url, { method: 'POST', headers: { a: 'b' }, body: '{}' })
const took = () => ({ library: h.library.mock.calls.length, untrusted: h.untrusted.mock.calls.length })

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.db = { modules: [] }
    h.platform.isTauri = true
    h.library.mockClear()
    h.untrusted.mockClear()
})

describe('moduleSend', () => {
    test('a module that arrived with an http address keeps the untrusted path', async () => {
        h.db.modules = [{ id: 'arrived', mcp: { url: NAS } }]
        await send(NAS)
        expect(took()).toEqual({ library: 0, untrusted: 1 })
    })

    test('the confirmed module reaches its private address through the wrapper that pins redirects to the origin', async () => {
        h.db.modules = [{ id: 'mine', mcp: { url: NAS } }]
        await recordServerConsent(moduleConsentId('mine'), NAS)
        await send('http://nas.local:3000/messages?x=1')
        expect(took()).toEqual({ library: 1, untrusted: 0 })
        expect(h.library.mock.calls[0][0]).toBe('http://nas.local:3000/messages?x=1')
        expect(h.library.mock.calls[0][2]).toEqual({ allowPrivate: true })
    })

    test('any other origin the server names keeps the untrusted path', async () => {
        h.db.modules = [{ id: 'mine', mcp: { url: NAS } }]
        await recordServerConsent(moduleConsentId('mine'), NAS)
        for (const url of ['http://nas.local:3001/', 'https://nas.local:3000/', 'http://192.168.1.1/admin', 'http://nas.local.evil.invalid:3000/']) {
            await send(url)
        }
        expect(took()).toEqual({ library: 0, untrusted: 4 })
    })

    test('a yes for one module does not cover another module or another address of the same module', async () => {
        await recordServerConsent(moduleConsentId('mine'), NAS)
        h.db.modules = [{ id: 'other', mcp: { url: NAS } }]
        await send(NAS)
        const router = 'http://192.168.1.1/'
        h.db.modules = [{ id: 'mine', mcp: { url: router } }]
        await send(router, router)
        expect(took()).toEqual({ library: 0, untrusted: 2 })
    })

    test('a running import counts until it ends, and a Node page never leaves the untrusted path', async () => {
        const end = beginModuleImport(NAS, 'new')
        await recordServerConsent(moduleConsentId('new'), NAS)
        await send(NAS)
        expect(took()).toEqual({ library: 1, untrusted: 0 })
        h.platform.isTauri = false
        await send(NAS)
        h.platform.isTauri = true
        end()
        await send(NAS)
        expect(took()).toEqual({ library: 1, untrusted: 2 })
    })
})
