/**
 * L1b (owner half): a refresh driven through the real token owner and the real OAuth egress reaches the REAL libraryNativeFetch
 * and fetchNative with the Tauri command and event channel mocked (the harness follows globalApi.requestLogRedact.svelte.test.ts).
 * The refresh body carries the refresh token and the client secret; the response carries an access token and a field the
 * name-based redactor cannot name. No fetch-log entry may exist and no canary may be stored anywhere in the log. A pass says
 * nothing about native behaviour.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

// A vault that returns a synthetic key for any envelope and never answers a wrap, so a typed value stays pending and is served at once.
vi.mock('src/ts/android/keyVault', () => ({
    unwrapKey: vi.fn(async () => ({ ok: true, value: 'sk-test-WRAPPED0000wxyz' })),
    wrapKey: vi.fn(() => new Promise(() => {})),
    watchdogFired: () => false,
}))

vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))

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
    DBState: dbState,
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
vi.mock('src/ts/network/mcpServerNetworkConsent', () => ({
    hasServerLanConsent: vi.fn(async () => false),
}))

import { getFetchLogs } from 'src/ts/globalApi.svelte'
import { addServerRecord, writeServerRecord } from '../library/mcpServerModel.svelte'
import { bearerFor, resetOAuthStoreForTests } from '../library/mcpOAuthStore'

const invokeMock = vi.mocked(invoke)
const ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const SERVER_URL = 'https://mcp.example.invalid/mcp'
const TOKEN_URL = 'https://auth.example.invalid/token'
const CANARY_REFRESH = 'CANARYrefresh3b9d71aa'
const CANARY_SECRET = 'CANARYsecret61f0c2de'
const CANARY_ACCESS = 'CANARYaccess08e4b5c7'
const CANARY_RESPONSE = 'CANARYresponse9f3a1b7c'

beforeEach(() => {
    getFetchLogs().length = 0
    invokeMock.mockReset()
    resetOAuthStoreForTests()
    dbState.db = {}
    delete (window as { userScriptFetch?: unknown }).userScriptFetch
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    platform.isTauri = true
    resetOAuthStoreForTests()
    vi.restoreAllMocks()
})

describe('L1b an owner refresh leaves no trace in the fetch log', () => {
    test('no entry exists and no canary of the refresh request or the token response is stored', async () => {
        expect(addServerRecord({ kind: 'http', name: 'Docs server', url: SERVER_URL }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
        expect(writeServerRecord(ID, {
            oauth: { url: SERVER_URL, clientId: 'client-1', tokenUrl: TOKEN_URL, at: 5 },
            values: { refresh: CANARY_REFRESH, clientSecret: CANARY_SECRET },
        }, 'oauth-write').ok).toBe(true)
        invokeMock.mockImplementation(async (command: string) => (
            command === 'streamed_fetch' ? JSON.stringify({ success: true }) : ''
        ))
        const source = bearerFor(ID, SERVER_URL)
        if (source === null) {
            throw new Error('no bearer source')
        }

        const pending = source.current(new AbortController().signal)
        await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('streamed_fetch', expect.anything()))
        const sent = invokeMock.mock.calls[0][1] as { id: string, url: string, body?: string }
        expect(sent.url).toBe(TOKEN_URL)
        // The request really carried the secrets, so their absence from the log is meaningful.
        const wireBody = Buffer.from(sent.body ?? '', 'base64').toString()
        expect(wireBody).toContain(CANARY_REFRESH)
        expect(wireBody).toContain(CANARY_SECRET)
        const emit = (frame: Record<string, unknown>) => streamEvents.emit(JSON.stringify({ id: sent.id, ...frame }))
        const chunk = JSON.stringify({ access_token: CANARY_ACCESS, token_type: 'Bearer', x_session_blob: CANARY_RESPONSE })
        emit({ type: 'headers', body: { 'content-type': 'application/json' }, status: 200 })
        emit({ type: 'chunk', body: Buffer.from(chunk).toString('base64') })
        emit({ type: 'end' })

        expect(await pending).toEqual({ token: CANARY_ACCESS })
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(getFetchLogs()).toHaveLength(0)
        const stored = JSON.stringify(getFetchLogs())
        for (const canary of [CANARY_REFRESH, CANARY_SECRET, CANARY_ACCESS, CANARY_RESPONSE]) {
            expect(stored).not.toContain(canary)
        }
    })
})
