// Adapter from the benchmark corpus to the real ChroMemory modules in src: ChatUnitIndex (BM25 with the rare-term query
// builder), denseOrder and fuseOrders (RRF), and packForRoom (the greedy token-budget pack). Nothing here changes src.
// What it replaces: the chat capture (records are built directly), the embedder (embed.mjs, synthetic) and the token
// counter (approxTokens, below). Imported by the #985 harness and by the #986 judge spike.
import { ChatUnitIndex, RARE_SHARE, recordKeysOf, type IndexedUnit } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { DenseStore, denseOrder, fuseOrders, queryInput } from '../../../src/ts/process/memory/chroMemory/dense'
import { SHADOW_COUNT_CAP, type PackLine } from '../../../src/ts/process/memory/chroMemory/pack'
import { rawHash, type MessageRecord } from '../../../src/ts/process/memory/chroMemory/records'
import { packForRoom } from '../../../src/ts/process/memory/chroMemory/shadow'
import { embedText } from './embed.mjs'

export interface BenchRecord { role: 'user' | 'char', name: string, text: string }
export interface BenchQuery { id: string, kind: string, fact: number, text: string, relevant: Array<{ rec: number, marker: string }> }
export interface BenchChat { lang: string, seed: number, records: BenchRecord[], queries: BenchQuery[] }
export type EngineName = 'lexical' | 'hybrid' | 'dense'

export interface BenchCase {
    chat: BenchChat
    index: ChatUnitIndex
    units: readonly IndexedUnit[]
    d0: MessageRecord[]
    posOfKey: Map<string, number>
    store: DenseStore
    indexMs: number
    denseBuildMs: number
}

/**
 * Deterministic approximation of a token counter, NOT a real tokenizer: Hangul syllables count 1 each, other CJK 1 each,
 * everything else chars / 4 rounded up. The app counts with the active model's tokenizer; absolute token numbers here
 * are therefore approximate, ratios between engines on the same text are not affected by it.
 */
export function approxTokens(text: string): number {
    let cjk = 0
    let other = 0
    for (const ch of text) {
        if (/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)) cjk++
        else other++
    }
    return cjk + Math.ceil(other / 4)
}
/** The memory message's own overhead (role framing) in the block count. */
export const MESSAGE_OVERHEAD = 4
export const countText = async (t: string): Promise<number> => approxTokens(t)
export const countBlock = async (t: string): Promise<number> => approxTokens(t) + MESSAGE_OVERHEAD

export function buildCase(chat: BenchChat): BenchCase {
    const d0: MessageRecord[] = chat.records.map((r, i) => ({ chatId: 'bench', index: i, role: r.role, name: r.name, rawHash: rawHash(r.text), preWrap: r.text }))
    const t0 = performance.now()
    const index = new ChatUnitIndex('bench')
    index.reconcile(d0)
    const indexMs = performance.now() - t0
    const units = index.units()
    const keys = recordKeysOf(d0)
    const posOfKey = new Map<string, number>()
    keys.forEach((k, i) => posOfKey.set(k, i))
    const t1 = performance.now()
    const store = new DenseStore()
    store.useModel('synthetic-concept')
    for (const u of units) store.set(u, embedText(u.text))
    const denseBuildMs = performance.now() - t1
    return { chat, index, units, d0, posOfKey, store, indexMs, denseBuildMs }
}

export interface Ranked {
    order: IndexedUnit[]
    scored: number
    terms: string[]
    rankMs: number
    fuseMs: number
}

/** The ranking one send would produce for `queryText` under `engine`. rankMs is BM25; fuseMs is vectors plus fusion (no embed call: the synthetic embedder is in-process). */
export function rankQuery(c: BenchCase, queryText: string, engine: EngineName): Ranked {
    const t0 = performance.now()
    const lex = c.index.rank(queryText, RARE_SHARE)
    const rankMs = performance.now() - t0
    if (engine === 'lexical') return { order: lex.order, scored: lex.scored, terms: lex.terms, rankMs, fuseMs: 0 }
    const t1 = performance.now()
    const q = embedText(queryInput(queryText))
    const dense = denseOrder(c.store, c.units, q)
    if (engine === 'dense') {
        const seen = new Set(dense.top)
        const order = dense.top.map((i) => c.units[i])
        for (let i = c.units.length - 1; i >= 0; i--) if (!seen.has(i)) order.push(c.units[i])
        return { order, scored: dense.top.length, terms: lex.terms, rankMs, fuseMs: performance.now() - t1 }
    }
    const fused = fuseOrders(lex.order, lex.scored, c.units, dense.top)
    return { order: fused.order, scored: lex.scored, terms: lex.terms, rankMs, fuseMs: performance.now() - t1 }
}

/** The unit-level relevance of a query: the units whose record is labelled and whose text holds the marker. */
export function relevantUnits(c: BenchCase, q: BenchQuery): Set<IndexedUnit> {
    const out = new Set<IndexedUnit>()
    for (const u of c.units) {
        const pos = c.posOfKey.get(u.key)
        if (pos === undefined) continue
        if (q.relevant.some((r) => r.rec === pos && u.text.includes(r.marker))) out.add(u)
    }
    return out
}

export interface Packed {
    picks: IndexedUnit[]
    tokens: number
    lineTokens: number[]
    packMs: number
    capped: boolean
}

/** The app's pack over a ranked order, with the default budget, no make-room squeeze (room = budget) and the shadow count cap. */
export async function packOrder(c: BenchCase, order: readonly IndexedUnit[], budget: number): Promise<Packed> {
    const lineAt = (i: number): PackLine | undefined => {
        const unit = order[i]
        if (!unit) return undefined
        const pos = c.posOfKey.get(unit.key) ?? 0
        const rec = c.d0[pos]
        return { unit, pos, label: String(rec.index), name: rec.name, text: unit.text, rank: i + 1 }
    }
    const t0 = performance.now()
    const r = await packForRoom({ lineAt, budget, room: budget, countText, countBlock, countCap: SHADOW_COUNT_CAP, cache: new Map() })
    return { picks: r.picks.map((p) => p.unit), tokens: r.T, lineTokens: r.pickTokens, packMs: performance.now() - t0, capped: r.capped }
}
