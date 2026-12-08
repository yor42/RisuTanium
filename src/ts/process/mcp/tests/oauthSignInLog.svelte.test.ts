/**
 * L1b (sign-in half): a sign-in driven through the real flow and the real OAuth egress reaches the REAL libraryNativeFetch and
 * fetchNative with the Tauri command and event channel mocked (the harness follows oauthRefreshLog.svelte.test.ts). The
 * exchange body carries the authorization code and the PKCE verifier; the token answer carries an access token, a refresh
 * token and a field the name-based redactor cannot name. No fetch-log entry may exist and no canary may be stored anywhere in
 * the log. A pass says nothing about native behavior.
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
import { addServerRecord } from '../library/mcpServerModel.svelte'
import { resetOAuthStoreForTests } from '../library/mcpOAuthStore'
import { resetSignInForTests, signInServer } from '../library/mcpOAuthSignIn'
import { REDIRECT } from '../library/mcpOAuthFlow'

const invokeMock = vi.mocked(invoke)
const ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const SERVER_URL = 'https://mcp.example.invalid/mcp'
const CANARY_CODE = 'CANARYcode7d1e44b0'
const CANARY_ACCESS = 'CANARYaccess08e4b5c7'
const CANARY_REFRESH = 'CANARYrefresh3b9d71aa'
const CANARY_RESPONSE = 'CANARYresponse9f3a1b7c'

const ANSWERS: Record<string, { status: number, body: unknown, headers?: Record<string, string> }> = {
    'https://mcp.example.invalid/mcp': { status: 401, body: {}, headers: { 'www-authenticate': 'Bearer' } },
    'https://mcp.example.invalid/.well-known/oauth-authorization-server': {
        status: 200,
        body: {
            issuer: 'https://mcp.example.invalid',
            authorization_endpoint: 'https://mcp.example.invalid/authorize',
            token_endpoint: 'https://mcp.example.invalid/token',
            registration_endpoint: 'https://mcp.example.invalid/register',
        },
    },
    'https://mcp.example.invalid/register': { status: 201, body: { client_id: 'client-1' } },
    'https://mcp.example.invalid/token': {
        status: 200,
        body: { access_token: CANARY_ACCESS, token_type: 'Bearer', refresh_token: CANARY_REFRESH, x_session_blob: CANARY_RESPONSE },
    },
}

beforeEach(() => {
    getFetchLogs().length = 0
    invokeMock.mockReset()
    resetOAuthStoreForTests()
    resetSignInForTests()
    dbState.db = {}
    delete (window as { userScriptFetch?: unknown }).userScriptFetch
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    platform.isTauri = true
    resetOAuthStoreForTests()
    resetSignInForTests()
    vi.restoreAllMocks()
})

describe('L1b a sign-in leaves no trace in the fetch log', () => {
    test('no entry exists and no canary of the code, the verifier or the token answer is stored', async () => {
        expect(addServerRecord({ kind: 'http', name: 'Docs server', url: SERVER_URL }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
        const bodies: Record<string, string> = {}
        invokeMock.mockImplementation(async (command: string, args?: unknown) => {
            if (command !== 'streamed_fetch') {
                return ''
            }
            const sent = args as { id: string, url: string, body?: string }
            bodies[sent.url] = Buffer.from(sent.body ?? '', 'base64').toString()
            const answer = ANSWERS[sent.url]
            setTimeout(() => {
                const emit = (frame: Record<string, unknown>) => streamEvents.emit(JSON.stringify({ id: sent.id, ...frame }))
                emit({ type: 'headers', body: { 'content-type': 'application/json', ...(answer?.headers ?? {}) }, status: answer?.status ?? 500 })
                emit({ type: 'chunk', body: Buffer.from(JSON.stringify(answer?.body ?? {})).toString('base64') })
                emit({ type: 'end' })
            }, 0)
            return JSON.stringify({ success: true })
        })

        let opened = ''
        const outcome = await signInServer(ID, {
            confirm: async () => true,
            open: (url) => { opened = url },
            askAddress: async () => `${REDIRECT}?code=${CANARY_CODE}&state=${new URL(opened).searchParams.get('state')}`,
            notice: () => {},
        })
        expect(outcome).toEqual({ ok: true })
        await new Promise((resolve) => setTimeout(resolve, 20))

        // The exchange really carried the code and the verifier, so their absence from the log is meaningful.
        const exchange = new URLSearchParams(bodies['https://mcp.example.invalid/token'])
        expect(exchange.get('code')).toBe(CANARY_CODE)
        const verifier = exchange.get('code_verifier') ?? ''
        expect(verifier).not.toBe('')

        expect(getFetchLogs()).toHaveLength(0)
        const stored = JSON.stringify(getFetchLogs())
        for (const canary of [CANARY_CODE, verifier, CANARY_ACCESS, CANARY_REFRESH, CANARY_RESPONSE]) {
            expect(stored).not.toContain(canary)
        }
    })
})