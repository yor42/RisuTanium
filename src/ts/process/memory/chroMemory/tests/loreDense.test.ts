/**
 * The pure dense side of lore recall: the fixed floor table (MC-8128 local rows, hosted rows measured, MC-17041), the
 * cosine order and the RRF fusion with the floor gating membership only.
 *
 * G14 (T5) is a regression reproducer for the hosted rows and the remote switch: a missing row turns lore on that model
 * back to keywords only. The rest are guards for new behaviour.
 * Rows: G14 (floor table, MC-8124 no-floor, GPU twins), RG1b (fusion unit rows, F11), E5c (dense-only members come from
 * the top K only), and the cosine-order rules (width, zero norm, ties, top K).
 *
 * Shapes the tests assume (the implementation must match or the tests adapt):
 *  - `loreCosineOrder(q, vectors)`: `vectors` is index-aligned (`null`/`undefined` for a missing vector); the result is
 *    `Array<{ index: number, cosine: number }>`, best first.
 *  - `fuseLore(lex, dense, floor)`: `lex` is the lexical order as entry indexes; `dense` is the `loreCosineOrder` result;
 *    the result is `Array<{ index: number, score: number }>`, best first.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/platform', () => ({ isMobile: false }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({ hypaModel: 'MiniLM' }) }))
vi.mock('src/ts/globalApi.svelte', () => ({ globalFetch: async () => { throw new Error('no network in tests') } }))
vi.mock('src/ts/secretRef', () => ({ resolveSecret: async (s: string) => s }))
vi.mock('src/ts/util', () => ({ appendLastPath: (a: string, b: string) => `${a}/${b}` }))
vi.mock('src/ts/storage/saveYield', () => ({ yieldByMessage: async () => {} }))
vi.mock('../../transformers', () => ({ runEmbedding: async () => { throw new Error('no local model in tests') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(), setItem: vi.fn() }) } }))

import { DENSE_TOP_K } from '../dense'
import { isLocalHypaModel } from '../denseEmbedder'
import { FORK_ONLY_HYPA_MODELS, UPSTREAM_HYPA_MODELS } from '../../embeddingModels'
import { LORE_DENSE_FLOORS, LORE_REMOTE_DENSE, LORE_REMOTE_DOC_CHARS, fuseLore, loreCosineOrder, loreDenseFloor, loreFloorOf } from '../loreDense'

const MC_8128 = {
    MiniLM: 0.34, bgeSmallEn: 0.56, nomic: 0.64, multiMiniLM: 0.47, multiE5Small: 0.83, bgem3: 0.48, bgeM3Ko: 0.42,
    MiniLMGPU: 0.34, bgeSmallEnGPU: 0.56, nomicGPU: 0.64, multiMiniLMGPU: 0.47, bgem3GPU: 0.48, bgeM3KoGPU: 0.42,
}
const HOSTED = { ada: 0.87, openai3small: 0.40, openai3large: 0.38, voyageContext3: 0.39, voyageContext4: 0.30 }

describe('G14 the floor table is the MC-8128 local rows plus the five measured hosted rows', () => {
    test('regression reproducer (T5): LORE_DENSE_FLOORS deep-equals the 13 local rows and the five hosted rows', () => {
        expect({ ...LORE_DENSE_FLOORS }).toEqual({ ...MC_8128, ...HOSTED })
        expect(Object.keys(LORE_DENSE_FLOORS)).toHaveLength(18)
    })

    test('regression reproducer (T5): every model but custom has a row, so only custom gets no dense recall', () => {
        const all = [...UPSTREAM_HYPA_MODELS, ...FORK_ONLY_HYPA_MODELS]
        for (const model of all) {
            if (model === 'custom') expect(loreDenseFloor(model), model).toBeNull()
            else expect(loreDenseFloor(model), model).not.toBeNull()
        }
    })

    test('regression reproducer (T1): the remote switch ships true and a hosted document is cut to 2,000 code points', () => {
        expect(LORE_REMOTE_DENSE).toBe(true)
        expect(LORE_REMOTE_DOC_CHARS).toBe(2000)
    })

    test('guard: every key is a known model, every value finite in (-1, 1), each GPU twin equals its CPU row', () => {
        for (const [model, floor] of Object.entries(LORE_DENSE_FLOORS)) {
            expect(isLocalHypaModel(model) || model in HOSTED, model).toBe(true)
            expect(Number.isFinite(floor), model).toBe(true)
            expect(floor!, model).toBeGreaterThan(-1)
            expect(floor!, model).toBeLessThan(1)
            if (model.endsWith('GPU')) expect(floor, model).toBe(LORE_DENSE_FLOORS[model.slice(0, -3) as keyof typeof LORE_DENSE_FLOORS])
        }
        expect(LORE_DENSE_FLOORS).not.toHaveProperty('multiE5SmallGPU')
    })

    test('guard (new behaviour): loreDenseFloor reads the head model of a model key and is null (never Infinity) for a model with no row', () => {
        expect(loreDenseFloor('multiE5Small||||r1:d')).toBe(0.83)
        expect(loreDenseFloor('MiniLMGPU|||x')).toBe(0.34)
        expect(loreDenseFloor('bgeM3Ko|||')).toBe(0.42)
        expect(loreFloorOf('custom|http://x.invalid/v1|m|', null)).toBeNull()
        expect(loreFloorOf('custom|http://x.invalid/v1|m|', 0.6)).toBe(0.6)
        // The user's threshold never replaces a measured row or gives an unknown model one.
        expect(loreFloorOf('openai3small|||', 0.9)).toBe(LORE_DENSE_FLOORS.openai3small)
        expect(loreFloorOf('unknown-model|||', 0.9)).toBeNull()
        for (const key of ['custom|http://x.invalid/v1|m|', 'unknown-model|||', '']) {
            expect(loreDenseFloor(key), key).toBeNull()
        }
        expect(loreDenseFloor('openai3small|||')).toBe(0.40)
        expect(loreDenseFloor('voyageContext3|||')).toBe(0.39)
        expect(loreDenseFloor('voyageContext4|||')).toBe(0.30)
    })
})

describe('loreCosineOrder (guard, new behaviour)', () => {
    const q = Float32Array.from([1, 0])

    test('orders by cosine descending with ties to the lower index; width mismatches, zero norms and missing vectors are skipped', () => {
        const vectors = [
            Float32Array.from([0, 1]),
            Float32Array.from([1, 0]),
            null,
            Float32Array.from([1, 0, 0]),
            Float32Array.from([0, 0]),
            Float32Array.from([1, 0]),
            undefined,
        ]
        const order = loreCosineOrder(q, vectors)
        expect(order.map((r) => r.index)).toEqual([1, 5, 0])
        expect(order[0].cosine).toBeCloseTo(1, 6)
        expect(order[2].cosine).toBeCloseTo(0, 6)
    })

    test('a stored vector narrower than the query is not ranked', () => {
        const wide = Float32Array.from([1, 0])
        const order = loreCosineOrder(wide, [Float32Array.from([1]), Float32Array.from([1, 0])])
        expect(order.map((r) => r.index)).toEqual([1])
    })

    test('keeps only the top DENSE_TOP_K', () => {
        const vectors = Array.from({ length: DENSE_TOP_K + 40 }, (_, i) => Float32Array.from([1, i / 1000]))
        const order = loreCosineOrder(q, vectors)
        expect(order).toHaveLength(DENSE_TOP_K)
        expect(order[0].index).toBe(0)
    })
})

describe('fuseLore (guard, new behaviour)', () => {
    const dense = (pairs: Array<[number, number]>) => pairs.map(([index, cosine]) => ({ index, cosine }))

    test('RG1b unit: a lexical member below the floor keeps its dense term and outranks a lexical-only leader', () => {
        // L1 (index 0) is lexical rank 1 with no vector; L2 (index 1) is lexical rank 2 with the best cosine, below the floor.
        const fused = fuseLore([0, 1], dense([[1, 0.4], [5, 0.1]]), 0.5)
        expect(fused.map((r) => r.index)).toEqual([1, 0])
        expect(fused[0].score).toBeCloseTo(1 / 62 + 1 / 61, 9)
        expect(fused[1].score).toBeCloseTo(1 / 61, 9)
    })

    test('the floor gates membership only: a dense-only index below it is absent, one at or above it is a member', () => {
        const fused = fuseLore([0], dense([[7, 0.9], [8, 0.5], [9, 0.49]]), 0.5)
        expect(fused.map((r) => r.index).sort((a, b) => a - b)).toEqual([0, 7, 8])
        expect(fused.find((r) => r.index === 9)).toBeUndefined()
        expect(fused.find((r) => r.index === 7)!.score).toBeCloseTo(1 / 61, 9)
        expect(fused.find((r) => r.index === 8)!.score).toBeCloseTo(1 / 62, 9)
    })

    test('ties go to the lower lexical rank, then the lower index; a lexical member with no vector has only its lexical term', () => {
        const fused = fuseLore([3, 2], dense([[2, 0.9], [3, 0.8]]), 0.5)
        // Index 3: 1/61 + 1/62. Index 2: 1/62 + 1/61. Equal scores, lexical rank 1 (index 3) wins.
        expect(fused.map((r) => r.index)).toEqual([3, 2])
        const lexOnly = fuseLore([4, 6], [], 0.5)
        expect(lexOnly.map((r) => r.index)).toEqual([4, 6])
        expect(lexOnly[1].score).toBeCloseTo(1 / 62, 9)
    })

    test('E5c: a dense index outside the top K is not a dense-only member even above the floor', () => {
        // The caller hands the already-cut cosine order; an index absent from it has no dense term and cannot join.
        const top = loreCosineOrder(Float32Array.from([1, 0]), Array.from({ length: DENSE_TOP_K + 5 }, (_, i) => Float32Array.from([1, i / 1000])))
        const outside = DENSE_TOP_K + 4
        expect(top.some((r) => r.index === outside)).toBe(false)
        const fused = fuseLore([], top, 0.1)
        expect(fused.some((r) => r.index === outside)).toBe(false)
        expect(fused).toHaveLength(DENSE_TOP_K)
    })
})
