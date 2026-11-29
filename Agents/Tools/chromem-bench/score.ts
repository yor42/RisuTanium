// Scores one ranked order for one query: rank metrics over the full order and the pack outcome under the budget.
// Shared by the baseline harness and the #986 judge spike, so both score a ranking the same way.
import type { IndexedUnit } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { packOrder, type BenchCase, type Packed } from './engine'
import { precisionAt, recallAt } from './metrics.mjs'

export interface QueryScore {
    p1: number
    p3: number
    p5: number
    p10: number
    r5: number
    r10: number
    r30: number
    mrr: number
    /** Relevant units among the packed lines / all relevant units. */
    packRecall: number
    /** Relevant units among the packed lines / packed lines. */
    packPrecision: number
    /** The injected block's counted tokens (T): what the send pays. */
    packTokens: number
    packLines: number
    /** Tokens spent on relevant lines / injected line tokens. */
    relTokenShare: number
    relevantTotal: number
}

export function rankFlags(order: readonly IndexedUnit[], rel: ReadonlySet<IndexedUnit>): boolean[] {
    return order.map((u) => rel.has(u))
}

export function scoreOrder(order: readonly IndexedUnit[], rel: ReadonlySet<IndexedUnit>, packed: Packed): QueryScore {
    const flags = rankFlags(order, rel)
    const total = rel.size
    const first = flags.indexOf(true)
    const relPicked = packed.picks.filter((u) => rel.has(u))
    const lineSum = packed.lineTokens.reduce((a, b) => a + b, 0)
    const relTok = packed.picks.reduce((a, u, i) => a + (rel.has(u) ? packed.lineTokens[i] : 0), 0)
    return {
        p1: precisionAt(flags, 1),
        p3: precisionAt(flags, 3),
        p5: precisionAt(flags, 5),
        p10: precisionAt(flags, 10),
        r5: recallAt(flags, 5, total),
        r10: recallAt(flags, 10, total),
        r30: recallAt(flags, 30, total),
        mrr: first < 0 ? 0 : 1 / (first + 1),
        packRecall: total ? relPicked.length / total : 0,
        packPrecision: packed.picks.length ? relPicked.length / packed.picks.length : 0,
        packTokens: packed.tokens,
        packLines: packed.picks.length,
        relTokenShare: lineSum ? relTok / lineSum : 0,
        relevantTotal: total,
    }
}

export async function scoreRanking(c: BenchCase, order: readonly IndexedUnit[], rel: ReadonlySet<IndexedUnit>, budget: number): Promise<{ score: QueryScore, packed: Packed }> {
    const packed = await packOrder(c, order, budget)
    return { score: scoreOrder(order, rel, packed), packed }
}
