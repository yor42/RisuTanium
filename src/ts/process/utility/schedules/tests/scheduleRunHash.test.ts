/**
 * T3: the arm hash of a run, with the request target identity as its `model` input, over the real hash and the real model list.
 * A change of where or as what the run goes out changes the hash, so an earlier arm no longer authorizes it; a connection
 * rename, `paused` and `updatedAt` change nothing. The mutants "the identity includes the connection name", "the identity omits
 * the url" and "the identity omits the usage key" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock('../../../../storage/database.svelte', () => ({ getDatabase: () => h.db, setDatabase: vi.fn() }))
vi.mock('../../../../stores.svelte', () => ({
    get DBState() { return { db: h.db } },
    CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''), bodyIntercepterStore: writable(null),
}))
vi.mock('../../../../plugins/plugins.svelte', () => ({
    customProviderStore: writable([]),
    pluginV2: { providerOptions: new Map(), providers: new Map() },
}))
vi.mock('../../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))
vi.mock('../../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))

import { LLMFormat } from '../../../../model/modellist'
import { requestTargetIdentity, type RequestTargetDb } from '../../../request/requestTarget'
import { scheduleArmHash } from '../scheduleArmHash'

const ITEM = {
    v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'c1' },
    trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'hi', createdAt: 1, updatedAt: 2,
}

function base(): Record<string, unknown> {
    return {
        connections: [
            { id: 'c-proxy', name: 'Proxy', provider: 'reverse_proxy', key: '', url: 'https://proxy.example/v1' },
            { id: 'c-custom', name: 'Custom', provider: 'custom', key: '', url: 'https://custom.example/v1' },
        ],
        proxyConnectionId: 'c-proxy', customProxyRequestModel: 'proxy-model', customAPIFormat: LLMFormat.OpenAICompatible,
        customModels: [{ id: 'xcustom:::m', name: 'm', internalId: 'm-model', format: LLMFormat.OpenAICompatible, connectionId: 'c-custom', flags: [], tokenizer: 0, params: '' }],
        openrouterRequestModel: 'or/a', nanogptRequestModel: 'nano/a', ollamaModel: 'l', ollamaCloudModel: 'lc',
    }
}

const hashOf = async (aiModel: string, item: unknown = ITEM) =>
    await scheduleArmHash(item, requestTargetIdentity(aiModel, h.db as unknown as RequestTargetDb))

beforeEach(() => {
    for (const key of Object.keys(h.db)) {
        delete h.db[key]
    }
    Object.assign(h.db, base())
})

type Change = [string, string, (db: Record<string, unknown>) => void]

describe('the hash follows the routing', () => {
    test('the same routing hashes the same, and the hash is a string', async () => {
        const first = await hashOf('reverse_proxy')
        expect(first).toMatch(/^[0-9a-f]{64}$/)
        expect(await hashOf('reverse_proxy')).toBe(first)
    })

    test('a different model changes the hash', async () => {
        expect(await hashOf('gpt4o')).not.toBe(await hashOf('openrouter'))
    })

    test.each<Change>([
        ['reverse_proxy', 'its request model', (db) => { db.customProxyRequestModel = 'other-model' }],
        ['reverse_proxy', 'its API format', (db) => { db.customAPIFormat = LLMFormat.Anthropic }],
        ['reverse_proxy', 'its connection url', (db) => { (db.connections as { url: string }[])[0].url = 'https://elsewhere.example/v1' }],
        ['xcustom:::m', 'the custom model format', (db) => { (db.customModels as { format: number }[])[0].format = LLMFormat.Anthropic }],
        ['xcustom:::m', 'the custom model request id', (db) => { (db.customModels as { internalId: string }[])[0].internalId = 'm-model-2' }],
        ['xcustom:::m', 'the custom connection url', (db) => { (db.connections as { url: string }[])[1].url = 'https://elsewhere.example/v1' }],
        ['openrouter', 'the routed request model', (db) => { db.openrouterRequestModel = 'or/b' }],
        ['nanogpt', 'the routed request model', (db) => { db.nanogptRequestModel = 'nano/b' }],
        ['ollama-hosted', 'the routed model', (db) => { db.ollamaModel = 'other' }],
    ])('%s: %s changes the hash', async (aiModel, _what, change) => {
        const before = await hashOf(aiModel)
        change(h.db)
        expect(await hashOf(aiModel)).not.toBe(before)
    })

    test('a connection rename, paused and updatedAt change nothing', async () => {
        const proxy = await hashOf('reverse_proxy')
        const custom = await hashOf('xcustom:::m')
        const connections = h.db.connections as { name: string }[]
        connections[0].name = 'Renamed'
        connections[1].name = 'Renamed'
        expect(await hashOf('reverse_proxy')).toBe(proxy)
        expect(await hashOf('xcustom:::m')).toBe(custom)
        expect(await hashOf('reverse_proxy', { ...ITEM, paused: true, updatedAt: 99 })).toBe(proxy)
    })

    test('the definition itself still counts', async () => {
        expect(await hashOf('reverse_proxy', { ...ITEM, text: 'other' })).not.toBe(await hashOf('reverse_proxy'))
    })
})
