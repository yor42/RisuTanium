/**
 * libraryNativeFetch with log: false keeps a request out of the in-app fetch log: no entry exists, so neither
 * a header value, a form body nor a response field the name-based redactor cannot name is ever stored.
 *
 * Drives the REAL libraryNativeFetch, fetchNative and getFetchLogs; the Tauri command and event channel are
 * mocks (the harness follows globalApi.requestLogRedact.svelte.test.ts), so a pass says nothing about native
 * behaviour. Tests whose title starts with guard: pass with or without the change.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

// A vault that returns the synthetic key for any envelope and never answers a wrap, so a typed key stays pending.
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

const platform = vi.hoisted(() => ({ isTauri: true }))
const dbState = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platform.isTauri },
    isNodeServer: false,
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

const streamEvents = vi.hoisted(() => ({ emit: (_payload: string) => {} }))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async (_name: string, callback: (event: { payload: string }) => void) => {
        streamEvents.emit = (payload: string) => callback({ payload })
        return vi.fn()
    }),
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

import { invoke } from '@tauri-apps/api/core'

vi.mock('src/ts/network/privateNetworkConsent', () => ({
    getAllowPrivate: vi.fn(async () => false),
}))

import { getFetchLogs } from 'src/ts/globalApi.svelte'
import { libraryNativeFetch } from 'src/ts/network/untrustedFetch'

const invokeMock = vi.mocked(invoke)
const CANARY_RESPONSE = 'CANARYresponse9f3a1b7c'
const CANARY_HEADER = 'CANARYheader5d2e8f40'
const CANARY_BODY = 'CANARYbody77c1d0aa'
const URL_TOKEN = 'https://auth.example.invalid/token'

beforeEach(() => {
    getFetchLogs().length = 0
    invokeMock.mockReset()
    delete (window as { userScriptFetch?: unknown }).userScriptFetch
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    platform.isTauri = true
    vi.restoreAllMocks()
})

async function runTokenRequest(policy: Parameters<typeof libraryNativeFetch>[2]) {
    invokeMock.mockImplementation(async (command: string) => (
        command === 'streamed_fetch' ? JSON.stringify({ success: true }) : ''
    ))
    const pending = libraryNativeFetch(URL_TOKEN, {
        method: 'POST',
        headers: { 'X-Canary': CANARY_HEADER, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&x_note=${CANARY_BODY}`,
        signal: new AbortController().signal,
    }, policy)
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('streamed_fetch', expect.anything()))
    const id = (invokeMock.mock.calls[0][1] as { id: string }).id
    const send = (frame: Record<string, unknown>) => streamEvents.emit(JSON.stringify({ id, ...frame }))
    const chunk = JSON.stringify({ access_token: 'x', token_type: 'Bearer', x_session_blob: CANARY_RESPONSE })
    send({ type: 'headers', body: {}, status: 200 })
    send({ type: 'chunk', body: Buffer.from(chunk).toString('base64') })
    send({ type: 'end' })
    const response = await pending
    expect(await response.text()).toBe(chunk)
    return invokeMock.mock.calls[0][1] as { policy: unknown }
}

describe('L1 log: false', () => {
    test('no fetch-log entry exists and no canary is stored anywhere in the log', async () => {
        const sent = await runTokenRequest({ allowPrivate: false, redactHeaders: ['Authorization'], log: false })
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(sent.policy).toEqual({ allowPrivate: false, sameOriginRedirects: true })
        expect(getFetchLogs()).toHaveLength(0)
        const stored = JSON.stringify(getFetchLogs())
        for (const canary of [CANARY_RESPONSE, CANARY_HEADER, CANARY_BODY]) {
            expect(stored).not.toContain(canary)
        }
    })

    test('guard: without log: false the response field is stored, so the canary check above can fail', async () => {
        await runTokenRequest({ allowPrivate: false })
        await vi.waitFor(() => expect(getFetchLogs()[0]?.response).toContain(CANARY_RESPONSE))
        expect(getFetchLogs()).toHaveLength(1)
    })
})
