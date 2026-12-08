import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
    reentry: false,
    reentryDuringRead: false,
}))

vi.mock('../../../connections/keyAccess', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../../connections/keyAccess')>()
    return {
        ...actual,
        connectionNeedsReentry: (conn: Parameters<typeof actual.connectionNeedsReentry>[0]) => h.reentry || actual.connectionNeedsReentry(conn),
        // A permanent unwrap failure found during the read: the key comes back empty and the re-entry state turns true.
        connectionKey: async (conn: Parameters<typeof actual.connectionKey>[0]) => {
            const key = await actual.connectionKey(conn)
            if (h.reentryDuringRead) {
                h.reentry = true
                return ''
            }
            return key
        },
    }
})

vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(),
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
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('../../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    bodyIntercepterStore: [],
}))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../alert', () => ({ alertError: vi.fn() }))
vi.mock('../../files/inlays', () => ({
    saveInlayedSignature: vi.fn(),
    setInlayAsset: vi.fn(),
    writeInlayImage: vi.fn(),
    supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../../model/modelData/modelDataStore', () => ({
    startModelData: vi.fn(),
    refreshModelDataNow: vi.fn(),
    loadProviderLists: vi.fn(),
    saveProviderLists: vi.fn(async () => {}),
}))

import { globalFetch } from '../../../globalApi.svelte'
import { slotConnection, type Connection } from '../../../connections/connections'
import { getModelInfo, LLMModels } from '../../../model/modellist'
import { LLMFormat } from '../../../model/types'
import { leaseArgKey, type KeyFieldId } from '../../request/secretKey'
import { requestOpenAI } from '../../request/openAI/requests'
import type { RequestDataArgumentExtended } from '../../request/request'
import { runApprovalJudge } from '../approvalJudge'
import {
    joinChatCompletions,
    openAICompatibleRoute,
    originOf,
    pinOf,
    readRouteKey,
    routeMatchesPin,
    validateJudgeUrl,
    GENERATION_KEYS,
    WIRE_ALIASES,
    type JudgeRoute,
    type RouteDb,
} from '../approvalJudgeRoute'

/**
 * The resolver is pinned to what `requestOpenAI` actually sends at a fixed database: the captured URL, wire model and
 * Authorization key per model kind. Mocked: the transport, which answers with a refused head after the request is
 * captured, so a passing test says nothing about what a provider does with the request.
 */

const globalFetchMock = vi.mocked(globalFetch)

const conn = (id: string, provider: string, key: string, url?: string): Connection => ({ id, name: id, provider: provider as Connection['provider'], key, ...(url === undefined ? {} : { url }) })

function baseDb(): Record<string, unknown> {
    return {
        connections: [
            conn('c-openai', 'openai', 'k-openai'),
            conn('c-or', 'openrouter', 'k-or'),
            conn('c-nano', 'nanogpt', 'k-nano'),
            conn('c-deep', 'oaicomp:deepinfra', 'k-deep'),
            conn('c-proxy', 'reverse_proxy', 'k-proxy', 'https://proxy.example.invalid/v1'),
            conn('c-custom', 'custom', 'k-custom', 'https://custom.example.invalid:8443/api/chat/completions'),
        ],
        proxyConnectionId: 'c-proxy',
        customModels: [{ id: 'xcustom:::abc', internalId: 'my-model', format: LLMFormat.OpenAICompatible, tokenizer: 0, name: 'abc', params: '', flags: [], connectionId: 'c-custom' }],
        customAPIFormat: LLMFormat.OpenAICompatible,
        customProxyRequestModel: 'gpt4o',
        openrouterRequestModel: 'vendor/model-x',
        nanogptRequestModel: 'nano-model',
        nanogptProvider: '',
        nanogptUseSubscriptionEndpoint: false,
        autofillRequestUrl: true,
        reverseProxyOobaMode: false,
        gptVisionQuality: 'low',
        additionalParams: [],
        modelTools: [],
        requestRetrys: 0,
        temperature: 70,
        top_p: 0.9,
    }
}

beforeEach(() => {
    for (const key of Object.keys(h.db)) { delete h.db[key] }
    Object.assign(h.db, baseDb())
    h.reentry = false
    h.reentryDuringRead = false
    globalFetchMock.mockReset()
    globalFetchMock.mockResolvedValue({ ok: false, data: 'refused', headers: {}, status: 500 })
})

const asDb = (): RouteDb => h.db as unknown as RouteDb

interface Captured { url: string, model: string, headers: Record<string, string>, bodyKeys: string[] }

/** One chat request of `aiModel`, set up the way the format dispatcher sets it up, captured at the transport. */
async function chatCapture(aiModel: string): Promise<Captured> {
    const arg: Record<string, unknown> = {
        formated: [{ role: 'user', content: 'hello' }],
        aiModel,
        modelInfo: getModelInfo(aiModel),
        maxTokens: 100,
        mode: 'model',
        useStreaming: false,
        bias: {},
        biasString: [],
    }
    const targ = arg as unknown as RequestDataArgumentExtended
    if (aiModel === 'reverse_proxy') {
        targ.modelInfo.internalID = h.db.customProxyRequestModel as string
        targ.modelInfo.format = h.db.customAPIFormat as LLMFormat
        targ.customURL = slotConnection(asDb(), 'proxyKey')?.url ?? ''
        await leaseArgKey(targ, 'proxyKey')
    }
    if (aiModel.startsWith('xcustom:::')) {
        targ.customURL = slotConnection(asDb(), `customModels:${aiModel}`)?.url ?? ''
        await leaseArgKey(targ, `customModels:${aiModel}` as KeyFieldId)
    }
    await requestOpenAI(targ)
    const call = globalFetchMock.mock.calls[0]
    const args = call[1] as unknown as { body: { model: string }, headers: Record<string, string> }
    return { url: call[0] as string, model: args.body.model, headers: args.headers, bodyKeys: Object.keys(args.body) }
}

const bearer = (route: JudgeRoute): string => 'Bearer ' + (route.connection?.key ?? '')

describe('T15 the resolver equals requestOpenAI at a fixed database', () => {
    const deepModel = LLMModels.find(model => model.keyIdentifier === 'deepinfra')?.id ?? ''

    const cases: [string, () => void][] = [
        ['reverse proxy, autofill completes /v1', () => {}],
        ['reverse proxy, autofill off keeps the URL', () => { h.db.autofillRequestUrl = false; (h.db.connections as Connection[])[4].url = 'https://proxy.example.invalid/x/chat/completions' }],
        ['reverse proxy, autofill appends v1 to a bare host', () => { (h.db.connections as Connection[])[4].url = 'https://proxy.example.invalid/' }],
        ['xcustom model', () => {}],
        ['openrouter', () => {}],
        ['nanogpt', () => {}],
        ['nanogpt subscription endpoint', () => { h.db.nanogptUseSubscriptionEndpoint = true }],
        ['catalog OpenAI model with an alias wire name', () => {}],
        ['catalog model with its own endpoint and key identifier', () => {}],
    ]
    const ids = ['reverse_proxy', 'reverse_proxy', 'reverse_proxy', 'xcustom:::abc', 'openrouter', 'nanogpt', 'nanogpt', 'gpt4o', deepModel]

    test.each(cases.map((c, i) => [c[0], c[1], ids[i]] as const))('%s', async (_name, setup, id) => {
        setup()
        const route = openAICompatibleRoute(id, asDb())
        expect(route).not.toBeNull()
        const sent = await chatCapture(id)
        expect(route!.url).toBe(sent.url)
        expect(route!.wireModel).toBe(sent.model)
        expect(bearer(route!)).toBe(sent.headers.Authorization)
        expect(route!.origin).toBe(new URL(sent.url).origin)
        // Every header the chat request adds beyond Authorization and Content-Type is a declared drop.
        const extra = Object.keys(sent.headers).filter(name => name !== 'Authorization' && name !== 'Content-Type').sort()
        expect(extra).toEqual([...route!.droppedHeaders].sort())
    })

    test('the catalog cases cover distinct wire names and hosts', () => {
        expect(deepModel).not.toBe('')
        expect(openAICompatibleRoute('gpt4o', asDb())?.wireModel).toBe('gpt-4o')
        expect(openAICompatibleRoute(deepModel, asDb())?.origin).toBe('https://api.deepinfra.com')
    })

    test('openrouter declares its attribution headers as dropped', () => {
        expect(openAICompatibleRoute('openrouter', asDb())?.droppedHeaders).toEqual(['X-Title', 'HTTP-Referer'])
    })

    test('the key field follows the model kind', () => {
        expect(openAICompatibleRoute('reverse_proxy', asDb())?.keyField).toBe('proxyKey')
        expect(openAICompatibleRoute('xcustom:::abc', asDb())?.keyField).toBe('customModels:xcustom:::abc')
        expect(openAICompatibleRoute('openrouter', asDb())?.keyField).toBe('openrouterKey')
        expect(openAICompatibleRoute('nanogpt', asDb())?.keyField).toBe('nanogptKey')
        expect(openAICompatibleRoute('gpt4o', asDb())?.keyField).toBe('openAIKey')
        expect(openAICompatibleRoute(deepModel, asDb())?.keyField).toBe('OaiCompAPIKeys:deepinfra')
    })

    describe('null cases (M20 never a fallback route)', () => {
        const formatOf = (format: number): string => LLMModels.find(model => model.format === format)?.id ?? ''
        const nullCases: [string, () => string][] = [
            ['a plugin model', () => 'pluginmodel:::abc'],
            ['an Anthropic model', () => formatOf(LLMFormat.Anthropic)],
            ['a Gemini model', () => formatOf(LLMFormat.GoogleCloud)],
            ['a Responses-API model', () => formatOf(LLMFormat.OpenAIResponseAPI)],
            ['an unknown id', () => 'no-such-model-anywhere'],
            ['an empty id', () => ''],
            ['Ooba mode', () => { h.db.reverseProxyOobaMode = true; return 'reverse_proxy' }],
            ['a reverse proxy with a non-OpenAI format', () => { h.db.customAPIFormat = LLMFormat.Anthropic; return 'reverse_proxy' }],
            ['a reverse proxy with no URL', () => { (h.db.connections as Connection[])[4].url = ''; return 'reverse_proxy' }],
            ['a reverse proxy with no connection', () => { h.db.proxyConnectionId = 'gone'; return 'reverse_proxy' }],
            ['a reverse proxy with a relative URL', () => { h.db.autofillRequestUrl = false; (h.db.connections as Connection[])[4].url = '/v1/chat/completions'; return 'reverse_proxy' }],
            ['a reverse proxy with a non-http scheme', () => { h.db.autofillRequestUrl = false; (h.db.connections as Connection[])[4].url = 'ftp://x.example.invalid/chat/completions'; return 'reverse_proxy' }],
            ['a reverse proxy URL with userinfo', () => { (h.db.connections as Connection[])[4].url = 'https://user:pw@proxy.example.invalid/v1'; return 'reverse_proxy' }],
            ['a reverse proxy with an empty wire model', () => { h.db.customProxyRequestModel = ''; return 'reverse_proxy' }],
            ['a risu:: endpoint', () => { (h.db.connections as Connection[])[5].url = 'risu::https://custom.example.invalid/v1/chat/completions'; return 'xcustom:::abc' }],
            ['a custom model with no connection', () => { (h.db.customModels as { connectionId?: string }[])[0].connectionId = 'gone'; return 'xcustom:::abc' }],
            ['a custom model with an empty internal id', () => { (h.db.customModels as { internalId: string }[])[0].internalId = ''; return 'xcustom:::abc' }],
            ['an unknown custom model', () => 'xcustom:::missing'],
            ['risu/free on openrouter', () => { h.db.openrouterRequestModel = 'risu/free'; return 'openrouter' }],
            ['an empty openrouter wire model', () => { h.db.openrouterRequestModel = ''; return 'openrouter' }],
            ['nanogpt with an X-Provider header', () => { h.db.nanogptProvider = 'some-provider'; return 'nanogpt' }],
            ['nanogpt with an empty wire model', () => { h.db.nanogptRequestModel = ''; return 'nanogpt' }],
        ]
        test.each(nullCases)('%s', (_name, setup) => {
            const id = setup()
            expect(openAICompatibleRoute(id, asDb())).toBeNull()
        })

        test('the picker predicate excludes risu/free (M30)', () => {
            const offered = (id: string): boolean => openAICompatibleRoute(id, asDb()) !== null
            expect(offered('openrouter')).toBe(true)
            h.db.openrouterRequestModel = 'risu/free'
            expect(offered('openrouter')).toBe(false)
        })
    })
})

describe('T15 additional parameters (F1)', () => {
    const params = (...entries: [string, string][]): void => { h.db.additionalParams = entries }
    const customParams = (text: string): void => { (h.db.customModels as { params: string }[])[0].params = text }

    test.each([
        ['a tags key on the reverse proxy', 'reverse_proxy', () => params(['tags', 'json::["local-only"]'])],
        ['a preset key on the reverse proxy', 'reverse_proxy', () => params(['preset', '"zdr"'])],
        ['an unlisted key with a different casing on the reverse proxy', 'reverse_proxy', () => params(['Temperature', '0.3'])],
        ['an upper-case header prefix, which is a body key the list does not hold', 'reverse_proxy', () => params(['HEADER::X-Up', 'a'])],
        ['an unlisted key deleted with {{none}} on the reverse proxy', 'reverse_proxy', () => params(['tags', '{{none}}'])],
        ['an unlisted key in the custom model params', 'xcustom:::abc', () => customParams('tags=json::["a"]')],
        ['a header on the reverse proxy', 'reverse_proxy', () => params(['header::X-Gateway-Route', 'zdr-only'])],
        ['a model override on the reverse proxy', 'reverse_proxy', () => params(['model', '"routed-model"'])],
        ['a dotted path under provider on the reverse proxy', 'reverse_proxy', () => params(['provider.order', 'json::["a"]'])],
        ['a models list on the reverse proxy', 'reverse_proxy', () => params(['models', 'json::["a"]'])],
        ['a route key on the reverse proxy', 'reverse_proxy', () => params(['route', '"fallback"'])],
        ['transforms on the reverse proxy', 'reverse_proxy', () => params(['transforms', 'json::[]'])],
        ['a deleted header on the reverse proxy', 'reverse_proxy', () => params(['header::Authorization', '{{none}}'])],
        ['a provider policy with apply-to-all on openrouter', 'openrouter', () => { params(['provider', 'json::{"data_collection":"deny"}']); h.db.applyAdditionalParamsToAll = true }],
        ['a model override with apply-to-all on a catalog model', 'gpt4o', () => { params(['model', '"other"']); h.db.applyAdditionalParamsToAll = true }],
        ['a header with apply-to-all on a catalog model', 'gpt4o', () => { params(['header::X-Org', 'a']); h.db.applyAdditionalParamsToAll = true }],
        ['a header in the custom model params', 'xcustom:::abc', () => customParams('temperature=0.5\nheader::X-Route=a=b')],
        ['a model override in the custom model params', 'xcustom:::abc', () => customParams('model="x"')],
    ] as [string, string, () => void][])('%s gives a null route', (_name, id, setup) => {
        setup()
        expect(openAICompatibleRoute(id, asDb())).toBeNull()
    })

    test.each([
        ['a sampling parameter on the reverse proxy', 'reverse_proxy', () => params(['temperature', '0.3'], ['top_p', '0.5'])],
        ['every generation key on the reverse proxy', 'reverse_proxy', () => params(...[...GENERATION_KEYS].map((key): [string, string] => [key, '1']))],
        ['a dotted generation key on the reverse proxy', 'reverse_proxy', () => params(['reasoning.effort', '"low"'], ['response_format.type', '"json_object"'])],
        ['a generation key deleted with {{none}}', 'reverse_proxy', () => params(['top_p', '{{none}}'])],
        ['empty openrouter provider lists', 'openrouter', () => { h.db.openrouterProvider = { order: [], only: [], ignore: [] } }],
        ['an absent openrouter provider block', 'openrouter', () => { delete h.db.openrouterProvider }],
        ['an openrouter provider list on a different model', 'gpt4o', () => { h.db.openrouterProvider = { only: ['zdr-host'] } }],
        ['an empty-valued model entry that is skipped', 'reverse_proxy', () => params(['model', ''])],
        ['apply-to-all off ignores a header on a catalog model', 'gpt4o', () => params(['header::X-Org', 'a'])],
        ['apply-to-all off ignores a provider on openrouter', 'openrouter', () => { params(['provider', 'json::{}']); h.db.applyAdditionalParamsToAll = false }],
        ['a sampling parameter with apply-to-all', 'gpt4o', () => { params(['temperature', '0.3']); h.db.applyAdditionalParamsToAll = true }],
        ['a sampling line in the custom model params', 'xcustom:::abc', () => customParams('temperature=0.5\nnot-a-param-line')],
        ['global parameters never apply to a custom model', 'xcustom:::abc', () => { params(['header::X-Org', 'a']); h.db.applyAdditionalParamsToAll = true }],
        ['custom model params never apply to the reverse proxy', 'reverse_proxy', () => customParams('model="x"')],
    ] as [string, string, () => void][])('%s keeps the route', async (_name, id, setup) => {
        setup()
        const route = openAICompatibleRoute(id, asDb())
        expect(route).not.toBeNull()
        const sent = await chatCapture(id)
        expect(route!.url).toBe(sent.url)
        expect(route!.wireModel).toBe(sent.model)
    })
})

describe('T15 a non-null route means the chat request carries nothing the judge leaves out', () => {
    // Keys a chat request always or optionally sends that carry no routing: the message list, the model, generation
    // settings and the chat-only body settings (prediction content, the thinking budget). OpenRouter always sends `route`
    // and `transforms`. A key outside these fails the test, so a new request field is a deliberate decision.
    const NEUTRAL_BODY_KEYS = new Set(['model', 'messages', 'prediction', 'thinking_tokens', ...GENERATION_KEYS])
    const OPENROUTER_BODY_KEYS = new Set(['route', 'transforms'])

    function populate(): void {
        h.db.applyAdditionalParamsToAll = true
        h.db.additionalParams = [['temperature', '0.4'], ['top_k', '40'], ['reasoning.effort', '"low"']]
        h.db.generationSeed = 7
        h.db.jsonSchemaEnabled = true
        h.db.jsonSchema = '{"type":"object"}'
        h.db.strictJsonSchema = true
        h.db.OAIPrediction = 'predicted'
        h.db.openrouterFallback = true
        h.db.openrouterMiddleOut = true
        h.db.openrouterProvider = { order: [], only: [], ignore: [] }
        h.db.useInstructPrompt = false
        customParamsOf('top_p=0.8\nmax_tokens=64')
    }
    const customParamsOf = (text: string): void => { (h.db.customModels as { params: string }[])[0].params = text }

    test.each([
        'reverse_proxy', 'xcustom:::abc', 'openrouter', 'nanogpt', 'gpt4o',
    ])('at a fully populated database the %s request has only neutral body keys and the declared headers', async (id) => {
        populate()
        const route = openAICompatibleRoute(id, asDb())
        expect(route).not.toBeNull()
        const sent = await chatCapture(id)
        const allowed = new Set([...NEUTRAL_BODY_KEYS, ...(id === 'openrouter' ? OPENROUTER_BODY_KEYS : [])])
        expect(sent.bodyKeys.filter(key => !allowed.has(key)), `${id} body keys`).toEqual([])
        expect(Object.keys(sent.headers).filter(name => name !== 'Authorization' && name !== 'Content-Type').sort()).toEqual([...route!.droppedHeaders].sort())
    })
})

describe('T15 openrouter provider setting (F10)', () => {
    test.each([
        ['only', { only: ['zdr-host'] }],
        ['ignore', { ignore: ['retaining-host'] }],
        ['order', { order: ['a'] }],
        ['all three', { order: ['a'], only: ['b'], ignore: ['c'] }],
        ['a malformed list', { only: 'zdr-host' }],
    ])('a non-empty %s list gives a null route', (_name, provider) => {
        h.db.openrouterProvider = provider
        expect(openAICompatibleRoute('openrouter', asDb())).toBeNull()
    })
})

describe('T15 malformed database values (F8, F13)', () => {
    test.each([
        ['the proxy URL', 'reverse_proxy', true],
        ['the proxy URL without autofill', 'reverse_proxy', false],
        ['the custom model URL', 'xcustom:::abc', true],
    ])('a non-string connection URL on %s resolves to null without throwing', (_name, id, autofill) => {
        h.db.autofillRequestUrl = autofill
        const connections = h.db.connections as { url?: unknown }[]
        connections[id === 'reverse_proxy' ? 4 : 5].url = 5
        expect(() => openAICompatibleRoute(id, asDb())).not.toThrow()
        expect(openAICompatibleRoute(id, asDb())).toBeNull()
    })

    test.each([
        ['reverse_proxy', () => { h.db.customProxyRequestModel = 5 }],
        ['openrouter', () => { h.db.openrouterRequestModel = {} }],
        ['nanogpt', () => { h.db.nanogptRequestModel = 7 }],
        ['xcustom:::abc', () => { (h.db.customModels as { internalId: unknown }[])[0].internalId = 3 }],
    ] as [string, () => void][])('a non-string wire model on %s resolves to null', (id, setup) => {
        setup()
        expect(() => openAICompatibleRoute(id, asDb())).not.toThrow()
        expect(openAICompatibleRoute(id, asDb())).toBeNull()
    })
})

describe('T15 legacy id aliases (F9)', () => {
    test('every alias in the table is what requestOpenAI sends for that id', async () => {
        for (const [id, wire] of Object.entries(WIRE_ALIASES)) {
            h.db.customProxyRequestModel = id
            globalFetchMock.mockClear()
            const sent = await chatCapture('reverse_proxy')
            expect([id, sent.model]).toEqual([id, wire])
            expect([id, openAICompatibleRoute('reverse_proxy', asDb())?.wireModel]).toEqual([id, wire])
        }
    })

    test('every legacy-id mapping in requestOpenAI is in the table', () => {
        const source = readFileSync(resolve(__dirname, '../../request/openAI/requests.ts'), 'utf8')
        const pairs = [...source.matchAll(/requestModel\s*===\s*["']([^"']+)["']\s*\?\s*'([^']+)'/g)].map(match => [match[1], match[2]])
        expect(pairs.length).toBeGreaterThan(20)
        expect(Object.fromEntries(pairs)).toEqual(WIRE_ALIASES)
    })
})

describe('T17 explicit URL', () => {
    test.each([
        ['http://host.example.invalid/v1', 'http://host.example.invalid/v1/chat/completions'],
        ['http://host.example.invalid/v1/', 'http://host.example.invalid/v1/chat/completions'],
        ['http://host.example.invalid/v1/chat/completions', 'http://host.example.invalid/v1/chat/completions'],
        ['http://host.example.invalid/v1/chat/completions/', 'http://host.example.invalid/v1/chat/completions'],
        ['http://host.example.invalid', 'http://host.example.invalid/chat/completions'],
        ['http://host.example.invalid/', 'http://host.example.invalid/chat/completions'],
        ['https://host.example.invalid/api', 'https://host.example.invalid/api/chat/completions'],
    ])('joining %s', (input, expected) => {
        expect(joinChatCompletions(input)).toBe(expected)
    })

    test('no /v1 is inserted', () => {
        expect(joinChatCompletions('http://h.example.invalid/api')).not.toContain('/v1')
    })

    test('http and https with an origin are accepted', () => {
        expect(validateJudgeUrl('http://127.0.0.1:8080/v1')).toEqual({ ok: true, url: 'http://127.0.0.1:8080/v1', origin: 'http://127.0.0.1:8080' })
        expect(validateJudgeUrl(' https://h.example.invalid/v1 ')).toEqual({ ok: true, url: 'https://h.example.invalid/v1', origin: 'https://h.example.invalid' })
    })

    test.each([
        ['', 'empty'],
        ['   ', 'empty'],
        ['not a url', 'invalid'],
        ['/v1/chat/completions', 'invalid'],
        ['ftp://h.example.invalid/v1', 'scheme'],
        ['file:///etc/hosts', 'scheme'],
        ['javascript:alert(1)', 'scheme'],
        ['http://user:pw@h.example.invalid/v1', 'userinfo'],
        ['http://user@h.example.invalid/v1', 'userinfo'],
        ['http://@h.example.invalid/v1', 'userinfo'],
        ['http://h.example.invalid/v1?api-version=1', 'query'],
        ['http://h.example.invalid/v1?', 'query'],
        ['http://h.example.invalid/v1#frag', 'fragment'],
        ['http://h.example.invalid/v1#', 'fragment'],
    ])('refuses %s (M27)', (input, reason) => {
        expect(validateJudgeUrl(input)).toEqual({ ok: false, reason })
    })

    test('a non-string is refused without throwing', () => {
        expect(validateJudgeUrl(undefined)).toEqual({ ok: false, reason: 'empty' })
        expect(validateJudgeUrl(42)).toEqual({ ok: false, reason: 'empty' })
    })
})

describe('T19 pin compare (pure parts)', () => {
    const pinned = (id = 'reverse_proxy'): { pin: ReturnType<typeof pinOf>, route: JudgeRoute } => {
        const route = openAICompatibleRoute(id, asDb())
        expect(route).not.toBeNull()
        return { pin: pinOf(route!), route: route! }
    }

    test('pinOf keeps the model, wire model and origin only', () => {
        const { pin } = pinned()
        expect(pin).toEqual({ model: 'reverse_proxy', wireModel: 'gpt-4o', origin: 'https://proxy.example.invalid' })
    })

    test('e: unchanged matches, also through a path or key change inside the origin', () => {
        const { pin } = pinned()
        expect(routeMatchesPin(openAICompatibleRoute('reverse_proxy', asDb()), pin)).toBe(true)
        ;(h.db.connections as Connection[])[4].url = 'https://proxy.example.invalid/other/path'
        ;(h.db.connections as Connection[])[4].key = 'rotated'
        expect(routeMatchesPin(openAICompatibleRoute('reverse_proxy', asDb()), pin)).toBe(true)
    })

    test('a: a preset whose proxy connection has another origin does not match (M28, M29)', () => {
        const { pin } = pinned()
        ;(h.db.connections as Connection[]).push(conn('c-b', 'reverse_proxy', 'k-b', 'https://other.example.invalid/v1'))
        h.db.proxyConnectionId = 'c-b'
        const route = openAICompatibleRoute('reverse_proxy', asDb())
        expect(route?.wireModel).toBe(pin.wireModel)
        expect(routeMatchesPin(route, pin)).toBe(false)
    })

    test('b: a preset with another wire model does not match', () => {
        const { pin } = pinned()
        h.db.customProxyRequestModel = 'gpt4'
        expect(routeMatchesPin(openAICompatibleRoute('reverse_proxy', asDb()), pin)).toBe(false)
    })

    test('c: an openrouter pin then risu/free does not match (M30)', () => {
        const { pin } = pinned('openrouter')
        h.db.openrouterRequestModel = 'risu/free'
        expect(routeMatchesPin(openAICompatibleRoute('openrouter', asDb()), pin)).toBe(false)
    })

    test('d: a non-OpenAI format does not match', () => {
        const { pin } = pinned()
        h.db.customAPIFormat = LLMFormat.Anthropic
        expect(routeMatchesPin(openAICompatibleRoute('reverse_proxy', asDb()), pin)).toBe(false)
    })

    test('a changed model id does not match', () => {
        const { pin } = pinned()
        expect(routeMatchesPin(openAICompatibleRoute('gpt4o', asDb()), pin)).toBe(false)
    })

    test('a null route, a missing pin or a malformed pin never match and never throw', () => {
        const { pin, route } = pinned()
        expect(routeMatchesPin(null, pin)).toBe(false)
        expect(routeMatchesPin(route, null)).toBe(false)
        expect(routeMatchesPin(route, undefined)).toBe(false)
        expect(routeMatchesPin(route, { model: 1, wireModel: 2, origin: 3 } as unknown as typeof pin)).toBe(false)
        expect(routeMatchesPin(route, { ...pin, origin: '' })).toBe(false)
    })

    test('a URL that does not parse is a mismatch, not an exception', () => {
        const { pin, route } = pinned()
        expect(routeMatchesPin({ ...route, url: 'not a url' }, pin)).toBe(false)
        expect(routeMatchesPin({ ...route, url: '' }, pin)).toBe(false)
        expect(routeMatchesPin({ ...route, url: 'ftp://proxy.example.invalid/x' }, pin)).toBe(false)
        expect(originOf('http://[')).toBeNull()
    })

    test('f (R3-1, M39): the key sent is the key of the connection whose URL was compared', async () => {
        const { pin } = pinned()
        const route = openAICompatibleRoute('reverse_proxy', asDb())
        expect(routeMatchesPin(route, pin)).toBe(true)
        // Between the compare and the key read another preset names a different connection, and the first one is edited.
        ;(h.db.connections as Connection[]).push(conn('c-b', 'reverse_proxy', 'k-intruder', 'https://proxy.example.invalid/v1'))
        h.db.proxyConnectionId = 'c-b'
        const sent: { headers: Record<string, string> }[] = []
        const outcome = await runApprovalJudge(
            { tool: 'write_file', args: { path: 'a.md', text: 'hello' }, task: 'write a note' },
            {
                route,
                readKey: () => readRouteKey(route!),
                resolve: async (value) => value,
                fetch: async (_url, args) => { sent.push(args); return { ok: true, data: { choices: [{ message: { content: 'approve' } }] }, status: 200 } },
                timeoutMs: 1000,
            },
        )
        expect(outcome).toEqual({ kind: 'approve' })
        expect(sent).toHaveLength(1)
        expect(sent[0].headers.Authorization).toBe('Bearer k-proxy')
        expect(JSON.stringify(sent)).not.toContain('k-intruder')
    })

    test('a key that must be entered again rejects instead of reading empty (F2)', async () => {
        const route = openAICompatibleRoute('reverse_proxy', asDb())
        expect(await readRouteKey(route!)).toBe('k-proxy')
        h.reentry = true
        await expect(readRouteKey(route!)).rejects.toThrow()
    })

    test('a re-entry found during the read rejects instead of returning an empty key (F12)', async () => {
        const route = openAICompatibleRoute('reverse_proxy', asDb())
        h.reentryDuringRead = true
        await expect(readRouteKey(route!)).rejects.toThrow()
    })

    test('a slot with no connection reads an empty key', async () => {
        delete h.db.proxyConnectionId
        const route = openAICompatibleRoute('gpt4o', asDb())
        ;(h.db.connections as Connection[]).splice(0, 1)
        expect(await readRouteKey({ ...route!, connection: undefined })).toBe('')
    })
})
