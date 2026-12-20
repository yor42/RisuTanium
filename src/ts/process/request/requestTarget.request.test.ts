/**
 * B-T4p: what the request path sends per route is what it sent before `requestTargetIdentity` fed it, and the same values are
 * the identity's. Drives the real `requestChatData` with the transports replaced by recorders; mocked transports say nothing
 * about a native backend. These are compatibility guards (the literal half passes on the base too), except the unknown-custom-model test (the send went to api.openai.com) and the Google/Vertex no-connection tests (the send went to Google's default host with the global credentials) and the with-connection tests (the global Vertex token, or the global Gemini key for a blank connection key, went to the route's own host), which are regression reproducers that fail on the base. The mutants "the request
 * uses the model-info format for reverse_proxy" and "an unknown custom model gets '' as its url" turn them red.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { writable } from 'svelte/store'
import type { Database } from '../../storage/database.svelte'
import '../../polyfill'

const h = vi.hoisted(() => ({ calls: [] as Array<{ via: string, url: string, headers: Record<string, string>, body: string }> }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    DBState: { db: {} },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: writable(null),
}))
vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(),
}))

function record(via: string, url: string, headers: unknown, body: unknown) {
    const normalized: Record<string, string> = {}
    if (headers instanceof Headers) {
        headers.forEach((value, key) => { normalized[key.toLowerCase()] = value })
    } else if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
        for (const [key, value] of Object.entries(headers)) { normalized[key.toLowerCase()] = String(value) }
    }
    let text = ''
    if (typeof body === 'string') { text = body }
    else if (body instanceof Uint8Array || body instanceof ArrayBuffer) { text = new TextDecoder().decode(body) }
    else if (body !== undefined && body !== null) { text = JSON.stringify(body) }
    h.calls.push({ via, url: String(url), headers: normalized, body: text })
}

vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(async (url: string, init?: { headers?: unknown, body?: unknown }) => {
        record('fetchNative', url, init?.headers, init?.body)
        if (String(url).startsWith('https://oauth2.googleapis.com/token')) { return new Response(JSON.stringify({ access_token: 'GLOBAL-VERTEX-TOKEN' }), { status: 200 }) }
        return new Response(JSON.stringify({ message: { content: 'ok' } }), { status: 500 })
    }),
    globalFetch: vi.fn(async (url: string, opts?: { headers?: unknown, body?: unknown }) => {
        record('globalFetch', url, opts?.headers, opts?.body)
        return { ok: false, data: {} }
    }),
    addFetchLog: vi.fn(), textifyReadableStream: vi.fn(async () => ''),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))
vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
    saveInlayedSignature: vi.fn(), setInlayAsset: vi.fn(),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../mcp/mcp', () => ({ getTools: vi.fn(async () => []), callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../util', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../util')>()), sleep: async () => {} }))
vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: object }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined),
    }
})

import { language } from '../../../lang'
import { requestTargetIdentity, type RequestTargetDb } from './requestTarget'

type Result = { type: string, result: unknown }
let requestChatData: (arg: Record<string, unknown>, model: string, abortSignal?: AbortSignal | null) => Promise<Result>
let DBState: { db: Database }

beforeAll(async () => {
    requestChatData = (await import('./request')).requestChatData as never
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: Database }
})

function installDb(extra: Record<string, unknown>): void {
    DBState.db = {
        characters: [], enabledModules: [], modules: [], templateDefaultVariables: '', fallbackModels: {}, requestRetrys: 0, banCharacterset: [],
        aiModel: 'gpt4o', subModel: 'gpt4o', maxResponse: 100, temperature: 80, maxContext: 4000, username: 'GlobalUser', personas: [], selectedPersona: 0,
        seperateModelsForAxModels: false, seperateModels: {}, globalChatVariables: {}, additionalParams: [],
        cipherChat: false, newOAIHandle: false, useStreaming: false, openAIKey: 'k', openrouterKey: 'k', nanogptKey: 'k',
        instructChatTemplate: 'chatml', localStopStrings: ['{{char}}:', '{{user}}:'], OaiCompAPIKeys: {}, modelTools: [],
        openrouterRequestModel: 'x/y', nanogptRequestModel: 'n/m', customProxyRequestModel: 'proxy-m', customAPIFormat: 0,
        ollamaCloudModel: 'cloud-m', ollamaModel: 'local-m', ollamaURL: 'http://ollama.test', ollamaThinkingMode: 'default',
        connections: [
            { id: 'c-proxy', name: 'Proxy', provider: 'reverse_proxy', key: 'pk', url: 'http://proxy.test/v1/chat/completions' },
            { id: 'c-custom', name: 'Custom', provider: 'custom', key: 'ck', url: 'http://custom.test/v1/chat/completions' },
        ],
        proxyConnectionId: 'c-proxy',
        customModels: [
            { id: 'xcustom:::c1', name: 'c1', internalId: 'c-model', format: 0, connectionId: 'c-custom', flags: [], tokenizer: 0, params: '' },
            { id: 'xcustom:::bare', name: 'bare', internalId: 'b-model', format: 0, flags: [], tokenizer: 0, params: '' },
            { id: 'xcustom:::gbare', name: 'gbare', internalId: 'g-model', format: 5, flags: [], tokenizer: 0, params: '' },
            { id: 'xcustom:::vbare', name: 'vbare', internalId: 'v-model', format: 6, flags: [], tokenizer: 0, params: '' },
        ],
        ...extra,
    } as unknown as Database
}

const messages = () => [{ role: 'system', content: 'ORIG' }, { role: 'user', content: 'hi' }]

async function ask(aiModel: string) {
    h.calls.length = 0
    DBState.db.aiModel = aiModel
    const result = await requestChatData({ formated: messages(), bias: {}, useStreaming: false, noMultiGen: true, tools: [] }, 'model', null)
        .catch(() => ({ type: 'threw', result: '' }) as Result)
    return { result, calls: [...h.calls] }
}

const sentModel = (call: { body: string }): unknown => {
    try {
        return (JSON.parse(call.body) as { model?: unknown }).model
    } catch {
        return undefined
    }
}

beforeEach(() => {
    h.calls.length = 0
    installDb({})
})

describe('requests per route match literals and the identity', () => {
    test('reverse_proxy: the proxy connection url and request model go out, and they are the identity', async () => {
        const { calls } = await ask('reverse_proxy')
        const identity = requestTargetIdentity('reverse_proxy', DBState.db as unknown as RequestTargetDb)
        expect(calls.length).toBeGreaterThan(0)
        expect(calls[0].url).toBe('http://proxy.test/v1/chat/completions')
        expect(sentModel(calls[0])).toBe('proxy-m')
        expect(identity).toMatchObject({ internalID: 'proxy-m', url: 'http://proxy.test/v1/chat/completions', usageKey: 'reverse_proxy>proxy-m' })
    })

    test('reverse_proxy in the Anthropic format goes out as that format, not as the model list format', async () => {
        installDb({ customAPIFormat: 2 })
        const { calls } = await ask('reverse_proxy')
        expect(calls.length).toBeGreaterThan(0)
        expect(calls[0].headers['x-api-key']).toBe('pk')
        expect(requestTargetIdentity('reverse_proxy', DBState.db as unknown as RequestTargetDb).format).toBe(2)
    })

    test('a known custom model goes to its connection url with its own request id', async () => {
        const { calls } = await ask('xcustom:::c1')
        expect(calls.length).toBeGreaterThan(0)
        expect(calls[0].url).toBe('http://custom.test/v1/chat/completions')
        expect(sentModel(calls[0])).toBe('c-model')
        expect(requestTargetIdentity('xcustom:::c1', DBState.db as unknown as RequestTargetDb))
            .toMatchObject({ internalID: 'c-model', url: 'http://custom.test/v1/chat/completions' })
    })

    test('a known custom model without a connection sends to the relative path, never a provider default host', async () => {
        const { calls } = await ask('xcustom:::bare')
        expect(requestTargetIdentity('xcustom:::bare', DBState.db as unknown as RequestTargetDb).url).toBe('')
        for (const call of calls) {
            expect(call.url).not.toMatch(/^https?:\/\//)
        }
    })

    // Regression reproducers: on the base the Google builder tested only `if(arg.customURL)`, so an empty url went to Google's
    // default host (GoogleCloud: with the global Google connection's key; Vertex: after minting a token from the global Vertex
    // account). The global credentials are real connections here, so a leak shows as a call to googleapis.com.
    const PEM = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const globals = (extra: Record<string, unknown> = {}) => ({
        vertexClientEmail: 'sa@proj.iam.gserviceaccount.com', vertexRegion: 'us-central1', google: { accessToken: '', projectId: 'proj' },
        connections: [
            { id: 'c-proxy', name: 'Proxy', provider: 'reverse_proxy', key: 'pk', url: '' },
            { id: 'g-glob', name: 'G', provider: 'google', key: 'GLOBAL-GOOGLE-KEY', url: '' },
            { id: 'v-glob', name: 'V', provider: 'vertex', key: PEM, url: '' },
        ],
        ...extra,
    })
    const leaked = (calls: Array<{ url: string, headers: Record<string, string> }>) => calls.filter((c) =>
        /googleapis.com/.test(c.url) || c.url.includes('GLOBAL-GOOGLE-KEY') || (c.headers['authorization'] ?? '').includes('GLOBAL-VERTEX-TOKEN'))

    test.each<[string, string]>([
        ['GoogleCloud', 'xcustom:::gbare'],
        ['Vertex', 'xcustom:::vbare'],
    ])('a known %s-format custom model without a connection is refused before any key read or network call', async (_label, aiModel) => {
        installDb(globals())
        const { result, calls } = await ask(aiModel)
        expect(leaked(calls)).toEqual([])
        expect(calls).toEqual([])
        expect(result).toMatchObject({ type: 'fail', noRetry: true, result: language.utility.customModelNoConnection })
    })

    test.each<[string, number]>([['GoogleCloud', 5], ['Vertex', 6]])('a reverse proxy in the %s format without a connection is refused the same way', async (_label, format) => {
        installDb(globals({ customAPIFormat: format, proxyConnectionId: '' }))
        const { result, calls } = await ask('reverse_proxy')
        expect(leaked(calls)).toEqual([])
        expect(calls).toEqual([])
        expect(result).toMatchObject({ type: 'fail', noRetry: true, result: language.utility.customModelNoConnection })
    })

    // Compatibility guard (passes before and after): the refusal never touches an ordinary Gemini model.
    test('an ordinary Gemini model still goes to Google with the global Google key', async () => {
        installDb(globals())
        const { calls } = await ask('gemini-2.5-flash')
        expect(calls.some((c) => c.url.startsWith('https://generativelanguage.googleapis.com/') && c.url.includes('key=GLOBAL-GOOGLE-KEY'))).toBe(true)
    })

    test('a Google-format custom model with a connection still goes to that connection with its key', async () => {
        installDb({
            google: { accessToken: '', projectId: 'proj' },
            connections: [{ id: 'c-g', name: 'G', provider: 'custom', key: 'conn-key', url: 'http://g.test/v1beta' }],
            customModels: [{ id: 'xcustom:::g1', name: 'g1', internalId: 'g-model', format: 5, connectionId: 'c-g', flags: [], tokenizer: 0, params: '' }],
        })
        const { calls } = await ask('xcustom:::g1')
        expect(calls.length).toBeGreaterThan(0)
        expect(calls[0].url).toContain('http://g.test/v1beta/models/g-model:generateContent')
        expect(calls[0].url).toContain('key=conn-key')
    })

    // Regression reproducer: on the base a Vertex-format route WITH a connection minted a token from the global Vertex account
    // and sent it as a Bearer header to the connection's own host.
    test.each<[string, Record<string, unknown>, string]>([
        ['custom model', {}, 'xcustom:::v1'],
        ['reverse proxy', { customAPIFormat: 6, proxyConnectionId: 'c-v' }, 'reverse_proxy'],
    ])('a Vertex-format %s with a connection sends only its own key to its host, never the global Vertex token', async (_label, extra, aiModel) => {
        installDb({
            vertexClientEmail: 'sa@proj.iam.gserviceaccount.com', vertexRegion: 'us-central1', google: { accessToken: '', projectId: 'proj' },
            connections: [
                { id: 'c-v', name: 'V', provider: aiModel === 'reverse_proxy' ? 'reverse_proxy' : 'custom', key: 'conn-key', url: 'http://v.test/v1beta' },
                { id: 'v-glob', name: 'Global', provider: 'vertex', key: PEM, url: '' },
            ],
            customModels: [{ id: 'xcustom:::v1', name: 'v1', internalId: 'v-model', format: 6, connectionId: 'c-v', flags: [], tokenizer: 0, params: '' }],
            ...extra,
        })
        const { calls } = await ask(aiModel)
        const sent = calls.filter((c) => c.url.startsWith('http://v.test/'))
        expect(sent.length).toBeGreaterThan(0)
        expect(sent[0].url).toContain('key=conn-key')
        expect(calls.filter((c) => c.url.includes('oauth2.googleapis.com'))).toEqual([])
        for (const c of calls) {
            expect(c.headers['authorization'] ?? '').not.toContain('GLOBAL-VERTEX-TOKEN')
        }
    })

    // Regression reproducer: on the base a Google- or Vertex-format route with a connection url and a blank connection key sent
    // the global Gemini key as ?key= to its own host.
    test.each<[string, number, string]>([
        ['custom model', 5, 'xcustom:::k1'], ['custom model', 6, 'xcustom:::k1'],
        ['reverse proxy', 5, 'reverse_proxy'], ['reverse proxy', 6, 'reverse_proxy'],
    ])('a %s (format %i) with a blank connection key never sends the global Gemini key to its own host', async (_label, format, aiModel) => {
        installDb({
            vertexClientEmail: 'sa@proj.iam.gserviceaccount.com', vertexRegion: 'us-central1', google: { accessToken: '', projectId: 'proj' },
            customAPIFormat: format, proxyConnectionId: 'c-k',
            connections: [
                { id: 'c-k', name: 'K', provider: aiModel === 'reverse_proxy' ? 'reverse_proxy' : 'custom', key: '', url: 'http://k.test/v1beta' },
                { id: 'g-glob', name: 'G', provider: 'google', key: 'GLOBAL-GOOGLE-KEY', url: '' },
                { id: 'v-glob', name: 'V', provider: 'vertex', key: PEM, url: '' },
            ],
            customModels: [{ id: 'xcustom:::k1', name: 'k1', internalId: 'k-model', format, connectionId: 'c-k', flags: [], tokenizer: 0, params: '' }],
        })
        const { calls } = await ask(aiModel)
        expect(calls.filter((c) => c.url.startsWith('http://k.test/')).length).toBeGreaterThan(0)
        expect(leaked(calls)).toEqual([])
        for (const c of calls) {
            expect(c.url).not.toContain('GLOBAL-GOOGLE-KEY')
        }
    })

    test('an unknown custom model is refused before any network call, with no provider or global-model fallback', async () => {
        const { result, calls } = await ask('xcustom:::ghost')
        expect(requestTargetIdentity('xcustom:::ghost', DBState.db as unknown as RequestTargetDb).url).toBeUndefined()
        expect(calls).toEqual([])
        expect(result).toMatchObject({ type: 'fail', noRetry: true, result: language.utility.customModelNotFound })
    })

    test.each<[string, string, string]>([
        ['openrouter', 'x/y', 'openrouter>x/y'],
        ['nanogpt', 'n/m', 'nanogpt>n/m'],
    ])('%s goes out with its routed request model, and the usage key names it', async (aiModel, requestModel, usageKey) => {
        const { calls } = await ask(aiModel)
        expect(calls.length).toBeGreaterThan(0)
        expect(sentModel(calls[0])).toBe(requestModel)
        expect(requestTargetIdentity(aiModel, DBState.db as unknown as RequestTargetDb).usageKey).toBe(usageKey)
    })

    test('a plain model keeps the model list id', async () => {
        const { calls } = await ask('gpt4o')
        expect(calls.length).toBeGreaterThan(0)
        expect(sentModel(calls[0])).toBe(requestTargetIdentity('gpt4o', DBState.db as unknown as RequestTargetDb).internalID)
    })
})
