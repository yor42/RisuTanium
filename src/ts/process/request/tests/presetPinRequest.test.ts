/**
 * The per-preset connection pin and sampler overrides on the real requestChatDataMain: the entry gate's refusals, the
 * destination and key a pinned send uses, the sampler seam in each format's body, and the header filter.
 * Mocked: the transports, platform and Tauri packages and the collaborators the request path does not exercise.
 *
 * Tests whose title starts with guard: pass with or without the change and pin behaviour that must be preserved.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../../storage/database.svelte'
import { LLMFormat } from '../../../model/types'
import '../../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    calls: [] as Array<{ url: string, body: string, headers: Record<string, string> }>,
    replacers: new Set<(formated: unknown, mode: string) => Promise<unknown>>(),
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))

vi.mock('../../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: writable(null),
}))

vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))

function record(url: string, body: unknown, headers?: unknown) {
    let text = ''
    if (typeof body === 'string') { text = body }
    else if (body instanceof Uint8Array || body instanceof ArrayBuffer) { text = new TextDecoder().decode(body) }
    else if (body !== undefined && body !== null) { text = JSON.stringify(body) }
    h.calls.push({ url: String(url), body: text, headers: { ...(headers as Record<string, string> | undefined) } })
}

vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string, init?: { body?: unknown, headers?: unknown }) => {
        record(url, init?.body, (init as { headers?: unknown } | undefined)?.headers)
        return new Response(JSON.stringify({ message: { content: 'ok' } }), { status: 500 })
    }),
    globalFetch: vi.fn(async (url: string, opts?: { body?: unknown, headers?: unknown }) => {
        record(url, opts?.body, (opts as { headers?: unknown } | undefined)?.headers)
        return { ok: false, data: {} }
    }),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async () => ''),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))

vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))

vi.mock('../../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: h.replacers, replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))

vi.mock('../../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))

vi.mock('../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))

vi.mock('../../../storage/database.svelte', async () => {
    const stores = await import('../../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

//#endregion

type Result = { type: string, result: string, noRetry?: boolean, pinRefusal?: string }
type Arg = Record<string, unknown>
let requestChatDataMain: (arg: Arg, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let DBState: { db: Database }
let setPageStorageMode: (typeof import('../../../storage/pageStorageMode'))['setPageStorageMode']

beforeAll(async () => {
    const request = await import('../request')
    requestChatDataMain = request.requestChatDataMain as never
    DBState = (await import('../../../stores.svelte')).DBState as unknown as { db: Database }
    setPageStorageMode = (await import('../../../storage/pageStorageMode')).setPageStorageMode
}, 60000)

const PIN_KEY = 'PINNED-KEY-AAAA'
const GLOBAL_KEY = 'GLOBAL-PROXY-KEY-ZZZZ'
const pinnedConn = { id: 'conn-pin', name: 'pinned', provider: 'reverse_proxy', key: PIN_KEY, url: 'https://pinned.invalid/v1/chat/completions' }
const globalConn = { id: 'conn-global', name: 'global', provider: 'reverse_proxy', key: GLOBAL_KEY, url: 'https://global.invalid/v1/chat/completions' }
const customConn = { id: 'conn-custom', name: 'custom', provider: 'custom', key: 'CUSTOM-KEY-BBBB', url: 'https://custom.invalid/v1/chat/completions' }

function installDb(extra: Record<string, unknown>): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k', claudeAPIKey: 'k',
        google: { accessToken: 'k', projectId: 'proj' }, vertexRegion: 'us-central1', vertexAccessTokenExpires: 4102444800000, vertexAccessToken: 'cached-token',
        vertexClientEmail: 'sa@proj.iam.gserviceaccount.com', vertexPrivateKey: '',
        top_k: 1, top_p: 1, frequencyPenalty: 0, PresensePenalty: 0, reverseProxyOobaArgs: {}, reverseProxyOobaMode: false,
        modelTools: [], customAPIFormat: 0, customProxyRequestModel: 'global-model', forceReplaceUrl: 'http://proxy.test/v1/chat/completions',
        jsonSchemaEnabled: false, jsonSchema: '', extractJson: '', useInstructPrompt: false,
        connections: [pinnedConn, globalConn, customConn], proxyConnectionId: 'conn-global',
        customModels: [{ id: 'xcustom:::c1', name: 'c1', internalId: 'custom-model', url: '', key: '', format: 0, flags: [], tokenizer: 0, connectionId: 'conn-custom' }],
        taskPresets: [{ id: 'tp1', name: 'preset', connectionId: 'conn-pin' }],
        ...extra,
    } as unknown as Database
}

beforeEach(() => {
    h.calls.length = 0
    h.replacers.clear()
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    h.replacers.clear()
})

const messages = () => [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }]

/** A real send (the transports are mocked); a pinned arg is exactly what `requestWithPreset` builds. */
function send(model: string, extra: Arg = {}): Promise<Result> {
    return requestChatDataMain({ formated: messages(), bias: {}, useStreaming: false, noMultiGen: true, tools: [], staticModel: model, ...extra }, 'model', null)
}

const pin = (extra: Record<string, unknown> = {}) => ({ presetId: 'tp1', id: 'conn-pin', ...extra })

const wire = () => h.calls.map((call) => JSON.stringify(call)).join('\n')
const bodyOfCall = (index = 0) => JSON.parse(h.calls[index].body) as Record<string, unknown>

describe('the entry gate: destination and key', () => {
    test('T2.1: a pinned reverse_proxy send goes to the pinned URL with the pinned key and model, never the global proxy', async () => {
        installDb({})

        await send('reverse_proxy', { connectionPin: pin({ proxyRequestModel: 'pinned-model' }) })

        expect(h.calls.map((call) => call.url)).toEqual([pinnedConn.url])
        expect(wire()).toContain(PIN_KEY)
        expect(wire()).not.toContain(GLOBAL_KEY)
        expect(bodyOfCall().model).toBe('pinned-model')
    })

    test('T2.1b: with no proxyRequestModel the global request model is sent to the pinned URL', async () => {
        installDb({})

        await send('reverse_proxy', { connectionPin: pin() })

        expect(h.calls[0].url).toBe(pinnedConn.url)
        expect(bodyOfCall().model).toBe('global-model')
    })

    test('T2.1c: a pinned custom model sends to its pinned connection with that key and its own internal id', async () => {
        installDb({ taskPresets: [{ id: 'tp1', name: 'preset', connectionId: 'conn-custom' }] })

        await send('xcustom:::c1', { connectionPin: pin({ id: 'conn-custom' }) })

        expect(h.calls.map((call) => call.url)).toEqual([customConn.url])
        expect(wire()).toContain('CUSTOM-KEY-BBBB')
        expect(bodyOfCall().model).toBe('custom-model')
    })

    test('T2.1d: a pinned Anthropic-format proxy sends the pinned key in Anthropic form', async () => {
        installDb({})

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: 2, proxyRequestModel: 'claude-x' }) })

        expect(h.calls[0].url).toBe(pinnedConn.url)
        expect(h.calls[0].headers['x-api-key']).toBe(PIN_KEY)
        expect(wire()).not.toContain(GLOBAL_KEY)
        expect(bodyOfCall().model).toBe('claude-x')
    })

    test('T2.1e: a pinned Google-format proxy keeps the pinned key and never the global access token', async () => {
        installDb({})

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: 5, proxyRequestModel: 'gemini-x' }) })

        expect(h.calls.length).toBe(1)
        expect(wire()).toContain(PIN_KEY)
        expect(wire()).not.toContain(GLOBAL_KEY)
        expect(wire()).not.toContain('"k"')
    })

    test('guard: an unpinned reverse_proxy send uses the global proxy connection', async () => {
        installDb({})

        await send('reverse_proxy')

        expect(h.calls[0].url).toBe(globalConn.url)
        expect(wire()).toContain(GLOBAL_KEY)
        expect(wire()).not.toContain(PIN_KEY)
    })
})

describe('the entry gate: refusals send nothing', () => {
    async function refused(model: string, connectionPin: unknown, db: Record<string, unknown> = {}): Promise<Result> {
        installDb(db)
        const out = await send(model, { connectionPin })
        expect(h.calls).toEqual([])
        expect(out.type).toBe('fail')
        expect(out.noRetry).toBe(true)
        return out
    }

    test('T2.4: an empty pinned id (a removed connection) refuses as missing', async () => {
        expect((await refused('reverse_proxy', pin({ id: '' }))).pinRefusal).toBe('missing')
    })

    test('T2.4b: a non-string pinned id refuses as malformed', async () => {
        for (const id of [5, null, {}, false]) {
            expect((await refused('reverse_proxy', pin({ id }))).pinRefusal).toBe('malformed')
        }
    })

    test('T2.4c: a malformed proxyRequestModel or proxyFormat refuses as malformed', async () => {
        expect((await refused('reverse_proxy', pin({ proxyRequestModel: 3 }))).pinRefusal).toBe('malformed')
        expect((await refused('reverse_proxy', pin({ proxyFormat: 1.5 }))).pinRefusal).toBe('malformed')
    })

    test('T2.5: a pin on a model that is neither reverse_proxy nor custom refuses as mismatch', async () => {
        expect((await refused('gpt4o', pin())).pinRefusal).toBe('mismatch')
    })

    test('T2.5b: a pin whose effective format is not pinnable refuses as mismatch', async () => {
        expect((await refused('reverse_proxy', pin({ proxyFormat: 13 }))).pinRefusal).toBe('mismatch')
        expect((await refused('reverse_proxy', pin(), { customAPIFormat: 14 })).pinRefusal).toBe('mismatch')
    })

    test('T2.5c: a connection that no longer exists, or is of another provider, refuses as missing', async () => {
        expect((await refused('reverse_proxy', pin({ id: 'conn-gone' }), { taskPresets: [{ id: 'tp1', name: 'p', connectionId: 'conn-gone' }] })).pinRefusal).toBe('missing')
        expect((await refused('reverse_proxy', pin({ id: 'conn-custom' }), { taskPresets: [{ id: 'tp1', name: 'p', connectionId: 'conn-custom' }] })).pinRefusal).toBe('missing')
    })

    test('T2.6: a live preset that no longer holds the pinned id refuses as replaced', async () => {
        expect((await refused('reverse_proxy', pin(), { taskPresets: [{ id: 'tp1', name: 'p', connectionId: 'conn-global' }] })).pinRefusal).toBe('replaced')
        expect((await refused('reverse_proxy', pin(), { taskPresets: [{ id: 'tp1', name: 'p' }] })).pinRefusal).toBe('replaced')
        expect((await refused('reverse_proxy', pin(), { taskPresets: [] })).pinRefusal).toBe('replaced')
    })

    test('T2.6b: a refusal never falls back to the global setting or the unpinned key', async () => {
        const out = await refused('reverse_proxy', pin({ id: '' }))
        expect(out.result).not.toContain(GLOBAL_KEY)
        expect(wire()).not.toContain(GLOBAL_KEY)
    })
})

describe('the key lease belt', () => {
    test('T2.7: leaseRequestKey refuses a pinned arg with the named error', async () => {
        const { leaseRequestKey, ConnectionPinError } = await import('../secretKey')
        installDb({})

        await expect(leaseRequestKey({ connectionPin: pin() }, 'proxyKey')).rejects.toBeInstanceOf(ConnectionPinError)
        expect(await leaseRequestKey({}, 'proxyKey')).toBe(GLOBAL_KEY)
    })
})

describe('header filter (MC-13480)', () => {
    const headerParams = [['header::X-Extra', 'yes'], ['seed', '7']]

    test('T2.30: a pinned send drops header:: additional parameters and keeps body ones', async () => {
        installDb({ additionalParams: headerParams, applyAdditionalParamsToAll: true })

        await send('reverse_proxy', { connectionPin: pin() })

        expect(h.calls[0].headers['X-Extra']).toBeUndefined()
        expect(bodyOfCall().seed).toBe(7)
    })

    test('guard: an unpinned send keeps header:: additional parameters', async () => {
        installDb({ additionalParams: headerParams, applyAdditionalParamsToAll: true })

        await send('reverse_proxy')

        expect(h.calls[0].headers['X-Extra']).toBe('yes')
    })

    test('T2.30b: the Anthropic builder under a pin drops header:: pairs', async () => {
        installDb({ additionalParams: headerParams, applyAdditionalParamsToAll: true })

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: 2, proxyRequestModel: 'claude-x' }) })

        expect(h.calls[0].headers['X-Extra']).toBeUndefined()
        expect(h.calls[0].headers['x-api-key']).toBe(PIN_KEY)
    })

    test('T2.30c: the Google builder under a pin drops header:: pairs', async () => {
        installDb({ additionalParams: headerParams, applyAdditionalParamsToAll: true })

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: 5, proxyRequestModel: 'gemini-x' }) })

        expect(h.calls[0].headers['X-Extra']).toBeUndefined()
    })
})

describe('header filter: the pinned custom model and the builders (MC-13480)', () => {
    const customParams = 'header::X-Model-Token=m1\nfoo=bar'
    const customModel = (extra: Record<string, unknown> = {}) => [{ id: 'xcustom:::c1', name: 'c1', internalId: 'custom-model', url: '', key: '', format: 0, flags: [], tokenizer: 0, connectionId: 'conn-custom', params: customParams, ...extra }]

    test('T2.30d: a pinned custom model drops its own header:: parameter lines and keeps its body lines', async () => {
        installDb({ customModels: customModel(), taskPresets: [{ id: 'tp1', name: 'preset', connectionId: 'conn-custom' }] })

        await send('xcustom:::c1', { connectionPin: pin({ id: 'conn-custom' }) })

        expect(h.calls.map((call) => call.url)).toEqual([customConn.url])
        expect(h.calls[0].headers['X-Model-Token']).toBeUndefined()
        expect(wire()).not.toContain('m1')
        expect(bodyOfCall().foo).toBe('bar')
    })

    test('guard: an unpinned custom model send keeps its own header:: parameter lines (passes with or without the filter)', async () => {
        installDb({ customModels: customModel({ url: 'https://own.invalid/v1/chat/completions', key: 'OWN-KEY' }) })

        await send('xcustom:::c1')

        expect(h.calls[0].headers['X-Model-Token']).toBe('m1')
        expect(bodyOfCall().foo).toBe('bar')
    })

    test('T2.30e: a pinned send drops a stored Cookie header:: line', async () => {
        installDb({ additionalParams: [['header::Cookie', 'session=abc'], ['seed', '7']], applyAdditionalParamsToAll: true })

        await send('reverse_proxy', { connectionPin: pin() })

        expect(wire()).not.toContain('session=abc')
        expect(bodyOfCall().seed).toBe(7)
    })

    test('T2.30f: a pinned Anthropic send keeps the builder beta and drops a stored anthropic-beta header:: line', async () => {
        installDb({ additionalParams: [['header::anthropic-beta', 'custom-beta']], applyAdditionalParamsToAll: true, claude1HourCaching: true })

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: 2, proxyRequestModel: 'claude-x' }) })

        expect(h.calls[0].headers['anthropic-beta']).toContain('extended-cache-ttl-2025-04-11')
        expect(h.calls[0].headers['anthropic-beta']).not.toContain('custom-beta')
    })

    test('guard: an unpinned Anthropic send keeps the stored anthropic-beta header:: line', async () => {
        installDb({ additionalParams: [['header::anthropic-beta', 'custom-beta']], applyAdditionalParamsToAll: true, claude1HourCaching: true, customAPIFormat: 2 })

        await send('reverse_proxy')

        expect(h.calls[0].headers['anthropic-beta']).toBe('custom-beta')
    })

    test('guard: an unpinned Google send keeps header:: pairs', async () => {
        installDb({ additionalParams: [['header::X-Extra', 'yes']], applyAdditionalParamsToAll: true, customAPIFormat: 5 })

        await send('reverse_proxy')

        expect(h.calls[0].headers['X-Extra']).toBe('yes')
    })
})

describe('sampler overrides', () => {
    test('T2.21: parameterOverrides replace the global sampler values in an OpenAI-compatible body', async () => {
        installDb({ top_p: 1 })

        await send('gpt4o', { parameterOverrides: { top_p: 0.4, frequency_penalty: 0.5 } })

        const body = bodyOfCall()
        expect(body.top_p).toBe(0.4)
        expect(body.frequency_penalty).toBe(0.5)
    })

    test('guard: without overrides the global sampler values are sent', async () => {
        installDb({ top_p: 0.9 })

        await send('gpt4o')

        expect(bodyOfCall().top_p).toBe(0.9)
    })

    test('T2.22: an override applies only to a parameter the model lists', async () => {
        installDb({})

        await send('o3-pro', { parameterOverrides: { top_p: 0.4 } })

        expect('top_p' in bodyOfCall()).toBe(false)
    })

    test('T2.23: parameterOverrides reach a pinned Anthropic body', async () => {
        installDb({})

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: 2, proxyRequestModel: 'claude-3-5-sonnet-latest' }), parameterOverrides: { top_p: 0.3 } })

        expect(bodyOfCall().top_p).toBe(0.3)
    })

    test('T2.24: thinkingOverrides replace the global thinking type for Anthropic', async () => {
        installDb({ thinkingType: 'off' })

        await send('claude-3-7-sonnet-latest', { thinkingOverrides: { thinkingType: 'budget' }, parameterOverrides: { thinking_tokens: 2048 }, maxTokens: 4096 })

        expect((bodyOfCall().thinking as { type?: string } | undefined)?.type).toBe('enabled')
    })

    test('T2.24b: without thinkingOverrides the global thinking type decides', async () => {
        installDb({ thinkingType: 'off' })

        await send('claude-3-7-sonnet-latest', { maxTokens: 4096 })

        expect(bodyOfCall().thinking).toBeUndefined()
    })

    test('T2.25: a zero top_k override with ignoreTopKIfZero drops the key', async () => {
        installDb({ top_k: 5 })

        await send('gemini-2.5-flash', { parameterOverrides: { top_k: 0 } })

        expect('topK' in (bodyOfCall().generation_config as object)).toBe(false)
    })
})

describe('own-server reasoning settings under a pin', () => {
    const ticked = { reasoningEffort: 2, verbosity: 0, customApiReasoning: ['reasoning_effort', 'verbosity'] }

    test('the pinned format decides: an OpenAI pin sends them although the global format is Anthropic', async () => {
        installDb({ ...ticked, customAPIFormat: LLMFormat.Anthropic })

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: LLMFormat.OpenAICompatible }) })

        expect(bodyOfCall().reasoning_effort).toBe('high')
    })

    test('an Anthropic pin does not get them although the global format is OpenAI', async () => {
        installDb({ ...ticked, customAPIFormat: LLMFormat.OpenAICompatible })

        await send('reverse_proxy', { connectionPin: pin({ proxyFormat: LLMFormat.Anthropic }) })

        expect(JSON.stringify(bodyOfCall())).not.toMatch(/reasoning_effort|verbosity/)
    })
})

describe('usage label', () => {
    test('T2.28: a pinned proxy is labelled by the pinned model; the global label is unchanged', async () => {
        const { usageModelKey } = await import('../../../usage/usageCapture')

        expect(usageModelKey('reverse_proxy', { customProxyRequestModel: 'global-m' }, 'pm')).toBe('reverse_proxy>pm')
        expect(usageModelKey('reverse_proxy', { customProxyRequestModel: 'global-m' })).toBe('reverse_proxy>global-m')
    })
})
