/**
 * T2: `requestTargetIdentity` per route, over the real model list and the real connection resolution on a real database
 * object. The mutants "the identity includes the connection name", "the identity omits the url", "the identity omits the usage
 * key" and "an unknown custom model gets '' as its url" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('../../storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: writable(null),
}))
vi.mock('../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))

import { getModelInfo, LLMFormat } from '../../model/modellist'
import { requestTargetIdentity, type RequestTargetDb } from './requestTarget'

function database(extra: Record<string, unknown> = {}): RequestTargetDb {
    return {
        connections: [
            { id: 'c-proxy', name: 'My proxy', provider: 'reverse_proxy', key: '', url: 'https://proxy.example/v1' },
            { id: 'c-custom', name: 'My custom', provider: 'custom', key: '', url: 'https://custom.example/v1' },
        ],
        proxyConnectionId: 'c-proxy', customProxyRequestModel: 'proxy-model', customAPIFormat: LLMFormat.Anthropic,
        customModels: [
            { id: 'xcustom:::linked', name: 'linked', internalId: 'linked-model', format: LLMFormat.OpenAICompatible, connectionId: 'c-custom', flags: [], tokenizer: 0, params: '' },
            { id: 'xcustom:::bare', name: 'bare', internalId: 'bare-model', format: LLMFormat.Ollama, flags: [], tokenizer: 0, params: '' },
        ],
        openrouterRequestModel: 'or/model', nanogptRequestModel: 'nano/model', ollamaModel: 'llama-local', ollamaCloudModel: 'llama-cloud',
        ...extra,
    } as unknown as RequestTargetDb
}

beforeEach(() => {
    for (const key of Object.keys(h.db)) {
        delete h.db[key]
    }
    Object.assign(h.db, database())
})

describe('requestTargetIdentity', () => {
    test('reverse_proxy: its request model, its API format and its connection url', () => {
        expect(requestTargetIdentity('reverse_proxy', h.db as unknown as RequestTargetDb)).toEqual({
            aiModel: 'reverse_proxy', internalID: 'proxy-model', format: LLMFormat.Anthropic, url: 'https://proxy.example/v1',
            usageKey: 'reverse_proxy>proxy-model',
        })
    })

    test('reverse_proxy without a connection has the empty url, never undefined or null', () => {
        h.db.proxyConnectionId = undefined
        expect(requestTargetIdentity('reverse_proxy', h.db as unknown as RequestTargetDb).url).toBe('')
    })

    test('a known custom model: its own id and format and its connection url, or the empty url without a connection', () => {
        const db = h.db as unknown as RequestTargetDb
        expect(requestTargetIdentity('xcustom:::linked', db)).toEqual({
            aiModel: 'xcustom:::linked', internalID: 'linked-model', format: LLMFormat.OpenAICompatible, url: 'https://custom.example/v1',
            usageKey: 'xcustom:::linked',
        })
        const bare = requestTargetIdentity('xcustom:::bare', db)
        expect(bare).toMatchObject({ internalID: 'bare-model', format: LLMFormat.Ollama, url: '' })
    })

    test('an unknown custom model keeps its url undefined, as the request path has always sent it', () => {
        const identity = requestTargetIdentity('xcustom:::ghost', h.db as unknown as RequestTargetDb)
        expect(identity.url).toBeUndefined()
        expect('url' in identity).toBe(true)
    })

    test.each<[string, string, string]>([
        ['openrouter', 'openrouter', 'openrouter>or/model'],
        ['nanogpt', 'nanogpt', 'nanogpt>nano/model'],
        ['ollama-hosted', 'ollama-hosted', 'ollama>llama-local'],
        ['ollama-cloud', 'ollama-cloud', 'ollama>llama-cloud'],
    ])('%s: the model list id and format, no url, the routed usage key', (_name, aiModel, usageKey) => {
        const info = getModelInfo(aiModel)
        expect(requestTargetIdentity(aiModel, h.db as unknown as RequestTargetDb)).toEqual({
            aiModel, internalID: info.internalID, format: info.format, url: null, usageKey,
        })
    })

    test('a plain model: the model list id and format, no url, its own id as the usage key', () => {
        const info = getModelInfo('gpt4o')
        expect(requestTargetIdentity('gpt4o', h.db as unknown as RequestTargetDb)).toEqual({
            aiModel: 'gpt4o', internalID: info.internalID, format: info.format, url: null, usageKey: 'gpt4o',
        })
    })

    test('no connection name or id is part of the identity, and a rename changes nothing', () => {
        const db = h.db as unknown as RequestTargetDb
        const before = requestTargetIdentity('reverse_proxy', db)
        const connections = h.db.connections as { name: string }[]
        connections[0].name = 'Renamed'
        connections[1].name = 'Renamed too'
        expect(requestTargetIdentity('reverse_proxy', db)).toEqual(before)
        for (const identity of [before, requestTargetIdentity('xcustom:::linked', db)]) {
            expect(JSON.stringify(identity)).not.toMatch(/My proxy|My custom|Renamed|c-proxy|c-custom/)
        }
    })

    test('the model list objects are not mutated', () => {
        const db = h.db as unknown as RequestTargetDb
        const proxy = getModelInfo('reverse_proxy')
        const snapshot = JSON.stringify(proxy)
        const xcustom = JSON.stringify(getModelInfo('xcustom:::linked'))
        requestTargetIdentity('reverse_proxy', db)
        requestTargetIdentity('xcustom:::linked', db)
        expect(JSON.stringify(getModelInfo('reverse_proxy'))).toBe(snapshot)
        expect(JSON.stringify(getModelInfo('xcustom:::linked'))).toBe(xcustom)
    })
})
