// Candidate generators for the #1002 measurement. Each one turns the same index and vectors into an ordered list of units
// that a judge would reorder (the candidates) and that the packer would walk (the order). Nothing here changes src: the
// lexical side is ChatUnitIndex.rank, the dense side is denseOrder, and every fusion or union goes through the app's own
// fuseOrders, so a union member keeps its rank-based score within each list (a unit past the other list's cap loses that list's term).
import { RARE_SHARE, type IndexedUnit } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { DENSE_TOP_K, denseOrder, fuseOrders, queryInput } from '../../../src/ts/process/memory/chroMemory/dense'
import { embedText } from './embed.mjs'
import type { BenchCase } from './engine'

/** How many fused candidates a judge sees under today's ranking (the Tier A proposal's call width). */
export const TODAY_WIDTH = 30

export type GenMode = 'rrf' | 'union' | 'lex' | 'dense'

export interface GenSpec {
    id: string
    mode: GenMode
    /** Last user messages joined into the lexical query (1 = the newest alone). */
    lexN: number
    /** Last user messages joined into the dense query. */
    denseM: number
    /** union / lex: the lexical list's cap. */
    L?: number
    /** union / dense: the dense list's cap. */
    D?: number
}

export interface LexRes {
    order: IndexedUnit[]
    scored: number
    terms: string[]
    ms: number
}
export interface DenseRes {
    top: number[]
    embedMs: number
    ms: number
}

export interface Generated {
    /** What the packer walks. */
    order: IndexedUnit[]
    /** What a judge would be handed: the first TODAY_WIDTH of today's fused order, or the whole union / capped list. */
    cands: IndexedUnit[]
    /** Time to build the lists and fuse them, without the (synthetic, in-process) query embed call. */
    ms: number
    embedMs: number
}

export function lexOf(c: BenchCase, text: string): LexRes {
    const t0 = performance.now()
    const r = c.index.rank(text, RARE_SHARE)
    return { order: r.order, scored: r.scored, terms: r.terms, ms: performance.now() - t0 }
}

export function denseOf(c: BenchCase, text: string): DenseRes {
    const t0 = performance.now()
    const q = embedText(queryInput(text))
    const embedMs = performance.now() - t0
    const t1 = performance.now()
    const d = denseOrder(c.store, c.units, q)
    return { top: d.top, embedMs, ms: performance.now() - t1 }
}

/** Builds one generator's output from already-computed lexical and dense lists; their measured time is charged to it. */
export function generate(c: BenchCase, spec: GenSpec, lex: LexRes, dense: DenseRes): Generated {
    const t0 = performance.now()
    let order: IndexedUnit[]
    let cands: IndexedUnit[]
    if (spec.mode === 'rrf') {
        order = fuseOrders(lex.order, lex.scored, c.units, dense.top).order
        cands = order.slice(0, TODAY_WIDTH)
    } else if (spec.mode === 'union') {
        // Lexical top L (scored units only, so a query with no keyword hit adds none) plus dense top D, fused by RRF.
        const l = Math.min(spec.L ?? 0, lex.scored)
        order = fuseOrders(lex.order.slice(0, l), l, c.units, dense.top.slice(0, spec.D ?? 0)).order
        cands = order
    } else if (spec.mode === 'lex') {
        order = lex.order.slice(0, Math.min(spec.L ?? 0, lex.scored))
        cands = order
    } else {
        order = dense.top.slice(0, spec.D ?? 0).map((i) => c.units[i])
        cands = order
    }
    const usesLex = spec.mode !== 'dense'
    const usesDense = spec.mode !== 'lex'
    const own = performance.now() - t0
    const ms = own + (usesLex ? lex.ms : 0) + (usesDense ? dense.ms : 0)
    return { order, cands, ms, embedMs: usesDense ? dense.embedMs : 0 }
}

/** Cap on the lists a union may take (the dense side never exceeds the app's own 200). */
export const DENSE_CAP = DENSE_TOP_K

const sym = (k: number): GenSpec => ({ id: `union L${k} D${k} N1 M1`, mode: 'union', lexN: 1, denseM: 1, L: k, D: k })

/** Every generator the harness measures. Ids are the row keys of the report. */
export function allSpecs(): GenSpec[] {
    const out: GenSpec[] = []
    for (const n of [1, 2, 3]) for (const m of [1, 2, 3]) out.push({ id: `rrf N${n} M${m}`, mode: 'rrf', lexN: n, denseM: m })
    for (const k of [10, 15, 20, 30, 45]) out.push(sym(k))
    out.push({ id: 'union L10 D30 N1 M1', mode: 'union', lexN: 1, denseM: 1, L: 10, D: 30 })
    out.push({ id: 'union L30 D10 N1 M1', mode: 'union', lexN: 1, denseM: 1, L: 30, D: 10 })
    for (const k of [20, 30]) {
        for (const n of [1, 2, 3]) for (const m of [1, 2, 3]) if (n !== 1 || m !== 1) out.push({ id: `union L${k} D${k} N${n} M${m}`, mode: 'union', lexN: n, denseM: m, L: k, D: k })
    }
    for (const n of [1, 2, 3]) out.push({ id: `lex-only L30 N${n}`, mode: 'lex', lexN: n, denseM: 1, L: 30 })
    for (const m of [1, 2, 3]) out.push({ id: `dense-only D30 M${m}`, mode: 'dense', lexN: 1, denseM: m, D: 30 })
    return out
}
