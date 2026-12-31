/**
 * `fetchNative` over a Node server's stream job: the job's WebSocket is opened
 * with the job's own ticket (`?ticket=`), and the general `risu-auth` token never
 * appears in its URL. A Stop or a reader's cancel deletes the job, because the server
 * keeps a job running when only its WebSocket closes. Drives the REAL `fetchNative` with the module mocks of
 * `globalApi.streamedFetch.svelte.test.ts` (copied, not shared: each suite mocks
 * its own graph); `fetch` and `WebSocket` are fakes, so a passing test says
 * nothing about the server's side of the handshake.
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

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: true,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/nodeStorage'), () => ({
    getNodeServerProxyAuth: vi.fn(async () => 'GENERAL-TOKEN'),
}) as unknown as typeof import('src/ts/storage/nodeStorage'))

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

import { fetchNative, getFetchLogs } from 'src/ts/globalApi.svelte'
import { getNodeServerProxyAuth } from 'src/ts/storage/nodeStorage'

const sockets: string[] = []

class FakeWebSocket {
    onmessage: ((event: { data: string }) => void) | null = null
    onerror: (() => void) | null = null
    onclose: (() => void) | null = null
    constructor(url: string) {
        sockets.push(url)
    }
    close(): void {}
}

beforeEach(() => {
    sockets.length = 0
    vi.stubGlobal('WebSocket', FakeWebSocket)
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('the stream job WebSocket of a Node server', () => {
    test('S7-T3 opens with the job ticket and never carries the general token', async () => {
        const created: Array<{ url: string, auth: string | null }> = []
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            created.push({ url, auth: new Headers(init.headers).get('risu-auth') })
            return new Response(JSON.stringify({ jobId: 'job 1', wsTicket: 'ticket/with+chars', heartbeatSec: 15 }), { status: 200 })
        }))
        const controller = new AbortController()
        const pending = fetchNative('http://127.0.0.1:1234/v1/chat/completions', {
            body: '{}',
            method: 'POST',
            interceptor: 'openai_streaming',
            networkRoute: 'local_network',
            signal: controller.signal,
            logFetch: false,
        }).catch(() => undefined)
        await vi.waitFor(() => expect(sockets).toHaveLength(1))
        // The creation request still authenticates with the token, in a header.
        expect(created[0].auth).toBe('GENERAL-TOKEN')
        const wsUrl = new URL(sockets[0].replace(/^ws/, 'http'))
        expect(wsUrl.pathname).toBe('/proxy-stream-jobs/job%201/ws')
        expect(wsUrl.searchParams.get('ticket')).toBe('ticket/with+chars')
        expect(sockets[0]).not.toContain('risu-auth')
        expect(sockets[0]).not.toContain('GENERAL-TOKEN')
        controller.abort()
        await pending
    })

    test('R4b token fields of a streamed job response are stored redacted in the fetch log', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => (
            new Response(JSON.stringify({ jobId: 'job-1', wsTicket: 'ticket-1', heartbeatSec: 15 }), { status: 200 })
        )))
        const reachable: FakeWebSocket[] = []
        class ReachableWebSocket extends FakeWebSocket {
            constructor(url: string) {
                super(url)
                reachable.push(this)
            }
        }
        vi.stubGlobal('WebSocket', ReachableWebSocket)
        getFetchLogs().length = 0

        const pending = fetchNative('http://127.0.0.1:1234/v1/chat/completions', {
            body: '{}',
            method: 'POST',
            interceptor: 'openai_streaming',
            networkRoute: 'local_network',
        })
        await vi.waitFor(() => expect(reachable).toHaveLength(1))
        const ws = reachable[0]
        const chunk = '{"access_token":"ya29.SYNTHETIC0000mnop","expires_in":3599}'
        ws.onmessage?.({ data: JSON.stringify({ type: 'upstream_headers', status: 200, headers: {} }) })
        ws.onmessage?.({ data: JSON.stringify({ type: 'chunk', dataBase64: Buffer.from(chunk).toString('base64') }) })
        ws.onmessage?.({ data: JSON.stringify({ type: 'done' }) })
        const response = await pending
        expect(await response.text()).toBe(chunk)

        await vi.waitFor(() => expect(getFetchLogs()[0].response).toContain('expires_in'))
        const stored = getFetchLogs()[0].response
        expect(stored).not.toContain('ya29.SYNTHETIC0000mnop')
        expect(JSON.parse(stored)).toEqual({ access_token: '[redacted …mnop]', expires_in: 3599 })
    })
})

describe('ending a stream job', () => {
    class JobSocket extends FakeWebSocket {
        closes = 0
        constructor(url: string) {
            super(url)
            opened.push(this)
        }
        close(): void {
            this.closes++
        }
        send(event: Record<string, unknown>): void {
            this.onmessage?.({ data: JSON.stringify(event) })
        }
        chunk(text: string): void {
            this.send({ type: 'chunk', dataBase64: Buffer.from(text).toString('base64') })
        }
    }
    const opened: JobSocket[] = []
    let deletes: Array<{ url: string, auth: string | null }> = []

    beforeEach(() => {
        opened.length = 0
        deletes = []
        getFetchLogs().length = 0
        vi.stubGlobal('WebSocket', JobSocket)
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
            if (init.method === 'DELETE') {
                deletes.push({ url, auth: new Headers(init.headers).get('risu-auth') })
                return new Response('{}', { status: 200 })
            }
            return new Response(JSON.stringify({ jobId: 'job 1', wsTicket: 'ticket-1', heartbeatSec: 15 }), { status: 200 })
        }))
    })

    async function openJob(signal: AbortSignal, logFetch: boolean, requestTimeoutMs?: number) {
        const pending = fetchNative('http://127.0.0.1:1234/v1/chat/completions', {
            body: '{}',
            method: 'POST',
            interceptor: 'openai_streaming',
            networkRoute: 'local_network',
            signal,
            logFetch,
            requestTimeoutMs,
        })
        await vi.waitFor(() => expect(opened).toHaveLength(1))
        return { pending, ws: opened[0] }
    }

    async function firstChunk(signal: AbortSignal, logFetch: boolean, requestTimeoutMs?: number) {
        const { pending, ws } = await openJob(signal, logFetch, requestTimeoutMs)
        ws.send({ type: 'upstream_headers', status: 200, headers: { 'content-type': 'text/event-stream' } })
        ws.chunk('data: one\n\n')
        const reader = (await pending).body!.getReader()
        expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: one\n\n')
        return { reader, ws }
    }

    /** The abort listeners a signal still holds. */
    function countListeners(signal: AbortSignal) {
        const held = new Set<unknown>()
        const add = signal.addEventListener.bind(signal)
        const remove = signal.removeEventListener.bind(signal)
        vi.spyOn(signal, 'addEventListener').mockImplementation((type: string, listener: unknown, options?: unknown) => {
            held.add(listener)
            add(type, listener as EventListener, options as AddEventListenerOptions)
        })
        vi.spyOn(signal, 'removeEventListener').mockImplementation((type: string, listener: unknown) => {
            held.delete(listener)
            remove(type, listener as EventListener)
        })
        return held
    }

    // The app always sends a timeout with this route, and the timeout's relay of Stop ends once the headers are there.
    const variants = [
        { logFetch: true, requestTimeoutMs: 600_000 },
        { logFetch: true, requestTimeoutMs: undefined },
        { logFetch: false, requestTimeoutMs: 600_000 },
        { logFetch: false, requestTimeoutMs: undefined },
    ]

    test.each(variants)('Stop after the first chunk deletes the job once and closes the socket (%o)', async ({ logFetch, requestTimeoutMs }) => {
        const controller = new AbortController()
        const { reader, ws } = await firstChunk(controller.signal, logFetch, requestTimeoutMs)
        vi.mocked(getNodeServerProxyAuth).mockResolvedValueOnce('LATER-TOKEN')
        controller.abort()
        await vi.waitFor(() => expect(deletes).toHaveLength(1))
        await expect(reader.read()).rejects.toThrow('Aborted')
        await reader.cancel().catch(() => {})
        // A long reply can outlive the token that created the job.
        expect(deletes[0]).toEqual({ url: '/proxy-stream-jobs/job%201', auth: 'LATER-TOKEN' })
        expect(ws.closes).toBe(1)
        // What the socket still delivers is dropped without an error.
        ws.chunk('data: late\n\n')
        ws.onerror?.()
        ws.onclose?.()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(deletes).toHaveLength(1)
        if (logFetch) {
            expect(getFetchLogs()[0].response).toBe('data: one\n\n')
        }
    })

    test.each([true, false])('a reader that cancels without a Stop deletes the job (request log %s)', async (logFetch) => {
        const controller = new AbortController()
        const held = countListeners(controller.signal)
        const { reader, ws } = await firstChunk(controller.signal, logFetch, 600_000)
        const cancelled = reader.cancel()
        await vi.waitFor(() => expect(deletes).toHaveLength(1))
        await cancelled
        expect(ws.closes).toBe(1)
        expect(held.size).toBe(0)
        controller.abort()
        ws.onclose?.()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(deletes).toHaveLength(1)
    })

    test.each(variants)('a reply that ends normally deletes nothing and keeps no listener (%o)', async ({ logFetch, requestTimeoutMs }) => {
        const controller = new AbortController()
        const held = countListeners(controller.signal)
        const { reader, ws } = await firstChunk(controller.signal, logFetch, requestTimeoutMs)
        ws.chunk('data: two\n\n')
        ws.send({ type: 'done' })
        expect(held.size).toBe(0)
        expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: two\n\n')
        expect((await reader.read()).done).toBe(true)
        await reader.cancel()
        controller.abort()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(deletes).toHaveLength(0)
        if (logFetch) {
            expect(getFetchLogs()[0].response).toBe('data: one\n\ndata: two\n\n')
        }
    })

    test.each(variants)('Stop before the headers answers 499 and deletes the job (%o)', async ({ logFetch, requestTimeoutMs }) => {
        const controller = new AbortController()
        const held = countListeners(controller.signal)
        const { pending, ws } = await openJob(controller.signal, logFetch, requestTimeoutMs)
        controller.abort()
        const response = await pending
        expect(response.status).toBe(499)
        expect(await response.text()).toBe('Aborted')
        await vi.waitFor(() => expect(deletes).toHaveLength(1))
        expect(ws.closes).toBe(1)
        expect(held.size).toBe(0)
    })

    test('the request timeout of the page stops counting at the headers', async () => {
        const { reader, ws } = await firstChunk(new AbortController().signal, true, 200)
        await new Promise((resolve) => setTimeout(resolve, 300))
        ws.chunk('data: two\n\n')
        expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: two\n\n')
        expect(deletes).toHaveLength(0)
        reader.cancel().catch(() => {})
    })
})
