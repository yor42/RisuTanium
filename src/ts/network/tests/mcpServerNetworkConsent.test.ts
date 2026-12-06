/**
 * The per-server LAN consent: where it lives, that it binds to the origin of the record URL, that a refused
 * confirm writes nothing, and that an unreadable file is kept and never written.
 *
 * The byte store is the in-memory test store; nothing here says anything about the native store.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { language } from 'src/lang'
import { createMemoryByteStore } from '../../process/files/tests/memoryByteStore'
import { nodeCreatableViolation, tauriCreatableViolation } from 'src/ts/storage/store/keyRules'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

const KEY = 'consent/mcp-server-network.json'
const ID = '0b6f2a9e-1c3d-4e5f-8a7b-9c0d1e2f3a4b'
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

async function newPage(store: ByteStore): Promise<typeof import('../mcpServerNetworkConsent')> {
    vi.resetModules()
    h.store = store
    return await import('../mcpServerNetworkConsent')
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('key placement', () => {
    test('guard: the key is creatable on every store and outside every listed or swept prefix', async () => {
        expect(tauriCreatableViolation(KEY)).toBeNull()
        expect(nodeCreatableViolation(KEY)).toBeNull()
        for (const prefix of ['assets/', 'remotes/', 'blocks/', 'database/', 'coldstorage/', 'inlays/', 'store2/']) {
            expect(KEY.startsWith(prefix)).toBe(false)
        }
        expect((await newPage(createMemoryByteStore())).MCP_SERVER_NETWORK_KEY).toBe(KEY)
    })
})

describe('a readable store', () => {
    test('absent means no consent and reading writes nothing', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2:8080/mcp')).toBe(false)
        expect(store.writes).toEqual([])
    })

    test('T24 a grant binds to the origin: another path and the same origin pass; another host or port does not', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        const asked: string[] = []
        const result = await page.grantServerLanConsent(ID, 'NAS', 'http://192.168.1.2:8080/mcp', async (m) => { asked.push(m); return true })
        expect(result).toEqual({ granted: true, persisted: true })
        expect(asked).toEqual([language.utility.servers.lanWarning('NAS', '192.168.1.2:8080')])
        expect(asked[0]).toContain('NAS')
        expect(asked[0]).toContain('192.168.1.2:8080')
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2:8080/other/path')).toBe(true)
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.3:8080/mcp')).toBe(false)
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2:9090/mcp')).toBe(false)
        expect(await page.hasServerLanConsent(ID, 'https://192.168.1.2:8080/mcp')).toBe(false)
        expect(await page.hasServerLanConsent('another-id', 'http://192.168.1.2:8080/mcp')).toBe(false)
    })

    test('the file is v1, keyed by entry id and origin hash, and holds no URL, host or name', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await page.grantServerLanConsent(ID, 'NAS-CANARY', 'http://192.168.1.2:8080/mcp', async () => true)
        const raw = text(store.files.get(KEY)!)
        const file = JSON.parse(raw) as { v: number, servers: Record<string, Record<string, { at: number }>> }
        expect(file.v).toBe(1)
        const hashes = Object.keys(file.servers[ID])
        expect(hashes).toHaveLength(1)
        expect(hashes[0]).toMatch(/^[0-9a-f]{64}$/)
        expect(typeof file.servers[ID][hashes[0]].at).toBe('number')
        expect(raw).not.toContain('192.168')
        expect(raw).not.toContain('NAS-CANARY')
    })

    test('a fresh page reads the stored grant; a grant for a second server keeps the first', async () => {
        const store = createMemoryByteStore()
        const first = await newPage(store)
        await first.grantServerLanConsent(ID, 'A', 'http://10.0.0.5/mcp', async () => true)
        const second = await newPage(store)
        await second.grantServerLanConsent('other', 'B', 'http://10.0.0.6/mcp', async () => true)
        expect(await second.hasServerLanConsent(ID, 'http://10.0.0.5/')).toBe(true)
        expect(await second.hasServerLanConsent('other', 'http://10.0.0.6/')).toBe(true)
    })

    test('a cancelled confirm writes nothing and grants nothing', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        const result = await page.grantServerLanConsent(ID, 'NAS', 'http://192.168.1.2/mcp', async () => false)
        expect(result).toEqual({ granted: false, persisted: false })
        expect(store.writes).toEqual([])
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2/mcp')).toBe(false)
    })

    test('a URL with no origin is not granted and never asks', async () => {
        const page = await newPage(createMemoryByteStore())
        const confirm = vi.fn(async () => true)
        expect(await page.grantServerLanConsent(ID, 'NAS', 'not a url', confirm)).toEqual({ granted: false, persisted: false })
        expect(confirm).not.toHaveBeenCalled()
        expect(await page.hasServerLanConsent(ID, 'not a url')).toBe(false)
    })

    test('revoke removes every grant of that server only', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await page.grantServerLanConsent(ID, 'A', 'http://10.0.0.5/mcp', async () => true)
        await page.grantServerLanConsent('other', 'B', 'http://10.0.0.6/mcp', async () => true)
        expect(await page.revokeServerLanConsent(ID)).toEqual({ persisted: true })
        expect(await page.hasServerLanConsent(ID, 'http://10.0.0.5/')).toBe(false)
        expect(await page.hasServerLanConsent('other', 'http://10.0.0.6/')).toBe(true)
    })

    test('the proto key is never granted', async () => {
        const page = await newPage(createMemoryByteStore())
        expect(await page.grantServerLanConsent('__proto__', 'X', 'http://10.0.0.5/', async () => true)).toEqual({ granted: false, persisted: false })
        expect(await page.hasServerLanConsent('__proto__', 'http://10.0.0.5/')).toBe(false)
    })
})

describe('an unreadable store', () => {
    const unreadable = [
        ['not JSON', 'nope'],
        ['empty', ''],
        ['a newer format', '{"v":2,"servers":{}}'],
        ['a wrong shape', '{"v":1,"servers":[]}'],
        ['a grant without a time', `{"v":1,"servers":{"${ID}":{"abc":{}}}}`],
    ] as const

    test.each(unreadable)('T24 %s means off, the bytes are kept and a grant holds in memory only', async (_label, content) => {
        const store = createMemoryByteStore()
        store.files.set(KEY, new TextEncoder().encode(content))
        const page = await newPage(store)
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2/mcp')).toBe(false)
        const result = await page.grantServerLanConsent(ID, 'NAS', 'http://192.168.1.2/mcp', async () => true)
        expect(result).toEqual({ granted: true, persisted: false })
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2/mcp')).toBe(true)
        expect(store.writes).toEqual([])
        expect(text(store.files.get(KEY)!)).toBe(content)
    })

    test('T24 a failing read means off and nothing is written', async () => {
        const store = createMemoryByteStore()
        store.failRead = () => new Error('store gone')
        const page = await newPage(store)
        expect(await page.hasServerLanConsent(ID, 'http://192.168.1.2/mcp')).toBe(false)
        expect((await page.revokeServerLanConsent(ID)).persisted).toBe(false)
        expect(store.writes).toEqual([])
    })
})
