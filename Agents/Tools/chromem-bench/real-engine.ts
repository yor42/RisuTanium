// Real-vector variant of engine.ts for the #996 N2/N3 corpus (gen-corpus.mjs chat files, embed-real.mjs vectors). engine.ts embeds
// in-process through the synthetic concept table and cannot take external vectors, so this file builds the same path (ChatUnitIndex
// BM25 with the rare-term query builder, DenseStore, denseOrder, fuseOrders, packForRoom through engine.ts's packOrder) with the
// vectors read from the S2 cache. Nothing here changes src or engine.ts.
// Vector rule: S2 embeds whole messages and queries, not units. Every unit of a message (a long message splits into several
// units) is given that message's vector, the same for every arm; a unit-level embedding would split long messages finer.
// Consequence: long records share one vector across their units, so the dense side cannot tell the units of one long record
// apart (the long profile and the pos:outside strata); only the lexical side separates them.
// Query variants: `single` ranks the newest message alone; `kw3` ranks the newest message joined with the two messages before it
// (prevIdx of the query; context.mjs lastMessages, as the #1002 study does for the lexical side). Its dense vector is the mean
// of the three unit-normalised vectors, because the joined text is not in the S2 cache.
import fs from 'node:fs'
import path from 'node:path'
import { ChatUnitIndex, RARE_SHARE, recordKeysOf, type IndexedUnit } from '../../../src/ts/process/memory/chroMemory/chatIndex'
import { DenseStore, denseOrder, fuseOrders } from '../../../src/ts/process/memory/chroMemory/dense'
import { HEADER } from '../../../src/ts/process/memory/chroMemory/pack'
import { rawHash, type MessageRecord } from '../../../src/ts/process/memory/chroMemory/records'
import { lastMessages } from './context.mjs'
import { packOrder, type BenchCase, type EngineName, type Packed } from './engine'

export interface RealMessage { role: 'user' | 'assistant', text: string }
export interface RealFact {
    id: string
    actor?: string
    answerValue: string
    itemToken: string
    marker: string
    recordIdx: number[]
    markerIdx: number
    markerOffset: number
    markerInFirst500: boolean
    profile: 'short' | 'long'
    buried?: boolean
}
export interface RealQuery { id: string, kind: string, factId: string | null, text: string, prevIdx: number[] }
export interface RealChat {
    id: string
    row: string
    lang: string
    seed: number
    cast: string[]
    messages: RealMessage[]
    facts: RealFact[]
    queries: RealQuery[]
    distractors?: { instruction?: Array<{ idx: number }>, nearDup?: Array<{ idx: number, ofFact?: string }> }
    stats?: Record<string, unknown>
}
export interface Vectors { model: string, dims: number, messages: Float32Array[], queries: Float32Array[] }
export type Variant = 'single' | 'kw3'

/** Every chat-*.json of a corpus directory, in file-name order. */
export function loadChats(dir: string): RealChat[] {
    return fs.readdirSync(dir).filter((f) => /^chat-.+\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as RealChat)
}

/** The S2 cache of one chat: <vecDir>/<chatId>.f32 (messages then queries, row-major) with its .json header. */
export function loadVectors(vecDir: string, chat: RealChat): Vectors {
    const head = JSON.parse(fs.readFileSync(path.join(vecDir, `${chat.id}.json`), 'utf8')) as { model: string, dims: number, messages: number, queries: number }
    if (head.messages !== chat.messages.length || head.queries !== chat.queries.length) throw new Error(`vector cache of ${chat.id} does not match the chat file`)
    const buf = fs.readFileSync(path.join(vecDir, `${chat.id}.f32`))
    const all = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
    if (all.length !== (head.messages + head.queries) * head.dims) throw new Error(`vector file of ${chat.id} has the wrong size`)
    const rows: Float32Array[] = []
    for (let i = 0; i < head.messages + head.queries; i++) rows.push(all.slice(i * head.dims, (i + 1) * head.dims))
    return { model: head.model, dims: head.dims, messages: rows.slice(0, head.messages), queries: rows.slice(head.messages) }
}

export interface RealCase extends BenchCase {
    real: RealChat
    vecs: Vectors
    factById: Map<string, RealFact>
    instructionRecords: Set<number>
}

export function buildRealCase(chat: RealChat, vecs: Vectors): RealCase {
    const d0: MessageRecord[] = chat.messages.map((m, i) => ({ chatId: chat.id, index: i, role: m.role === 'user' ? 'user' : 'char', name: m.role === 'user' ? 'User' : 'Char', rawHash: rawHash(m.text), preWrap: m.text }))
    const t0 = performance.now()
    const index = new ChatUnitIndex(chat.id)
    index.reconcile(d0)
    const indexMs = performance.now() - t0
    const units = index.units()
    const keys = recordKeysOf(d0)
    const posOfKey = new Map<string, number>()
    keys.forEach((k, i) => posOfKey.set(k, i))
    const t1 = performance.now()
    const store = new DenseStore()
    store.useModel(vecs.model)
    for (const u of units) {
        const pos = posOfKey.get(u.key)
        if (pos !== undefined) store.set(u, vecs.messages[pos])
    }
    const denseBuildMs = performance.now() - t1
    const records = chat.messages.map((m, i) => ({ role: d0[i].role as 'user' | 'char', name: d0[i].name, text: m.text }))
    return {
        chat: { lang: chat.lang, seed: chat.seed, records, queries: [] }, index, units, d0, posOfKey, store, indexMs, denseBuildMs,
        real: chat, vecs, factById: new Map(chat.facts.map((f) => [f.id, f])),
        instructionRecords: new Set((chat.distractors?.instruction ?? []).map((d) => d.idx)),
    }
}

/** The text a ranking of this query variant is built from. */
export function lexicalText(c: RealCase, q: RealQuery, variant: Variant): string {
    if (variant === 'single') return q.text
    const priors = q.prevIdx.slice(0, 2).map((i) => c.real.messages[i].text)
    return lastMessages(priors, q.text, 3)
}

function unitNorm(v: Float32Array): Float32Array {
    let s = 0
    for (let i = 0; i < v.length; i++) s += v[i] * v[i]
    const n = Math.sqrt(s)
    return n > 0 ? v.map((x) => x / n) : v
}

/** The dense query vector of a variant: the query's own vector, or the mean of the unit-normalised three. */
export function denseVector(c: RealCase, qi: number, variant: Variant): Float32Array {
    const own = c.vecs.queries[qi]
    if (variant === 'single') return own
    const q = c.real.queries[qi]
    const parts = [...q.prevIdx.slice(0, 2).map((i) => c.vecs.messages[i]), own].map(unitNorm)
    const out = new Float32Array(own.length)
    for (const p of parts) for (let d = 0; d < out.length; d++) out[d] += p[d] / parts.length
    return out
}

/** The ranking one send would produce under `engine`, with vectors from the cache (same calls as engine.ts rankQuery). */
export function rankReal(c: RealCase, qi: number, engine: EngineName, variant: Variant): { order: IndexedUnit[], scored: number } {
    const lex = c.index.rank(lexicalText(c, c.real.queries[qi], variant), RARE_SHARE)
    if (engine === 'lexical') return { order: lex.order, scored: lex.scored }
    const dense = denseOrder(c.store, c.units, denseVector(c, qi, variant))
    if (engine === 'dense') {
        const seen = new Set(dense.top)
        const order = dense.top.map((i) => c.units[i])
        for (let i = c.units.length - 1; i >= 0; i--) if (!seen.has(i)) order.push(c.units[i])
        return { order, scored: dense.top.length }
    }
    return { order: fuseOrders(lex.order, lex.scored, c.units, dense.top).order, scored: lex.scored }
}

/** The gold units of a fact: the units of the marker's record that hold the marker sentence (else the unit covering its offset). */
export function goldUnits(c: RealCase, fact: RealFact): Set<IndexedUnit> {
    const ofRecord = c.units.filter((u) => c.posOfKey.get(u.key) === fact.markerIdx)
    const holding = ofRecord.filter((u) => u.text.includes(fact.marker))
    if (holding.length) return new Set(holding)
    const covering = ofRecord.filter((u) => u.off <= fact.markerOffset && fact.markerOffset < u.off + u.text.length)
    return new Set(covering.slice(0, 1))
}

export const pack = (c: RealCase, order: readonly IndexedUnit[], budget: number): Promise<Packed> => packOrder(c, order, budget)

/** The recalled block as the main model sees it: the app's heading, then the packed units in chat order, one `name: text` line each. */
export function blockText(c: RealCase, picks: readonly IndexedUnit[]): string {
    if (!picks.length) return ''
    const sorted = picks.slice().sort((a, b) => (c.posOfKey.get(a.key) ?? 0) - (c.posOfKey.get(b.key) ?? 0) || a.off - b.off)
    const lines = sorted.map((u) => `${c.d0[c.posOfKey.get(u.key) ?? 0].name}: ${u.text}`)
    return `${HEADER}\n${lines.join('\n')}`
}
