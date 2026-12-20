/**
 * On a Node server page a `${NAME}` key reaches the network layer as a deferred token
 * (`resolveSecretForProxy`), never as a value. The proxy transports of `globalFetch` and `fetchNative`
 * put the `${NAME}` reference back into a copy of the request just before it leaves for the page's own
 * server, which substitutes the value; every other route refuses a token, and a plugin wrapper
 * (`internal`) sends whatever it was given untouched.
 *
 * This file drives the REAL `globalFetch`, `fetchNative` and `untrusted*Fetch` wrappers with the REAL
 * secret module. The other modules `globalApi.svelte.ts` imports are mocked, following
 * `globalApi.secretRef.svelte.test.ts`. The global `fetch` is the wire; a pass here says nothing about the
 * real server route (the Node server tests cover that half).
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

const platform = vi.hoisted(() => ({ isTauri: false, isNodeServer: true }))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platform.isTauri },
    get isNodeServer() { return platform.isNodeServer },
    isIOS: () => false,
    isMobile: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('src/ts/storage/nodeStorage', () => ({
    getNodeServerProxyAuth: vi.fn(async () => 'AUTH-HEADER'),
    NodeStorage: class {},
}))

vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    loadedStore: writable(false),
    LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0),
    bodyIntercepterStore: [],
    savingStoppedReason: writable(null),
    frozenSaveKeysStore: writable([]),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 1))),
    sleepForever: vi.fn(() => new Promise<void>(() => {})),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(),
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    open: vi.fn(async () => {}),
}))

vi.mock('src/ts/vendor/streamSaver', () => ({
    default: {
        useBlobFallback: false,
        createWriteStream: () => ({
            ready: Promise.resolve(),
            writable: {
                getWriter: () => ({
                    write: async () => { },
                    close: async () => { },
                }),
            },
        }),
    },
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        listen: vi.fn(),
        setTitle: vi.fn(),
    })),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock('@tauri-apps/plugin-http', () => ({
    fetch: vi.fn(),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => null),
}))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async () => vi.fn()),
}))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    registerDbChangeEffects: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        async getItem(_key: string) { return null }
        async setItem(_key: string, _value: Uint8Array) {}
        async keys() { return [] as string[] }
        async removeItem(_key: string) {}
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/observer.svelte'), () => ({
    startObserveDom: vi.fn(),
}) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

import { fetchNative, getFetchLogs, globalFetch } from 'src/ts/globalApi.svelte'
import { resetSecretRefState, resolveSecretForProxy, SecretRefError } from 'src/ts/secretRef'
import { resolveRequestKey } from 'src/ts/process/request/secretKey'
import { untrustedGlobalFetch, untrustedNativeFetch } from 'src/ts/network/untrustedFetch'
import { requestWavespeedModels } from 'src/ts/process/wavespeedModels'
import { HypaProcesser } from 'src/ts/process/memory/hypamemory'
import { getContextProvider } from 'src/ts/process/memory/contextualEmbedding'
import { absorbLegacyForTest } from 'src/ts/connections/tests/legacyFixture'
import { getDatabase } from 'src/ts/storage/database.svelte'

const API = 'https://api.example.invalid'
const unsupportedMessage = (name: string) => new SecretRefError(name, 'unsupported').message
const unavailableMessage = (name: string) => new SecretRefError(name, 'unavailable').message
const inRequestMessage = new SecretRefError('RISU_X_KEY', 'inRequest').message

const wire = vi.fn()
const userScriptFetch = vi.fn(async () => new Response('plain', { status: 200 }))

type WireCall = { url: string, init: RequestInit & { headers: Record<string, string> } }

function wireCalls(): WireCall[] {
    return wire.mock.calls.map(([url, init]) => ({ url: String(url), init: init as WireCall['init'] }))
}

/** What the page's server would receive on `/proxy2`: the decoded `risu-header` and `risu-url`. */
function proxied(call: WireCall) {
    return {
        url: decodeURIComponent(call.init.headers['risu-url']),
        headers: JSON.parse(decodeURIComponent(call.init.headers['risu-header'])) as Record<string, string>,
    }
}

function codedRefusal(name: string): Response {
    return new Response(
        JSON.stringify({ error: 'Secret reference unavailable', code: 'SECRET_REF_UNAVAILABLE', name }),
        { status: 400, headers: { 'risu-secret-ref-error': 'unavailable', 'content-type': 'application/json' } },
    )
}

async function key(name = 'RISU_X_KEY') {
    return await resolveSecretForProxy('${' + name + '}')
}

beforeEach(() => {
    platform.isTauri = false
    platform.isNodeServer = true
    resetSecretRefState()
    getFetchLogs().length = 0
    wire.mockReset()
    wire.mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    userScriptFetch.mockClear()
    vi.stubGlobal('fetch', wire)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    delete (window as { userScriptFetch?: unknown }).userScriptFetch
    vi.restoreAllMocks()
})

describe('globalFetch on a Node page', () => {
    test('a token header and a token query value reach /proxy2 as the reference, and the other bytes stay', async () => {
        const token = await key()
        const result = await globalFetch(`${API}/v1beta/models?alt=sse&key=${token}&x=%7E`, {
            body: { prompt: 'hi' },
            headers: { Authorization: `Bearer ${token}`, 'x-api-key': token, 'x-other': 'plain' },
        })
        expect(result.ok).toBe(true)
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        expect(calls[0].url).toBe('/proxy2')
        expect(calls[0].init.headers['risu-auth']).toBe('AUTH-HEADER')
        const sent = proxied(calls[0])
        expect(sent.url).toBe(`${API}/v1beta/models?alt=sse&key=\${RISU_X_KEY}&x=%7E`)
        expect(sent.headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
        expect(sent.headers['x-api-key']).toBe('${RISU_X_KEY}')
        expect(sent.headers['x-other']).toBe('plain')
        expect(JSON.stringify(wire.mock.calls)).not.toContain('risu-deferred')
    })

    test('a key set through URL.searchParams is restored too', async () => {
        const token = await key()
        const url = new URL(`${API}/v1beta/models`)
        url.searchParams.set('key', token)
        await globalFetch(url.toString(), { body: {}, method: 'GET' })
        expect(proxied(wireCalls()[0]).url).toBe(`${API}/v1beta/models?key=\${RISU_X_KEY}`)
    })

    test('the key helper path: resolveRequestKey gives a token that restores to the reference', async () => {
        const value = await resolveRequestKey({}, '${RISU_X_KEY}')
        await globalFetch(`${API}/v1/chat/completions`, { body: {}, headers: { Authorization: `Bearer ${value}` } })
        expect(proxied(wireCalls()[0]).headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
    })

    test('the same arg sent twice restores twice and its own headers keep the token', async () => {
        const token = await key()
        const arg = { body: { a: 1 }, headers: { Authorization: `Bearer ${token}` } }
        await globalFetch(`${API}/v1/chat`, arg)
        await globalFetch(`${API}/v1/chat`, arg)
        const calls = wireCalls()
        expect(calls).toHaveLength(2)
        for (const call of calls) {
            expect(proxied(call).headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
        }
        expect(arg.headers).toEqual({ Authorization: `Bearer ${token}` })
    })

    test('a coded refusal for a reference the request carried is a failed result, not a rejection', async () => {
        const token = await key('RISU_MISSING_KEY')
        wire.mockResolvedValueOnce(codedRefusal('RISU_MISSING_KEY'))
        const result = await globalFetch(`${API}/v1/chat`, { body: {}, headers: { Authorization: `Bearer ${token}` } })
        expect(result.ok).toBe(false)
        expect(result.status).toBe(400)
        expect(result.data).toBe(unavailableMessage('RISU_MISSING_KEY'))
        expect(String(result.data)).toContain('${RISU_MISSING_KEY}')
    })

    test('guard: a coded refusal naming a reference the request did not carry is an ordinary answer', async () => {
        const token = await key()
        wire.mockResolvedValueOnce(codedRefusal('RISU_OTHER_KEY'))
        const result = await globalFetch(`${API}/v1/chat`, { body: {}, headers: { Authorization: `Bearer ${token}` } })
        expect(result.ok).toBe(false)
        expect(result.status).toBe(400)
        expect(result.data).not.toBe(unavailableMessage('RISU_OTHER_KEY'))
        expect(JSON.stringify(result.data)).toContain('SECRET_REF_UNAVAILABLE')
    })

    test('guard: a 400 without the refusal header is an ordinary answer even if its body names the reference', async () => {
        const token = await key()
        wire.mockResolvedValueOnce(new Response(JSON.stringify({ code: 'SECRET_REF_UNAVAILABLE', name: 'RISU_X_KEY' }), { status: 400 }))
        const result = await globalFetch(`${API}/v1/chat`, { body: {}, headers: { Authorization: `Bearer ${token}` } })
        expect(result.data).not.toBe(unavailableMessage('RISU_X_KEY'))
    })

    test.each([
        ['the body', (t: string) => ({ url: `${API}/v1/chat`, arg: { body: { key: t } } })],
        ['the path', (t: string) => ({ url: `${API}/v1/${t}/chat`, arg: { body: {} } })],
        ['a header that is not a whole value', (t: string) => ({ url: `${API}/v1/chat`, arg: { body: {}, headers: { 'x-note': `use ${t} here` } } })],
        ['a query value that is not whole', (t: string) => ({ url: `${API}/v1/chat?k=${t}x`, arg: { body: {} } })],
        ['the plain-fetch route', (t: string) => ({ url: `${API}/v1/chat`, arg: { body: {}, plainFetchForce: true, headers: { Authorization: `Bearer ${t}` } } })],
        ['a localhost address', (t: string) => ({ url: 'http://localhost:11434/v1/chat', arg: { body: {}, headers: { Authorization: `Bearer ${t}` } } })],
    ])('a token in %s answers unsupported and sends nothing', async (_label, build) => {
        const token = await key()
        const { url, arg } = build(token)
        const result = await globalFetch(url, arg)
        expect(result.ok).toBe(false)
        expect(String(result.data)).toContain(unsupportedMessage('RISU_X_KEY'))
        expect(wire).not.toHaveBeenCalled()
    })

    test('a token on the userscript route answers unsupported and sends nothing', async () => {
        const token = await key()
        window.userScriptFetch = userScriptFetch as unknown as typeof window.userScriptFetch
        const result = await globalFetch(`${API}/v1/chat`, { body: {}, headers: { Authorization: `Bearer ${token}` } })
        expect(result.ok).toBe(false)
        expect(String(result.data)).toContain(unsupportedMessage('RISU_X_KEY'))
        expect(userScriptFetch).not.toHaveBeenCalled()
        expect(wire).not.toHaveBeenCalled()
    })

    test('guard: a plain key on the plain-fetch route is sent as typed', async () => {
        const result = await globalFetch(`${API}/v1/chat`, { body: {}, plainFetchForce: true, headers: { Authorization: 'Bearer sk-plain' } })
        expect(result.ok).toBe(true)
        expect((wireCalls()[0].init.headers as Record<string, string>).Authorization).toBe('Bearer sk-plain')
    })

    test('guard: the literal reference stays refused by the tripwire', async () => {
        const result = await globalFetch(`${API}/v1/chat`, { body: {}, headers: { Authorization: 'Bearer ${RISU_X_KEY}' } })
        expect(result.ok).toBe(false)
        expect(String(result.data)).toContain(inRequestMessage)
        expect(wire).not.toHaveBeenCalled()
    })

    test('the log and getFetchLogs hold the reference, never the token or its nonce', async () => {
        const token = await key()
        await globalFetch(`${API}/v1/chat?key=${token}`, { body: { a: 1 }, headers: { Authorization: `Bearer ${token}` } })
        const logs = JSON.stringify(getFetchLogs())
        expect(logs).toContain('${RISU_X_KEY}')
        expect(logs).not.toContain('risu-deferred')
        expect(logs).not.toContain(token.split('-')[2])
    })
})

describe('fetchNative on a Node page', () => {
    test('a referenced key goes through /proxy2 and never straight to the provider', async () => {
        const token = await key()
        const response = await fetchNative(`${API}/v1/stream?key=${token}`, {
            body: '{"stream":true}',
            headers: { Authorization: `Bearer ${token}`, 'x-api-key': token },
        })
        expect(response.status).toBe(200)
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        expect(calls[0].url).toBe('/proxy2')
        const sent = proxied(calls[0])
        expect(sent.url).toBe(`${API}/v1/stream?key=\${RISU_X_KEY}`)
        expect(sent.headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
        expect(sent.headers['x-api-key']).toBe('${RISU_X_KEY}')
        expect(JSON.stringify(wire.mock.calls)).not.toContain('risu-deferred')
    })

    test('a userscript fetch does not take a referenced request either', async () => {
        const token = await key()
        window.userScriptFetch = userScriptFetch as unknown as typeof window.userScriptFetch
        await fetchNative(`${API}/v1/stream`, { body: '{}', headers: { Authorization: `Bearer ${token}` } })
        expect(userScriptFetch).not.toHaveBeenCalled()
        expect(wireCalls().map((call) => call.url)).toEqual(['/proxy2'])
    })

    test('guard: a plain key still goes straight to the provider on a Node page', async () => {
        await fetchNative(`${API}/v1/stream`, { body: '{}', headers: { Authorization: 'Bearer sk-plain' } })
        expect(wireCalls().map((call) => call.url)).toEqual([`${API}/v1/stream`])
    })

    test('a local-network stream with a referenced key creates a job whose request carries the reference', async () => {
        const token = await key()
        class QuietWebSocket {
            onclose: (() => void) | null = null
            constructor() { queueMicrotask(() => this.onclose?.()) }
            close() {}
        }
        vi.stubGlobal('WebSocket', QuietWebSocket)
        wire.mockImplementation(async (url: string) => (
            String(url) === '/proxy-stream-jobs'
                ? new Response(JSON.stringify({ jobId: 'job-1', wsTicket: 'ticket-1' }), { status: 200 })
                : new Response('{}', { status: 200 })
        ))
        await fetchNative('http://192.168.0.5:8080/v1/chat/completions?key=' + token, {
            body: '{"stream":true}',
            headers: { Authorization: `Bearer ${token}` },
            method: 'POST',
            networkRoute: 'local_network',
            interceptor: 'openai_streaming',
        })
        const create = wireCalls().find((call) => call.url === '/proxy-stream-jobs')
        expect(create).toBeDefined()
        const job = JSON.parse(String(create?.init.body)) as { url: string, headers: Record<string, string> }
        expect(job.url).toBe('http://192.168.0.5:8080/v1/chat/completions?key=${RISU_X_KEY}')
        expect(job.headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
        expect(JSON.stringify(wire.mock.calls)).not.toContain('risu-deferred')
    })

    test('a job refused over an unresolvable reference rejects and does not fall back to /proxy2', async () => {
        const token = await key('RISU_MISSING_KEY')
        wire.mockImplementation(async (url: string) => (
            String(url) === '/proxy-stream-jobs' ? codedRefusal('RISU_MISSING_KEY') : new Response('{}', { status: 200 })
        ))
        const error = await fetchNative('http://192.168.0.5:8080/v1/chat/completions', {
            body: '{"stream":true}',
            headers: { Authorization: `Bearer ${token}` },
            method: 'POST',
            networkRoute: 'local_network',
            interceptor: 'openai_streaming',
        }).catch((e) => e)
        expect(error).toBeInstanceOf(SecretRefError)
        expect(error.kind).toBe('unavailable')
        expect(error.variable).toBe('RISU_MISSING_KEY')
        expect(wireCalls().map((call) => call.url)).toEqual(['/proxy-stream-jobs'])
    })

    test('a coded refusal from /proxy2 for a carried reference rejects with the unavailable error', async () => {
        const token = await key('RISU_MISSING_KEY')
        wire.mockResolvedValueOnce(codedRefusal('RISU_MISSING_KEY'))
        const error = await fetchNative(`${API}/v1/stream`, { body: '{}', headers: { Authorization: `Bearer ${token}` } }).catch((e) => e)
        expect(error).toBeInstanceOf(SecretRefError)
        expect(error.kind).toBe('unavailable')
        expect(error.message).toBe(unavailableMessage('RISU_MISSING_KEY'))
    })

    test('guard: a coded refusal naming a reference the request did not carry is an ordinary response', async () => {
        const token = await key()
        wire.mockResolvedValueOnce(codedRefusal('RISU_OTHER_KEY'))
        const response = await fetchNative(`${API}/v1/stream`, { body: '{}', headers: { Authorization: `Bearer ${token}` } })
        expect(response.status).toBe(400)
    })

    test.each([
        ['the body', (t: string) => ({ url: `${API}/v1/stream`, arg: { body: `{"key":"${t}"}` } })],
        ['the path', (t: string) => ({ url: `${API}/v1/${t}/stream`, arg: { body: '{}' } })],
        ['a header that is not a whole value', (t: string) => ({ url: `${API}/v1/stream`, arg: { body: '{}', headers: { 'x-note': `a${t}` } } })],
    ])('a token in %s rejects as unsupported and sends nothing', async (_label, build) => {
        const token = await key()
        const { url, arg } = build(token)
        const error = await fetchNative(url, arg).catch((e) => e)
        expect(error).toBeInstanceOf(SecretRefError)
        expect(error.kind).toBe('unsupported')
        expect(wire).not.toHaveBeenCalled()
        expect(getFetchLogs()).toHaveLength(0)
    })

    test('the log keeps the reference, never the token or its nonce', async () => {
        const token = await key()
        const response = await fetchNative(`${API}/v1/stream?key=${token}`, { body: '{"a":1}', headers: { Authorization: `Bearer ${token}` } })
        await response.text()
        const logs = JSON.stringify(getFetchLogs())
        expect(logs).toContain('${RISU_X_KEY}')
        expect(logs).not.toContain('risu-deferred')
        expect(logs).not.toContain(token.split('-')[2])
    })
})

describe('plugin wrappers', () => {
    test.each([
        ['a header reference', { headers: { Authorization: 'Bearer ${RISU_X_KEY}' }, url: `${API}/v1/chat` }],
        ['a query reference', { headers: {}, url: `${API}/v1/chat?key=\${RISU_X_KEY}` }],
        ['an additional-parameter header reference', { headers: { 'X-Custom': '${RISU_X_KEY}' }, url: `${API}/v1/chat` }],
    ])('untrustedGlobalFetch refuses %s as inRequest', async (_label, { headers, url }) => {
        const result = await untrustedGlobalFetch(url, { body: {}, headers })
        expect(result.ok).toBe(false)
        expect(String(result.data)).toContain(inRequestMessage)
        expect(wire).not.toHaveBeenCalled()
    })

    test('untrustedNativeFetch refuses a header or query reference as inRequest', async () => {
        await expect(untrustedNativeFetch(`${API}/v1/chat`, { body: '{}', headers: { Authorization: 'Bearer ${RISU_X_KEY}' } })).rejects.toThrow(inRequestMessage)
        await expect(untrustedNativeFetch(`${API}/v1/chat?key=\${RISU_X_KEY}`, { body: '{}' })).rejects.toThrow(inRequestMessage)
        expect(wire).not.toHaveBeenCalled()
    })

    test('a real token handed to untrustedGlobalFetch is sent verbatim and never restored', async () => {
        const token = await key()
        await untrustedGlobalFetch(`${API}/v1/chat?key=${token}`, { body: {}, headers: { Authorization: `Bearer ${token}` } })
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        const sent = proxied(calls[0])
        expect(sent.url).toBe(`${API}/v1/chat?key=${token}`)
        expect(sent.headers.Authorization).toBe(`Bearer ${token}`)
        expect(JSON.stringify(wire.mock.calls)).not.toContain('${RISU_X_KEY}')
    })

    test('a real token handed to untrustedNativeFetch is sent verbatim and never restored', async () => {
        const token = await key()
        await untrustedNativeFetch(`${API}/v1/chat`, { body: '{}', headers: { Authorization: `Bearer ${token}` } })
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        expect(calls[0].init.headers.Authorization).toBe(`Bearer ${token}`)
        expect(JSON.stringify(wire.mock.calls)).not.toContain('${RISU_X_KEY}')
    })

    test('guard: a forged token is sent verbatim', async () => {
        const forged = 'risu-deferred-' + '0'.repeat(32) + '-RISU_X_KEY'
        await untrustedGlobalFetch(`${API}/v1/chat`, { body: {}, headers: { Authorization: `Bearer ${forged}` } })
        expect(proxied(wireCalls()[0]).headers.Authorization).toBe(`Bearer ${forged}`)
    })
})

describe('direct callers on a Node page reach /proxy2 with the reference', () => {
    test('requestWavespeedModels sends the reference in the Authorization header and nothing else first', async () => {
        await requestWavespeedModels('${RISU_X_KEY}')
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        expect(calls[0].url).toBe('/proxy2')
        const sent = proxied(calls[0])
        expect(sent.url).toBe('https://api.wavespeed.ai/api/v3/models')
        expect(sent.headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
    })

    test('the Voyage contextual embedding provider sends the reference', async () => {
        vi.mocked(getDatabase).mockReturnValue(absorbLegacyForTest({ voyageApiKey: '${RISU_X_KEY}' }) as unknown as ReturnType<typeof getDatabase>)
        await getContextProvider('voyageContext3')!.embedQueries(['hello']).catch(() => {})
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        expect(calls[0].url).toBe('/proxy2')
        expect(proxied(calls[0]).headers.Authorization).toBe('Bearer ${RISU_X_KEY}')
    })

    test('a coded refusal reaches a no-try consumer as its own failure text, and the caller does not throw it as a SecretRefError', async () => {
        wire.mockResolvedValueOnce(codedRefusal('RISU_MISSING_KEY'))
        const processor = new HypaProcesser('openai3small')
        processor.oaikey = '${RISU_MISSING_KEY}'
        const failure = await processor.addText(['hello world']).then(() => null, (error: unknown) => error)
        expect(failure).not.toBeNull()
        expect(failure).not.toBeInstanceOf(SecretRefError)
        expect(String(failure)).toContain('${RISU_MISSING_KEY}')
        const calls = wireCalls()
        expect(calls).toHaveLength(1)
        expect(proxied(calls[0]).headers.Authorization).toBe('Bearer ${RISU_MISSING_KEY}')
    })
})