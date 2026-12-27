import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    mobile: false,
    db: { hypaModel: 'MiniLM' as string, connections: [] as Array<Record<string, unknown>> },
}))

vi.mock('src/ts/platform', () => ({
    get isMobile() {
        return h.mobile
    },
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db }))
vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch: async () => { throw new Error('no network in tests') } }))
vi.mock('src/ts/secretRef', () => ({ resolveSecret: async (s: string) => s }))
vi.mock('src/ts/util', () => ({ appendLastPath: (a: string, b: string) => `${a}/${b}` }))
vi.mock('src/ts/storage/saveYield', () => ({ yieldByMessage: async () => {} }))
vi.mock('../../transformers', () => ({ runEmbedding: async () => { throw new Error('no local model in tests') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(), setItem: vi.fn() }) } }))

import { language } from 'src/lang'
import { FORK_ONLY_HYPA_MODELS, UPSTREAM_HYPA_MODELS, type HypaModel } from '../../embeddingModels'
import { setServiceKey } from 'src/ts/connections/serviceKeys'
import type { Database } from 'src/ts/storage/database.svelte'
import { isLocalHypaModel, loreEmbedder, resetDenseEmbedderForTests, type DenseProcessor } from '../denseEmbedder'
import { loreDenseFloor } from '../loreDense'
import { loreKeySlot } from '../loreSettingsGate'
import type { ChroLoreTrace, LoreDenseStatus } from '../loreRecall'
import { denseReasonText, loreDenseLine, loreProviderNotice, loreStaticRefusal, loreStatusOf, loreStatusText, LORE_REASON_KEYS, LORE_REMOTE_PROVIDERS, ownerLoreTrace, type LoreStatusKey } from '../loreStatus'

const ALL_MODELS: HypaModel[] = [...UPSTREAM_HYPA_MODELS, ...FORK_ONLY_HYPA_MODELS]

function dense(state: LoreDenseStatus['state'], reason: string | null): LoreDenseStatus {
    return { state, reason, vectors: 0, candidates: 0, denseOnly: 0, floor: 0.5, queryMs: 0, ms: 0 }
}

/** A trace of the real shape; only the fields the status reads vary. */
function traceOf(chatKey: string, status: LoreDenseStatus | undefined): Readonly<ChroLoreTrace> {
    return {
        v: 1, chatKey, at: 0, ms: 0, mode: 'inject', outcome: 'placed',
        query: { chars: 0, terms: 0 },
        budget: { loreToken: 0, unused: 0, cap: 0, limit: 0, used: 0 },
        candidates: { missed: 0, staticExcluded: 0, linked: 0, duplicate: 0, identityMiss: 0, eligible: 0 },
        admission: { tau: null, rejected: 0 },
        index: { state: 'ready' } as ChroLoreTrace['index'],
        items: [], renders: 0, droppedEmpty: 0, trimmed: null,
        ...(status ? { dense: status } : {}),
    }
}

const ok = { model: 'MiniLM', mobile: false, remoteEnabled: false, hasKey: true }
const text = (key: LoreStatusKey, params: Record<string, string> = {}) => loreStatusText({ key, params })

beforeEach(() => {
    resetDenseEmbedderForTests()
    h.mobile = false
    h.db.hypaModel = 'MiniLM'
    h.db.connections = []
})

describe('T10 the dense status line (new-behaviour guard)', () => {
    test('every state and reason of the recall step maps to its line, reason first for ready and partial', () => {
        const cases: Array<[LoreDenseStatus['state'], string | null, LoreStatusKey]> = [
            ['ready', null, 'loreStatusReady'],
            ['ready', 'cap', 'loreStatusFull'],
            ['ready', 'persist-failed', 'loreStatusSessionOnly'],
            ['ready', 'read-only', 'loreStatusReadOnly'],
            ['partial', 'fill-busy', 'loreStatusPreparing'],
            ['partial', 'cap', 'loreStatusFull'],
            ['partial', null, 'loreStatusPreparing'],
            ['building', 'loading', 'loreStatusPreparing'],
            ['building', 'no-vectors', 'loreStatusPreparing'],
            ['building', 'fill-busy', 'loreStatusPreparing'],
            ['off', 'query-pending', 'loreStatusPreparing'],
            ['off', 'script', 'loreStatusScript'],
            ['off', 'no-store', 'loreStatusNoStore'],
            ['off', 'no-candidates', 'loreStatusNoCandidates'],
            ['off', 'local-model-on-phone', 'loreStatusPhone'],
            ['off', 'remote-not-enabled', 'loreStatusRemoteOff'],
            ['off', 'no-key', 'loreStatusNoKey'],
            ['off', 'no-floor', 'loreStatusKeywordsOnly'],
            ['off', 'unavailable', 'loreStatusKeywordsOnly'],
            ['off', 'internal', 'loreStatusKeywordsOnly'],
            ['off', 'timeout', 'loreStatusKeywordsOnly'],
            ['off', null, 'loreStatusKeywordsOnly'],
            ['paused', 'timeout', 'loreStatusPaused'],
            ['paused', 'auth', 'loreStatusPaused'],
            ['paused', 'error', 'loreStatusPaused'],
        ]
        for (const [state, reason, key] of cases) {
            expect(loreDenseLine(dense(state, reason)).key, `${state}/${reason}`).toBe(key)
        }
    })

    test('the paused line names the reason in the words the last-send tab uses', () => {
        expect(loreDenseLine(dense('paused', 'timeout')).params).toEqual({ reason: language.chroMemoryDenseReasonTimeout })
        expect(loreDenseLine(dense('paused', 'auth')).params).toEqual({ reason: language.chroMemoryDenseReasonAuth })
        expect(loreDenseLine(dense('paused', 'error')).params).toEqual({ reason: language.chroMemoryDenseReasonError })
        expect(denseReasonText('local-model-on-phone')).toBe(language.chroMemoryDenseReasonPhoneLocal)
        expect(denseReasonText(null)).toBe(language.chroMemoryDenseReasonError)
        expect(text('loreStatusPaused', { reason: 'x' })).toBe('Matching by meaning paused: x.')
    })

    test('a send whose trace has no dense status reads as nothing checked, not as no send', () => {
        const line = loreStatusOf({ ...ok, trace: traceOf('c1:chat', undefined) })
        expect(line.key).toBe('loreStatusAsOf')
        expect(loreStatusText(line)).toBe('As of your last message: no entries were checked.')
    })

    test('no trace for the owner reads as checked on the next message', () => {
        const line = loreStatusOf({ ...ok, trace: null })
        expect(line).toEqual({ key: 'loreStatusNoSend', params: {} })
        expect(loreStatusText(line)).toBe('Checked on your next message.')
    })

    test('a trace line is framed as of the last message', () => {
        const line = loreStatusOf({ ...ok, trace: traceOf('c1:chat', dense('ready', null)) })
        expect(loreStatusText(line)).toBe('As of your last message: Matching by keywords and meaning.')
    })

    test('regression reproducer (T6): a hosted model with the switch on and a key reads as of the last message, not as keywords only', () => {
        const ready = traceOf('c1:chat', dense('ready', null))
        const line = loreStatusOf({ model: 'openai3small', mobile: false, remoteEnabled: true, hasKey: true, trace: ready })
        expect(line.key).toBe('loreStatusAsOf')
        expect(loreStatusText(line)).toBe('As of your last message: Matching by keywords and meaning.')
    })

    test('regression reproducer (T7): custom with no threshold reads as such with the switch on and as switched off with it off; a trace never overrides either', () => {
        const ready = traceOf('c1:chat', dense('ready', null))
        expect(loreStatusOf({ model: 'custom', mobile: false, remoteEnabled: true, hasKey: true, trace: ready }).key).toBe('loreStatusCustomModel')
        expect(loreStatusOf({ model: 'custom', mobile: true, remoteEnabled: true, hasKey: false, trace: null }).key).toBe('loreStatusCustomModel')
        expect(loreStatusOf({ model: 'custom', mobile: false, remoteEnabled: false, hasKey: true, trace: ready }).key).toBe('loreStatusRemoteOff')
        expect(loreStaticRefusal({ model: 'custom', mobile: false, remoteEnabled: true, hasKey: true })).toBe('loreStatusCustomModel')
    })

    test('custom with a threshold is matched like a hosted model, needs no key, and names the host of its server', () => {
        const custom = { model: 'custom', mobile: false, remoteEnabled: true, hasKey: true, customFloor: 0.5 }
        expect(loreStaticRefusal(custom)).toBeNull()
        expect(loreStaticRefusal({ ...custom, customFloor: 0 })).toBeNull()
        expect(loreStaticRefusal({ ...custom, remoteEnabled: false })).toBe('loreStatusRemoteOff')
        expect(loreStatusOf({ ...custom, trace: null }).key).toBe('loreStatusNoSend')
        expect(loreProviderNotice({ ...custom, customUrl: ' http://user:pw@10.0.0.5:8080/v1 ' })).toEqual({ key: 'lorePrivacyProvider', params: { provider: '10.0.0.5:8080' } })
        expect(loreProviderNotice({ ...custom, customUrl: 'not a url' })).toBeNull()
        expect(loreProviderNotice({ ...custom, customFloor: null, customUrl: 'http://10.0.0.5/v1' })).toBeNull()
    })

    test('new rule (T7b): a missing key reads as no key for a hosted model; remote off, phone and custom win; a local model ignores the key', () => {
        const ready = traceOf('c1:chat', dense('ready', null))
        expect(loreStatusOf({ model: 'openai3small', mobile: false, remoteEnabled: true, hasKey: false, trace: ready }).key).toBe('loreStatusNoKey')
        expect(loreStatusOf({ model: 'voyageContext3', mobile: true, remoteEnabled: true, hasKey: false, trace: null }).key).toBe('loreStatusNoKey')
        expect(loreStatusOf({ model: 'openai3small', mobile: false, remoteEnabled: false, hasKey: false, trace: ready }).key).toBe('loreStatusRemoteOff')
        expect(loreStatusOf({ model: 'MiniLM', mobile: true, remoteEnabled: false, hasKey: false, trace: ready }).key).toBe('loreStatusPhone')
        expect(loreStatusOf({ model: 'MiniLM', mobile: false, remoteEnabled: false, hasKey: false, trace: ready }).key).toBe('loreStatusAsOf')
        expect(loreStatusOf({ model: 'nonsense', mobile: false, remoteEnabled: true, hasKey: true, trace: ready }).key).toBe('loreStatusKeywordsOnly')
        expect(loreStaticRefusal({ model: 'MiniLM', mobile: false, remoteEnabled: false, hasKey: true })).toBeNull()
    })

    test('new rule (T8): the provider notice names OpenAI for three models and Voyage AI for the Voyage models, and is null whenever the refusal is not', () => {
        const on = { mobile: false, remoteEnabled: true, hasKey: true }
        for (const model of ['ada', 'openai3small', 'openai3large']) {
            expect(loreProviderNotice({ model, ...on }), model).toEqual({ key: 'lorePrivacyProvider', params: { provider: 'OpenAI' } })
        }
        expect(loreProviderNotice({ model: 'voyageContext3', ...on })).toEqual({ key: 'lorePrivacyProvider', params: { provider: 'Voyage AI' } })
        for (const model of ['custom', 'nonsense', ...ALL_MODELS.filter(isLocalHypaModel)]) {
            expect(loreProviderNotice({ model, ...on }), model).toBeNull()
        }
        expect(loreProviderNotice({ model: 'openai3small', ...on, remoteEnabled: false })).toBeNull()
        expect(loreProviderNotice({ model: 'openai3small', ...on, hasKey: false })).toBeNull()
        expect(loreProviderNotice({ model: 'ada', ...on, mobile: true })).not.toBeNull()
        expect(loreStatusText({ key: 'lorePrivacyProvider', params: { provider: 'OpenAI' } })).toBe('Lorebook entries and the latest chat message are sent to OpenAI for matching by meaning.')
    })

    // regression reproducer: without a floor row voyageContext4 reads as keywords only and gets no provider notice
    test('voyageContext4 with a key is not refused and its notice names Voyage AI; without a key it reads as no key', () => {
        expect(LORE_REMOTE_PROVIDERS.voyageContext4).toBe('Voyage AI')
        const on = { mobile: false, remoteEnabled: true, hasKey: true }
        expect(loreStaticRefusal({ model: 'voyageContext4', ...on })).toBeNull()
        expect(loreProviderNotice({ model: 'voyageContext4', ...on })).toEqual({ key: 'lorePrivacyProvider', params: { provider: 'Voyage AI' } })
        expect(loreStaticRefusal({ model: 'voyageContext4', ...on, hasKey: false })).toBe('loreStatusNoKey')
    })

    test('new rule (T9): every model that is not local and has a floor row has a provider and a key slot', () => {
        for (const model of ALL_MODELS) {
            if (isLocalHypaModel(model) || loreDenseFloor(model) === null) continue
            expect(Object.prototype.hasOwnProperty.call(LORE_REMOTE_PROVIDERS, model), model).toBe(true)
            expect(loreKeySlot(model), model).not.toBeNull()
        }
    })

    test('a static refusal wins over a stale ready trace: phone and a model with no floor', () => {
        const ready = traceOf('c1:chat', dense('ready', null))
        expect(loreStatusOf({ model: 'MiniLM', mobile: true, remoteEnabled: false, hasKey: true, trace: ready }).key).toBe('loreStatusPhone')
        expect(loreStatusOf({ model: 'openai3small', mobile: false, remoteEnabled: false, hasKey: true, trace: ready }).key).toBe('loreStatusRemoteOff')
        expect(loreStatusOf({ model: 'MiniLM', mobile: false, remoteEnabled: false, hasKey: true, trace: ready }).key).toBe('loreStatusAsOf')
    })

    test('only the owner prefix of the chat key selects the trace', () => {
        const mine = traceOf('c1:chat-a', dense('ready', null))
        expect(ownerLoreTrace(mine, 'c1')).toBe(mine)
        expect(ownerLoreTrace(traceOf('c10:chat-a', dense('ready', null)), 'c1')).toBeNull()
        expect(ownerLoreTrace(traceOf('other:chat-a', dense('ready', null)), 'c1')).toBeNull()
        expect(ownerLoreTrace(mine, undefined)).toBeNull()
        expect(ownerLoreTrace(null, 'c1')).toBeNull()
    })

    test('regression reproducer (T10): the static refusal agrees with the real embedder gate for every model, switch, platform and key state', async () => {
        const processor = { getEmbeds: async () => [[1]], embedDocuments: async () => [] } as unknown as DenseProcessor
        const asKey = (reason: string | null, model: string): LoreStatusKey | null => {
            if (reason === null) return null
            // custom has no floor row, so the gate says no-floor while the settings name the custom model on its own.
            if (reason === 'no-floor' && model === 'custom') return 'loreStatusCustomModel'
            return LORE_REASON_KEYS[reason] ?? null
        }
        for (const remote of [true, false]) {
            for (const model of ALL_MODELS) {
                for (const mobile of [false, true]) {
                    for (const keyed of [true, false]) {
                        h.mobile = mobile
                        h.db.hypaModel = model
                        h.db.connections = []
                        if (keyed) {
                            await setServiceKey(h.db as unknown as Database, 'supaMemoryKey', 'SYN-openai')
                            await setServiceKey(h.db as unknown as Database, 'voyageApiKey', 'SYN-voyage')
                        }
                        const label = `${model} remote=${remote} mobile=${mobile} keyed=${keyed}`
                        const gate = loreEmbedder(remote, () => processor)
                        const refusal = loreStaticRefusal({ model, mobile, remoteEnabled: remote, hasKey: keyed || loreKeySlot(model) === null })
                        expect(refusal === null, label).toBe(gate.embedder !== null)
                        expect(refusal, label).toBe(asKey(gate.reason, model))
                    }
                }
            }
        }
    })
})
