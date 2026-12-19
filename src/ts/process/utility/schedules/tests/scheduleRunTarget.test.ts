/**
 * T6: the preset a scheduled run uses and the model input of its arm hash, over the real model list, the real connection
 * judgement and a real database object. The mutants "a pinned identity uses the global identity", "a pinned identity includes
 * the connection id", "a refused pin hashes as global" and "a bound assistant's preset is ignored" turn these red.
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
import type { Database } from '../../../../storage/database.svelte'
import type { ConversationRecord } from '../../conversations/conversationModel'
import type { TaskPreset } from '../../taskPreset'
import { scheduleArmHashInput } from '../scheduleArmHash'
import { scheduleBoundAssistant, schedulePresetId, scheduleRunModel } from '../scheduleRunTarget'

const ITEM = {
    v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'c1' },
    trigger: { kind: 'wall', time: { h: 7, m: 0 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'hi', createdAt: 1, updatedAt: 2,
}

function base(): Record<string, unknown> {
    return {
        connections: [
            { id: 'c-proxy', name: 'Proxy', provider: 'reverse_proxy', key: '', url: 'https://proxy.example/v1' },
            { id: 'c-pin', name: 'Pinned', provider: 'reverse_proxy', key: '', url: 'https://pinned.example/v1' },
            { id: 'c-custom', name: 'Custom', provider: 'custom', key: '', url: 'https://custom.example/v1' },
        ],
        proxyConnectionId: 'c-proxy', customProxyRequestModel: 'proxy-model', customAPIFormat: LLMFormat.OpenAICompatible,
        customModels: [{ id: 'xcustom:::m', name: 'm', internalId: 'm-model', format: LLMFormat.OpenAICompatible, connectionId: 'c-custom', flags: [], tokenizer: 0, params: '' }],
        openrouterRequestModel: 'or/a', nanogptRequestModel: 'nano/a', ollamaModel: 'l', ollamaCloudModel: 'lc',
        taskPresets: [],
        utilityAssistants: [],
    }
}

function preset(extra: Record<string, unknown> = {}): TaskPreset {
    const made = { id: 'p1', name: 'P', instructions: 'i', model: 'reverse_proxy', ...extra } as TaskPreset
    ;(h.db.taskPresets as TaskPreset[]).push(made)
    return made
}

const db = () => h.db as unknown as Database
const input = (model: unknown) => scheduleArmHashInput(ITEM, model)

beforeEach(() => {
    for (const key of Object.keys(h.db)) {
        delete h.db[key]
    }
    Object.assign(h.db, base())
})

describe('scheduleRunModel', () => {
    test('an unpinned preset takes the global routing identity, and a change of the global routing changes the input', () => {
        const unpinned = preset()
        const before = input(scheduleRunModel(db(), unpinned))
        expect(scheduleRunModel(db(), unpinned)).toMatchObject({ kind: 'global', aiModel: 'reverse_proxy', internalID: 'proxy-model', url: 'https://proxy.example/v1' })
        ;(h.db.connections as { url: string }[])[0].url = 'https://elsewhere.example/v1'
        expect(input(scheduleRunModel(db(), unpinned))).not.toBe(before)
    })

    test('an unpinned xcustom preset follows the custom model and its connection', () => {
        const custom = preset({ model: 'xcustom:::m' })
        const before = input(scheduleRunModel(db(), custom))
        ;(h.db.customModels as { internalId: string }[])[0].internalId = 'm-model-2'
        expect(input(scheduleRunModel(db(), custom))).not.toBe(before)
    })

    test('a pinned preset carries the pinned URL, request model and format, and no connection id or name', () => {
        const pinned = preset({ connectionId: 'c-pin', proxyRequestModel: 'pin-model', proxyFormat: LLMFormat.Anthropic })
        const model = scheduleRunModel(db(), pinned)
        expect(model).toEqual({ kind: 'pinned', aiModel: 'reverse_proxy', url: 'https://pinned.example/v1', requestModel: 'pin-model', format: LLMFormat.Anthropic, usageKey: 'reverse_proxy>pin-model' })
        expect(JSON.stringify(model)).not.toContain('c-pin')
        expect(JSON.stringify(model)).not.toContain('Pinned')
    })

    test('the pinned URL, request model and format each change the input', () => {
        const pinned = preset({ connectionId: 'c-pin', proxyRequestModel: 'pin-model', proxyFormat: LLMFormat.Anthropic })
        const before = input(scheduleRunModel(db(), pinned))
        ;(h.db.connections as { url: string }[])[1].url = 'https://moved.example/v1'
        const moved = input(scheduleRunModel(db(), pinned))
        expect(moved).not.toBe(before)
        pinned.proxyRequestModel = 'pin-model-2'
        const renamedModel = input(scheduleRunModel(db(), pinned))
        expect(renamedModel).not.toBe(moved)
        ;(pinned as unknown as Record<string, unknown>).proxyFormat = LLMFormat.OpenAICompatible
        expect(input(scheduleRunModel(db(), pinned))).not.toBe(renamedModel)
    })

    test('the global proxy settings and a connection rename never change a pinned input', () => {
        const pinned = preset({ connectionId: 'c-pin', proxyRequestModel: 'pin-model', proxyFormat: LLMFormat.Anthropic })
        const before = input(scheduleRunModel(db(), pinned))
        ;(h.db.connections as { url: string }[])[0].url = 'https://elsewhere.example/v1'
        h.db.customProxyRequestModel = 'other-global'
        h.db.customAPIFormat = LLMFormat.GoogleCloud
        ;(h.db.connections as { name: string }[])[1].name = 'Renamed'
        expect(input(scheduleRunModel(db(), pinned))).toBe(before)
    })

    test('a pin the connection list refuses is null, never the global identity', () => {
        expect(scheduleRunModel(db(), preset({ connectionId: 'gone', proxyFormat: LLMFormat.Anthropic }))).toBeNull()
        expect(scheduleRunModel(db(), preset({ connectionId: '' }))).toBeNull()
    })
})

describe('schedulePresetId', () => {
    const record = (extra: Record<string, unknown>) => ({ mode: 'utility', ...extra }) as unknown as ConversationRecord
    const assistant = (extra: Record<string, unknown> = {}) => (h.db.utilityAssistants as unknown[]).push({ v: 1, id: 'a1', name: 'A', presetId: 'p2', ...extra })

    test('an unbound Utility conversation, and an unbound Hybrid one, use the item\'s preset', () => {
        expect(schedulePresetId(record({}), 'p1')).toEqual({ ok: true, presetId: 'p1' })
        expect(schedulePresetId(record({ mode: 'hybrid' }), 'p1')).toEqual({ ok: true, presetId: 'p1' })
    })

    test('a bound Hybrid conversation uses the assistant\'s current preset', () => {
        assistant()
        expect(schedulePresetId(record({ mode: 'hybrid', assistantId: 'a1' }), 'p1')).toEqual({ ok: true, presetId: 'p2' })
        ;(h.db.utilityAssistants as { presetId: string }[])[0].presetId = 'p3'
        expect(schedulePresetId(record({ mode: 'hybrid', assistantId: 'a1' }), 'p1')).toEqual({ ok: true, presetId: 'p3' })
    })

    test('an unreadable binding and a gone assistant refuse the run', () => {
        expect(schedulePresetId(record({ mode: 'hybrid', assistantId: '' }), 'p1')).toEqual({ ok: false, reason: 'assistant' })
        expect(schedulePresetId(record({ mode: 'hybrid', assistantId: 7 }), 'p1')).toEqual({ ok: false, reason: 'assistant' })
        expect(schedulePresetId(record({ mode: 'hybrid', assistantId: 'missing' }), 'p1')).toEqual({ ok: false, reason: 'assistant' })
    })

    test('a bound Utility conversation follows its assistant as an attended send does', () => {
        assistant()
        expect(schedulePresetId(record({ assistantId: 'a1' }), 'p1')).toEqual({ ok: true, presetId: 'p2' })
        expect(schedulePresetId(record({ assistantId: 'missing' }), 'p1')).toEqual({ ok: false, reason: 'assistant' })
        expect(schedulePresetId(record({ assistantId: 7 }), 'p1')).toEqual({ ok: false, reason: 'assistant' })
    })

    test('scheduleBoundAssistant is the bound assistant in either mode, and nothing else', () => {
        assistant()
        expect(scheduleBoundAssistant(record({ mode: 'hybrid', assistantId: 'a1' }))?.id).toBe('a1')
        expect(scheduleBoundAssistant(record({ assistantId: 'a1' }))?.id).toBe('a1')
        expect(scheduleBoundAssistant(record({ mode: 'hybrid' }))).toBeUndefined()
        expect(scheduleBoundAssistant(record({}))).toBeUndefined()
        expect(scheduleBoundAssistant(record({ assistantId: 'missing' }))).toBeUndefined()
    })
})
