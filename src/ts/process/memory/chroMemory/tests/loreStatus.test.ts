import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    mobile: false,
    db: { hypaModel: 'MiniLM' as string },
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
import { isLocalHypaModel, LORE_REMOTE_DENSE, loreEmbedder, resetDenseEmbedderForTests, type DenseProcessor } from '../denseEmbedder'
import type { ChroLoreTrace, LoreDenseStatus } from '../loreRecall'
import { denseReasonText, loreDenseLine, loreStaticRefusal, loreStatusOf, loreStatusText, LORE_STATUS_REMOTE_DENSE, ownerLoreTrace, type LoreStatusKey } from '../loreStatus'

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

const ok = { model: 'MiniLM', mobile: false, remoteEnabled: false }
const text = (key: LoreStatusKey, params: Record<string, string> = {}) => loreStatusText({ key, params })

beforeEach(() => {
    resetDenseEmbedderForTests()
    h.mobile = false
    h.db.hypaModel = 'MiniLM'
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

    test('a static refusal wins over a stale ready trace: phone, online model, and a model with no floor', () => {
        const ready = traceOf('c1:chat', dense('ready', null))
        expect(loreStatusOf({ model: 'MiniLM', mobile: true, remoteEnabled: false, trace: ready }).key).toBe('loreStatusPhone')
        expect(loreStatusOf({ model: 'openai3small', mobile: false, remoteEnabled: false, trace: ready }).key).toBe('loreStatusRemoteOff')
        expect(loreStatusOf({ model: 'openai3small', mobile: true, remoteEnabled: false, trace: ready }).key).toBe('loreStatusRemoteOff')
        expect(loreStatusOf({ model: 'openai3small', mobile: false, remoteEnabled: true, trace: ready }).key).toBe('loreStatusKeywordsOnly')
        expect(loreStatusOf({ model: 'MiniLM', mobile: false, remoteEnabled: false, trace: ready }).key).toBe('loreStatusAsOf')
        expect(loreStaticRefusal({ model: 'MiniLM', mobile: false, remoteEnabled: false })).toBeNull()
    })

    test('only the owner prefix of the chat key selects the trace', () => {
        const mine = traceOf('c1:chat-a', dense('ready', null))
        expect(ownerLoreTrace(mine, 'c1')).toBe(mine)
        expect(ownerLoreTrace(traceOf('c10:chat-a', dense('ready', null)), 'c1')).toBeNull()
        expect(ownerLoreTrace(traceOf('other:chat-a', dense('ready', null)), 'c1')).toBeNull()
        expect(ownerLoreTrace(mine, undefined)).toBeNull()
        expect(ownerLoreTrace(null, 'c1')).toBeNull()
    })

    test('the settings pages assume the same remote switch the embedder gate ships with', () => {
        expect(LORE_STATUS_REMOTE_DENSE).toBe(LORE_REMOTE_DENSE)
    })

    test('the static refusal agrees with the embedder gate for every model, on a phone and off it', () => {
        const processor = { getEmbeds: async () => [[1]], embedDocuments: async () => [] } as unknown as DenseProcessor
        for (const model of ALL_MODELS) {
            for (const mobile of [false, true]) {
                h.mobile = mobile
                h.db.hypaModel = model
                const gate = loreEmbedder(false, () => processor)
                const refusal = loreStaticRefusal({ model, mobile, remoteEnabled: false })
                expect(refusal === 'loreStatusRemoteOff', `${model} mobile=${mobile} remote`).toBe(gate.reason === 'remote-not-enabled')
                expect(refusal === 'loreStatusPhone', `${model} mobile=${mobile} phone`).toBe(gate.reason === 'local-model-on-phone')
                expect(isLocalHypaModel(model), model).toBe(!(refusal === 'loreStatusRemoteOff'))
            }
        }
    })
})
