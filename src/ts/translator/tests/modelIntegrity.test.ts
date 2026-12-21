import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FirefoxBacking } from '../bergamotTranslator'
import { ModelIntegrityError, assertSha256, sha256Hex } from '../modelHash'

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
// sha256("abc")
const ABC_HASH = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'

/** A one-store in-memory stand-in for the model cache database. */
function installFakeIndexedDb() {
    const rows = new Map<string, { url: string; checksum: string; buffer: ArrayBuffer }>()
    const request = <T>(run: () => T) => {
        const req: { result?: T; onsuccess?: () => void; onerror?: () => void } = {}
        queueMicrotask(() => { req.result = run(); req.onsuccess?.() })
        return req
    }
    const store = {
        get: (url: string) => request(() => rows.get(url)),
        put: (row: { url: string; checksum: string; buffer: ArrayBuffer }) => request(() => { rows.set(row.url, row); return row.url }),
    }
    const db = {
        objectStoreNames: { contains: () => true },
        transaction: () => ({ objectStore: () => store }),
    }
    vi.stubGlobal('indexedDB', { open: () => request(() => db) })
    return rows
}

describe('assertSha256', () => {
    test('accepts the matching hash in either case', async () => {
        await expect(assertSha256(bytes('abc'), ABC_HASH, 'x')).resolves.toBeUndefined()
        await expect(assertSha256(bytes('abc'), ABC_HASH.toUpperCase(), 'x')).resolves.toBeUndefined()
        expect(await sha256Hex(bytes('abc'))).toBe(ABC_HASH)
    })

    test('refuses changed bytes', async () => {
        await expect(assertSha256(bytes('abd'), ABC_HASH, 'x')).rejects.toBeInstanceOf(ModelIntegrityError)
    })

    test('refuses a missing or malformed expected hash instead of skipping the check', async () => {
        await expect(assertSha256(bytes('abc'), undefined, 'x')).rejects.toBeInstanceOf(ModelIntegrityError)
        await expect(assertSha256(bytes('abc'), '', 'x')).rejects.toBeInstanceOf(ModelIntegrityError)
        await expect(assertSha256(bytes('abc'), 'sha256-ungWv48B', 'x')).rejects.toBeInstanceOf(ModelIntegrityError)
    })
})

describe('FirefoxBacking.fetch', () => {
    let rows: ReturnType<typeof installFakeIndexedDb>
    beforeEach(() => { rows = installFakeIndexedDb() })
    afterEach(() => { vi.unstubAllGlobals() })

    // The base class starts a registry download in its constructor; answer it with an empty registry.
    const respond = (text: string) => vi.fn(async (url: string | URL | Request) =>
        String(url).includes('translations-models.json')
            ? new Response(JSON.stringify({ data: [] }))
            : new Response(bytes(text)))
    const modelDownloads = (mock: ReturnType<typeof respond>) =>
        mock.mock.calls.filter(([url]) => !String(url).includes('translations-models.json'))

    test('returns and caches a download whose hash matches', async () => {
        vi.stubGlobal('fetch', respond('abc'))
        const out = await new FirefoxBacking().fetch('https://cdn.invalid/m.bin', ABC_HASH)
        expect(new TextDecoder().decode(out)).toBe('abc')
        expect(rows.get('https://cdn.invalid/m.bin')?.checksum).toBe(ABC_HASH)
    })

    test('rejects a tampered download and leaves nothing cached under the registry hash', async () => {
        vi.stubGlobal('fetch', respond('evil'))
        await expect(new FirefoxBacking().fetch('https://cdn.invalid/m.bin', ABC_HASH)).rejects.toBeInstanceOf(ModelIntegrityError)
        expect(rows.size).toBe(0)
    })

    test('ignores a cached entry whose bytes no longer match and downloads again', async () => {
        rows.set('https://cdn.invalid/m.bin', { url: 'https://cdn.invalid/m.bin', checksum: ABC_HASH, buffer: bytes('poisoned') })
        const fetchMock = respond('abc')
        vi.stubGlobal('fetch', fetchMock)
        const out = await new FirefoxBacking().fetch('https://cdn.invalid/m.bin', ABC_HASH)
        expect(new TextDecoder().decode(out)).toBe('abc')
        expect(modelDownloads(fetchMock)).toHaveLength(1)
        expect(new TextDecoder().decode(rows.get('https://cdn.invalid/m.bin')?.buffer)).toBe('abc')
    })

    test('serves a verified cache entry without a download', async () => {
        rows.set('https://cdn.invalid/m.bin', { url: 'https://cdn.invalid/m.bin', checksum: ABC_HASH, buffer: bytes('abc') })
        const fetchMock = respond('unused')
        vi.stubGlobal('fetch', fetchMock)
        await new FirefoxBacking().fetch('https://cdn.invalid/m.bin', ABC_HASH)
        expect(modelDownloads(fetchMock)).toHaveLength(0)
    })
})

describe('on a page without SubtleCrypto (plain-HTTP origin)', () => {
    beforeEach(() => { installFakeIndexedDb(); vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) }) })
    afterEach(() => { vi.unstubAllGlobals() })

    test('a matching download is still returned and a tampered one is still refused', async () => {
        const respond = (text: string) => vi.fn(async (url: string | URL | Request) =>
            String(url).includes('translations-models.json')
                ? new Response(JSON.stringify({ data: [] }))
                : new Response(bytes(text)))
        vi.stubGlobal('fetch', respond('abc'))
        const out = await new FirefoxBacking().fetch('https://cdn.invalid/m.bin', ABC_HASH)
        expect(new TextDecoder().decode(out)).toBe('abc')
        vi.stubGlobal('fetch', respond('evil'))
        await expect(new FirefoxBacking().fetch('https://cdn.invalid/other.bin', ABC_HASH)).rejects.toBeInstanceOf(ModelIntegrityError)
    })
})
