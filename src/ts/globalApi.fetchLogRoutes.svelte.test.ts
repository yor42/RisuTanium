/**
 * The response text of the three `fetchNative` routes that return without a native pump (the userscript
 * hook, the page's own `/proxy2` and the plain page `fetch`): the log row gets the redacted body, the status
 * and the success flag, the caller still reads the whole body, and a cancel or a source error on the body
 * still settles the row.
 *
 * Drives the REAL `fetchNative`, `getFetchLogs` and the REAL `fetchLogRedactor`. The other modules
 * `globalApi.svelte.ts` imports are mocked, copied from `globalApi.requestLogRedact.svelte.test.ts` (each
 * suite mocks its own graph). `window.userScriptFetch` and the global `fetch` are mocks, so a passing test
 * says nothing about native behaviour. The canary credential is synthetic.
 *
 * Class legend: `reproducer` fails on the unfixed code (the row stays `Streamed Fetch`); `guard` passes
 * before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock('src/ts/android/keyVault', () => ({
    unwrapKey: vi.fn(async () => ({ ok: true, value: 'sk-test-WRAPPED0000wxyz' })),
    wrapKey: vi.fn(() => new Promise(() => {})),
    watchdogFired: () => false,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

const platform = vi.hoisted(() => ({ isTauri: true, isNodeServer: false }))
const dbState = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platform.isTauri },
    get isNodeServer() { return platform.isNodeServer },
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbState.db),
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
import { resetSecretRefState } from 'src/ts/secretRef'

const CANARY = 'sk-test-SYNTHETIC0000abcd'
const REDACTED_CANARY = '[redacted …abcd]'
const URL_UNDER_TEST = 'https://api.example.invalid/v1/chat'

type RouteName = 'userScriptFetch' | 'proxy2' | 'plain'
type Upstream = (url: string, init: { signal?: AbortSignal }) => Promise<Response>

/** Points `fetchNative` at one route and returns the mock that answers on it. */
function installRoute(route: RouteName, answer: Upstream) {
    const upstream = vi.fn(answer)
    delete (window as { userScriptFetch?: unknown }).userScriptFetch
    platform.isTauri = route === 'userScriptFetch'
    platform.isNodeServer = route === 'plain'
    if (route === 'userScriptFetch') {
        window.userScriptFetch = upstream as unknown as typeof window.userScriptFetch
    }
    else {
        vi.stubGlobal('fetch', upstream)
    }
    return upstream
}

function textResponse(body: string, status = 200): Upstream {
    return async () => new Response(body, { status })
}

const encoder = new TextEncoder()

beforeEach(() => {
    resetSecretRefState()
    dbState.db = { openAIKey: CANARY }
    getFetchLogs().length = 0
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    platform.isTauri = true
    platform.isNodeServer = false
    vi.unstubAllGlobals()
    delete (window as { userScriptFetch?: unknown }).userScriptFetch
    vi.restoreAllMocks()
})

const ROUTES: RouteName[] = ['userScriptFetch', 'proxy2', 'plain']

describe.each(ROUTES)('fetchNative response log on the %s route', (route) => {
    test('T14 reproducer: the row gets the redacted body, status and success; the caller reads the whole body', async () => {
        const body = `{"echo":"${CANARY}","text":"hello"}`
        installRoute(route, textResponse(body))
        const response = await fetchNative(URL_UNDER_TEST, { body: '{}' })
        expect(await response.text()).toBe(body)
        const [entry] = getFetchLogs()
        expect(entry.response).not.toBe('Streamed Fetch')
        expect(entry.response).not.toContain(CANARY)
        expect(entry.response).toContain(REDACTED_CANARY)
        expect(entry.response).toContain('"text":"hello"')
        expect(entry.status).toBe(200)
        expect(entry.success).toBe(true)
    })

    test('T14b reproducer: a failing status is logged with success false and the body still reaches the caller', async () => {
        installRoute(route, textResponse('{"error":"nope"}', 500))
        const response = await fetchNative(URL_UNDER_TEST, { body: '{}' })
        expect(response.status).toBe(500)
        expect(await response.text()).toBe('{"error":"nope"}')
        const [entry] = getFetchLogs()
        expect(entry.status).toBe(500)
        expect(entry.success).toBe(false)
        expect(entry.response).toBe('{"error":"nope"}')
    })

    test('T16 guard: logFetch false adds no row and leaves no canary in the log', async () => {
        installRoute(route, textResponse(`{"echo":"${CANARY}"}`))
        const response = await fetchNative(URL_UNDER_TEST, { body: '{}', logFetch: false })
        expect(await response.text()).toBe(`{"echo":"${CANARY}"}`)
        expect(getFetchLogs()).toHaveLength(0)
    })

    test('T17 reproducer: a cancel after the first chunk cancels the source and settles the row with that chunk', async () => {
        const sourceCancel = vi.fn()
        installRoute(route, async () => new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoder.encode(`first ${CANARY} chunk`))
            },
            cancel: sourceCancel,
        }), { status: 200 }))
        const response = await fetchNative(URL_UNDER_TEST, { body: '{}' })
        const reader = response.body!.getReader()
        expect((await reader.read()).done).toBe(false)
        await reader.cancel('stop')
        expect(sourceCancel).toHaveBeenCalledWith('stop')
        const [entry] = getFetchLogs()
        expect(entry.response).toBe(`first ${REDACTED_CANARY} chunk`)
        expect(entry.status).toBe(200)
    })

    test('T18 reproducer: an abort that errors the source rejects the caller read and keeps the partial text in the row', async () => {
        const unhandled = vi.fn()
        process.on('unhandledRejection', unhandled)
        try {
            installRoute(route, async (_url, init) => new Response(new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(encoder.encode(`partial ${CANARY}`))
                    init.signal?.addEventListener('abort', () => controller.error(new Error('aborted')))
                },
            }), { status: 200 }))
            const abort = new AbortController()
            const response = await fetchNative(URL_UNDER_TEST, { body: '{}', signal: abort.signal })
            const reader = response.body!.getReader()
            expect((await reader.read()).done).toBe(false)
            abort.abort()
            await expect(reader.read()).rejects.toThrow('aborted')
            const [entry] = getFetchLogs()
            expect(entry.response).toBe(`partial ${REDACTED_CANARY}`)
            await new Promise((resolve) => setTimeout(resolve, 10))
            expect(unhandled).not.toHaveBeenCalled()
        }
        finally {
            process.off('unhandledRejection', unhandled)
        }
    })
})
