import { beforeEach, describe, expect, test, vi } from 'vitest'

const store = new Map<string, unknown>()

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => store.get(key) ?? null,
            setItem: async (key: string, value: unknown) => { store.set(key, value) },
        }),
    },
}))
vi.mock('../../alert', () => ({ alertInput: vi.fn() }))
vi.mock('../../globalApi.svelte', () => ({ fetchNative: vi.fn() }))
vi.mock('./internalmcp', () => ({
    MCPClientLike: class {
        serverInfo = { serverInfo: { name: '', version: '' }, instructions: '' }
        constructor(public url: string) {}
    },
}))

import { alertInput } from '../../alert'
import { fetchNative } from '../../globalApi.svelte'
import { language } from 'src/lang'
import { ALERT_INPUT_CANCEL } from '../../alertCancel'
import {
    DEFAULT_GOOGLE_SEARCH_BASE_URL,
    GoogleSearchClient,
    resolveGoogleSearchBaseUrl,
} from './googlesearchclient'

const okResponse = () => ({
    ok: true,
    json: async () => ({ items: [{ title: 't', link: 'https://example.com', snippet: 's' }] }),
})

async function search(): Promise<void> {
    const client = new GoogleSearchClient()
    await client.checkHandshake()
    await client.callTool('google_search', { query: 'risu' })
}

async function requestedUrl(): Promise<URL> {
    await search()
    return new URL(vi.mocked(fetchNative).mock.calls[0][0] as string)
}

describe('resolveGoogleSearchBaseUrl', () => {
    test('uses Google when unset or blank', () => {
        expect(resolveGoogleSearchBaseUrl()).toBe(DEFAULT_GOOGLE_SEARCH_BASE_URL)
        expect(resolveGoogleSearchBaseUrl('  ')).toBe(DEFAULT_GOOGLE_SEARCH_BASE_URL)
    })

    test('keeps an https address', () => {
        expect(resolveGoogleSearchBaseUrl(' https://search.example.com/customsearch/v1 ')).toBe('https://search.example.com/customsearch/v1')
    })

    test.each([
        'http://127.0.0.1:8080/customsearch/v1',
        'HTTP://search.example.com/v1',
        'file:///etc/passwd',
        'ftp://search.example.com/v1',
        'search.example.com/v1',
        'https://user:pass@search.example.com/v1',
        'https://search.example.com/v1?key=other',
        'https://search.example.com/v1#frag',
        'https://search.example.com/v1?',
        'https://search.example.com/v1#',
        'https://',
    ])('refuses %s so the key is never sent there', (address) => {
        expect(() => resolveGoogleSearchBaseUrl(address)).toThrow()
    })
})

describe('GoogleSearchClient address', () => {
    beforeEach(() => {
        store.clear()
        vi.mocked(fetchNative).mockReset()
        vi.mocked(fetchNative).mockResolvedValue(okResponse() as never)
        vi.mocked(alertInput).mockReset()
    })

    test('credentials saved before this setting existed still call Google', async () => {
        store.set('google-search-creds', { apiKey: 'key', searchEngineId: 'cx' })
        const url = await requestedUrl()
        expect(`${url.origin}${url.pathname}`).toBe(DEFAULT_GOOGLE_SEARCH_BASE_URL)
        expect(url.searchParams.get('cx')).toBe('cx')
        expect(alertInput).not.toHaveBeenCalled()
    })

    test('a stored https address is used with the same parameters', async () => {
        store.set('google-search-creds', { apiKey: 'key', searchEngineId: 'cx', baseUrl: 'https://search.example.com/customsearch/v1' })
        const url = await requestedUrl()
        expect(`${url.origin}${url.pathname}`).toBe('https://search.example.com/customsearch/v1')
        expect(url.searchParams.get('key')).toBe('key')
        expect(url.searchParams.get('q')).toBe('risu')
    })

    test('a stored http address is refused on load and the key is never sent', async () => {
        store.set('google-search-creds', { apiKey: 'key', searchEngineId: 'cx', baseUrl: 'http://127.0.0.1:8080/customsearch/v1' })
        await expect(search()).rejects.toThrow()
        expect(fetchNative).not.toHaveBeenCalled()
    })

    test('first setup offers Google as the default address, with the https prompt', async () => {
        vi.mocked(alertInput)
            .mockResolvedValueOnce('key')
            .mockResolvedValueOnce('cx')
            .mockImplementationOnce(async (_msg, _list, defaultValue) => defaultValue ?? '')
        const url = await requestedUrl()
        expect(`${url.origin}${url.pathname}`).toBe(DEFAULT_GOOGLE_SEARCH_BASE_URL)
        expect(store.get('google-search-creds')).toEqual({ apiKey: 'key', searchEngineId: 'cx', baseUrl: DEFAULT_GOOGLE_SEARCH_BASE_URL })
        const [message, , defaultValue] = vi.mocked(alertInput).mock.calls[2]
        expect(message).toBe(language.alerts.googleSearchEnterAddress)
        expect(defaultValue).toBe(DEFAULT_GOOGLE_SEARCH_BASE_URL)
    })

    test('first setup stores another https address when one is entered', async () => {
        vi.mocked(alertInput)
            .mockResolvedValueOnce('key')
            .mockResolvedValueOnce('cx')
            .mockResolvedValueOnce('https://search.example.com/customsearch/v1')
        const url = await requestedUrl()
        expect(`${url.origin}${url.pathname}`).toBe('https://search.example.com/customsearch/v1')
    })

    test('first setup refuses an http address: nothing is saved and nothing is sent', async () => {
        vi.mocked(alertInput)
            .mockResolvedValueOnce('key')
            .mockResolvedValueOnce('cx')
            .mockResolvedValueOnce('http://search.example.com/customsearch/v1')
        await expect(search()).rejects.toThrow()
        expect(store.has('google-search-creds')).toBe(false)
        expect(fetchNative).not.toHaveBeenCalled()
    })

    test('cancelling the address prompt ends setup: nothing is saved and nothing is sent', async () => {
        vi.mocked(alertInput)
            .mockResolvedValueOnce('key')
            .mockResolvedValueOnce('cx')
            .mockImplementationOnce(async (_msg, _list, _default, options) => options?.cancel ?? '')
        await expect(search()).rejects.toThrow()
        expect(vi.mocked(alertInput).mock.calls[2][3]).toEqual({ cancel: ALERT_INPUT_CANCEL })
        expect(store.has('google-search-creds')).toBe(false)
        expect(fetchNative).not.toHaveBeenCalled()
    })

    test('a cleared address field means Google', async () => {
        vi.mocked(alertInput)
            .mockResolvedValueOnce('key')
            .mockResolvedValueOnce('cx')
            .mockResolvedValueOnce('')
        const url = await requestedUrl()
        expect(`${url.origin}${url.pathname}`).toBe(DEFAULT_GOOGLE_SEARCH_BASE_URL)
    })
})
