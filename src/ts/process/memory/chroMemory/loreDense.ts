import { DENSE_TOP_K, RRF_K } from './dense'
import type { HypaModel } from '../embeddingModels'

/**
 * Dense side of lore recall: the per-model cosine floor, the cosine order and the reciprocal-rank fusion with the lexical
 * order. Pure: the only value import is `dense.ts`, so the recall step stays loadable without the embedding stack.
 */

/**
 * Whether lore recall may use a hosted embedding provider. With it false a hosted model keeps lore lexical and makes no
 * embedding or network call, so no lore text leaves the device.
 */
export const LORE_REMOTE_DENSE = true

/**
 * The most code points of one lore entry a hosted model embeds; a local model embeds the whole text. Not part of the lore
 * model key: changing it needs a new lore key tag, or rows embedded at the old cut are served for the new one.
 */
export const LORE_REMOTE_DOC_CHARS = 2000

/**
 * The cosine a dense-only lore candidate must reach, per model. The local rows are the p99 of unrelated pairs on a synthetic
 * EN and KO set (the higher language for multilingual models), measured with @huggingface/transformers 3.8.1 on Node CPU
 * q8 (MC-8128); a GPU twin carries its CPU twin's value and was not measured. The hosted rows (ada, openai3small,
 * openai3large, voyageContext3) were measured through the provider APIs on the same synthetic set with the same rule
 * (MC-8128 rule); ada's low Korean recall is accepted. voyageContext4 was measured on a newer, easier set
 * (Agents/Tools/lore-floor), where the rule gives 0.25; its row is stricter so that it lets through about as few unrelated
 * entries as voyageContext3 does at its own row (MC-17041). A model with no row gets no dense recall;
 * the custom model takes its floor from the user's own setting (`loreFloorOf`).
 */
export const LORE_DENSE_FLOORS: Readonly<Partial<Record<HypaModel, number>>> = {
    MiniLM: 0.34,
    bgeSmallEn: 0.56,
    nomic: 0.64,
    multiMiniLM: 0.47,
    multiE5Small: 0.83,
    bgem3: 0.48,
    bgeM3Ko: 0.42,
    MiniLMGPU: 0.34,
    bgeSmallEnGPU: 0.56,
    nomicGPU: 0.64,
    multiMiniLMGPU: 0.47,
    bgem3GPU: 0.48,
    bgeM3KoGPU: 0.42,
    ada: 0.87,
    openai3small: 0.40,
    openai3large: 0.38,
    voyageContext3: 0.39,
    voyageContext4: 0.30,
}

/** The threshold the settings page suggests to start from for a custom embedding model, whose scores nobody measured. */
export const LORE_CUSTOM_FLOOR_START = 0.5

/** The floor of a model key (`<model>|...`), or null when the model has no row; never an infinite floor. */
export function loreDenseFloor(modelKey: string): number | null {
    const model = modelKey.split('|')[0]
    if (!Object.prototype.hasOwnProperty.call(LORE_DENSE_FLOORS, model)) return null
    const floor = (LORE_DENSE_FLOORS as Record<string, number | undefined>)[model]
    return typeof floor === 'number' && Number.isFinite(floor) ? floor : null
}

/** The floor a send uses: the user's own for the custom model (null while none is set), else the model's row. */
export function loreFloorOf(modelKey: string, customFloor: number | null): number | null {
    return modelKey.split('|')[0] === 'custom' ? customFloor : loreDenseFloor(modelKey)
}

export interface LoreCosine {
    index: number
    cosine: number
}

/**
 * Cosine of `q` against each index-aligned vector, best first, ties to the lower index, cut to the top `DENSE_TOP_K`.
 * A missing vector, a width different from the query's and a zero vector are skipped.
 */
export function loreCosineOrder(q: Float32Array, vectors: ReadonlyArray<Float32Array | null | undefined>): LoreCosine[] {
    let qNorm = 0
    for (let k = 0; k < q.length; k++) qNorm += q[k] * q[k]
    qNorm = Math.sqrt(qNorm)
    if (!(qNorm > 0)) return []
    const out: LoreCosine[] = []
    for (let index = 0; index < vectors.length; index++) {
        const v = vectors[index]
        if (!v || v.length !== q.length) continue
        let dot = 0
        let norm = 0
        for (let k = 0; k < v.length; k++) {
            dot += v[k] * q[k]
            norm += v[k] * v[k]
        }
        if (!(norm > 0)) continue
        const cosine = dot / (Math.sqrt(norm) * qNorm)
        if (Number.isFinite(cosine)) out.push({ index, cosine })
    }
    out.sort((a, b) => b.cosine - a.cosine || a.index - b.index)
    return out.length > DENSE_TOP_K ? out.slice(0, DENSE_TOP_K) : out
}

export interface LoreFused {
    index: number
    score: number
}

/**
 * Reciprocal-rank fusion of the lexical order (`lex`, entry indexes best first) and the cosine order. Members are every
 * lexical index plus every dense index at or above `floor`: the floor gates membership only, so a lexical member below it
 * keeps its dense term. A member absent from the cosine order has no dense term. Best first; ties go to the lower lexical
 * rank, then the lower index.
 */
export function fuseLore(lex: readonly number[], dense: readonly LoreCosine[], floor: number): LoreFused[] {
    const lexRank = new Map<number, number>()
    lex.forEach((index, pos) => {
        if (!lexRank.has(index)) lexRank.set(index, pos + 1)
    })
    const denseRank = new Map<number, number>()
    dense.forEach((d, pos) => denseRank.set(d.index, pos + 1))
    const members = new Set<number>(lexRank.keys())
    for (const d of dense) if (d.cosine >= floor) members.add(d.index)
    const out: Array<LoreFused & { lexRank: number }> = []
    for (const index of members) {
        const lr = lexRank.get(index)
        const dr = denseRank.get(index)
        const score = (lr === undefined ? 0 : 1 / (RRF_K + lr)) + (dr === undefined ? 0 : 1 / (RRF_K + dr))
        out.push({ index, score, lexRank: lr ?? Infinity })
    }
    out.sort((a, b) => b.score - a.score || a.lexRank - b.lexRank || a.index - b.index)
    return out.map(({ index, score }) => ({ index, score }))
}
