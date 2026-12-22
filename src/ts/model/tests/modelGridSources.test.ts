import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
    db: {
        nanogptUseSubscriptionEndpoint: false,
        ollamaURL: 'http://local.invalid',
        ollamaModelSource: 'local',
    } as Record<string, unknown>,
    keys: {} as Record<string, string>,
    unavailable: new Set<string>(),
}))

vi.mock('../../stores.svelte', () => ({
    DBState: { db: state.db },
}))

vi.mock('../../process/request/secretKey', () => ({
    currentKeyForUi: (field: string) => state.keys[field] ?? '',
}))

vi.mock('../../connections/slotEditor', () => ({
    slotKeyTemporarilyUnavailable: vi.fn((_db: unknown, slot: string) => state.unavailable.has(slot)),
    retrySlotKey: vi.fn(async (_db: unknown, _slot: string) => {}),
}))

// Partial provider mocks: no source exports, as in the BotSettings suites.
vi.mock('../openrouter', () => ({
    getOpenRouterModels: vi.fn(async () => [{ id: 'or/a' }]),
    toModelGridItem: vi.fn((m: { id: string }) => ({ id: m.id })),
}))
vi.mock('../nanogpt', () => ({
    getNanoGPTModels: vi.fn(async () => [{ id: 'ng/regular' }]),
    getNanoGPTSubscriptionModels: vi.fn(async (_key: string) => [{ id: 'ng/sub' }]),
    toModelGridItem: vi.fn((m: { id: string }) => ({ id: m.id })),
}))
vi.mock('../ollama', () => ({
    getOllamaModels: vi.fn(async (_host: string, _source: string, _key: string) => [{ id: 'ol/a' }]),
}))

import { modelGridKeyDigest, modelGridSources } from '../modelGridSources'
import { retrySlotKey, slotKeyTemporarilyUnavailable } from '../../connections/slotEditor'
import { getNanoGPTModels, getNanoGPTSubscriptionModels } from '../nanogpt'
import { getOllamaModels } from '../ollama'
import { getOpenRouterModels } from '../openrouter'
import { language } from '../../../lang'

const SECRET = 'sk-or-v1-SECRET-KEY-VALUE'

beforeEach(() => {
    state.keys = {}
    state.unavailable = new Set()
    state.db.nanogptUseSubscriptionEndpoint = false
    state.db.ollamaModelSource = 'local'
    vi.clearAllMocks()
})

describe('modelGridKeyDigest', () => {
    test('is empty for an empty key and stable, distinct and key-free otherwise', () => {
        expect(modelGridKeyDigest('')).toBe('')
        expect(modelGridKeyDigest(SECRET)).toBe(modelGridKeyDigest(SECRET))
        expect(modelGridKeyDigest(SECRET)).not.toBe(modelGridKeyDigest(SECRET + 'x'))
        expect(modelGridKeyDigest(SECRET)).not.toContain(SECRET)
    })
})

describe('registry', () => {
    test('evaluates under provider mocks that export no sources and names the three ids', () => {
        expect(Object.keys(modelGridSources).sort()).toEqual(['nanogpt', 'ollama-cloud', 'openrouter'])
    })

    test('calls no provider function until a closure runs', () => {
        expect(getOpenRouterModels).not.toHaveBeenCalled()
        expect(getNanoGPTModels).not.toHaveBeenCalled()
        expect(getNanoGPTSubscriptionModels).not.toHaveBeenCalled()
        expect(getOllamaModels).not.toHaveBeenCalled()
    })

    test('names the settings fields of each source', () => {
        expect(modelGridSources.openrouter).toMatchObject({
            modelKey: 'openrouterRequestModel', nameKey: 'openrouterRequestModelName', inputModeKey: 'openrouterInputMode',
        })
        expect(modelGridSources.nanogpt).toMatchObject({
            modelKey: 'nanogptRequestModel', nameKey: 'nanogptRequestModelName', inputModeKey: 'nanogptInputMode',
        })
        expect(modelGridSources['ollama-cloud']).toMatchObject({
            modelKey: 'ollamaCloudModel', nameKey: 'ollamaCloudModelName', inputModeKey: 'ollamaInputMode',
        })
    })

    test('pins the two OpenRouter entries', () => {
        expect(modelGridSources.openrouter.pinnedItems?.map((p) => p.id)).toEqual(['risu/free', 'openrouter/auto'])
    })
})

describe('cacheKey', () => {
    test.each([
        ['openrouter', 'openrouterKey'],
        ['nanogpt', 'nanogptKey'],
        ['ollama-cloud', 'ollamaApiKey'],
    ] as const)('%s never holds the key string, differs per key and is empty-key stable', (id, field) => {
        const source = modelGridSources[id]
        state.keys[field] = SECRET
        const withKey = source.cacheKey()
        expect(withKey).not.toContain(SECRET)

        state.keys[field] = SECRET + '2'
        expect(source.cacheKey()).not.toBe(withKey)

        state.keys[field] = ''
        const empty = source.cacheKey()
        expect(empty).not.toBe(withKey)
        expect(source.cacheKey()).toBe(empty)
    })

    test('an empty key gives an empty digest part', () => {
        expect(modelGridSources.openrouter.cacheKey()).toBe('')
        expect(modelGridSources['ollama-cloud'].cacheKey()).toBe('')
        expect(modelGridSources.nanogpt.cacheKey()).toBe('|false')
    })

    test('NanoGPT differs when the subscription endpoint flips', () => {
        state.keys.nanogptKey = SECRET
        const regular = modelGridSources.nanogpt.cacheKey()
        state.db.nanogptUseSubscriptionEndpoint = true
        expect(modelGridSources.nanogpt.cacheKey()).not.toBe(regular)
    })
})

describe('key availability', () => {
    test.each([
        ['openrouter', 'openrouterKey'],
        ['nanogpt', 'nanogptKey'],
        ['ollama-cloud', 'ollamaApiKey'],
    ] as const)('%s gates and retries on its own slot only', (id, field) => {
        const source = modelGridSources[id]
        expect(source.keyUnavailable()).toBe(false)
        expect(slotKeyTemporarilyUnavailable).toHaveBeenLastCalledWith(state.db, field)

        state.unavailable.add(field)
        expect(source.keyUnavailable()).toBe(true)

        void source.retryKey()
        expect(retrySlotKey).toHaveBeenCalledTimes(1)
        expect(retrySlotKey).toHaveBeenCalledWith(state.db, field)
    })

    test('another source slot being unavailable does not gate a source', () => {
        state.unavailable.add('openrouterKey')
        expect(modelGridSources.nanogpt.keyUnavailable()).toBe(false)
        expect(modelGridSources['ollama-cloud'].keyUnavailable()).toBe(false)
    })
})

describe('fetchItems', () => {
    test('OpenRouter maps the provider list', async () => {
        await expect(modelGridSources.openrouter.fetchItems()).resolves.toEqual([{ id: 'or/a' }])
    })

    test('NanoGPT fetches only the active list', async () => {
        state.keys.nanogptKey = SECRET
        await expect(modelGridSources.nanogpt.fetchItems()).resolves.toEqual([{ id: 'ng/regular' }])
        expect(getNanoGPTSubscriptionModels).not.toHaveBeenCalled()

        state.db.nanogptUseSubscriptionEndpoint = true
        await expect(modelGridSources.nanogpt.fetchItems()).resolves.toEqual([{ id: 'ng/sub' }])
        expect(getNanoGPTSubscriptionModels).toHaveBeenCalledWith(SECRET)
        expect(getNanoGPTModels).toHaveBeenCalledTimes(1)
    })

    test('Ollama asks the cloud list with the UI key', async () => {
        state.keys.ollamaApiKey = SECRET
        await modelGridSources['ollama-cloud'].fetchItems()
        expect(getOllamaModels).toHaveBeenCalledWith('http://local.invalid', 'cloud', SECRET)
    })

    test('Ollama keeps a provider rejection visible to the caller', async () => {
        vi.mocked(getOllamaModels).mockRejectedValueOnce(new Error('bad key reference'))
        await expect(modelGridSources['ollama-cloud'].fetchItems()).rejects.toThrow('bad key reference')
    })
})

describe('Ollama hooks', () => {
    const source = modelGridSources['ollama-cloud']

    test('onModelChange selects the cloud source', () => {
        source.onModelChange?.()
        expect(state.db.ollamaModelSource).toBe('cloud')
    })

    test('selectedLabel is the localized cloud label of the name, else the id', () => {
        expect(source.selectedLabel?.('m1', 'Model One')).toBe(language.settingsPage.cloudModelLabel.replace('{name}', 'Model One'))
        expect(source.selectedLabel?.('m1', '')).toBe(language.settingsPage.cloudModelLabel.replace('{name}', 'm1'))
    })

    test('manualPlaceholder is the model word', () => {
        expect(source.manualPlaceholder?.()).toBe(language.model)
    })

    test('the other sources have no label hooks', () => {
        expect(modelGridSources.openrouter.selectedLabel).toBeUndefined()
        expect(modelGridSources.nanogpt.manualPlaceholder).toBeUndefined()
    })
})