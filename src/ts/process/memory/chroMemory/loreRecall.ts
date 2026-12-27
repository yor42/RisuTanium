// Spec 5.4 lore recall: ranks the lore entries the scan evaluated and missed on the primary key, and returns the ones to
// place. The scan owns the lore budget and the miss rule and enforces both on whatever this step returns. No import
// from util.ts: the entry hash is injected, so the S4 harness can load this module as it is.
import type { Message } from 'src/ts/storage/database.svelte'
import { loreEntryName } from '../../loreUse'
import { splitLoreKeys } from '../../loreKeys'
import { DenseTimeoutError, QUERY_TIMEOUT_MS, currentDensePause, isEnglishOnlyHypaModel, pauseDenseAfter, queryInput, raceTimeout, type DenseEmbedder, type DenseEmbedderResult, type DenseState } from './dense'
import { hasCjkScript, tokenize, type Bm25Index } from './lexical'
import { createLoreLiveLookup, loreFingerprint, type LoreIndexInfo, type LoreIndexStore, type LoreLiveLookup, type LoreScanEntries, type ReadyLoreIndex } from './loreIndex'
import { fuseLore, loreCosineOrder, loreDenseFloor } from './loreDense'
import { LORE_PICKS_DEFAULT } from './lorePicks'
import type { LoreVectorSource, LoreVectorStatus } from './loreVectorFill'
import { rawHash } from './records'
import type { LtmSettings } from './settings'
import { chroLoreTrace } from './traceStore'

/** Decorators whose presence on an entry keeps it out of lore recall: the author's own rule decided the miss, or the entry is placed specially. */
export const EXCLUDED_DECORATORS: ReadonlySet<string> = new Set([
    'probability',
    'activate_only_after',
    'activate_only_every',
    'keep_activate_after_match',
    'dont_activate_after_match',
    'is_greeting',
    'activate',
    'dont_activate',
    'additional_keys',
    'exclude_keys',
    'exclude_keys_all',
    'position',
    'depth',
    'reverse_depth',
    'role',
    'disable_ui_prompt',
    'ignore_on_max_context',
    'end',
    'scan_depth',
])

/** Every `inject_*` decorator is excluded by prefix. */
export const EXCLUDED_DECORATOR_PREFIX = 'inject_'

/** Decorators that change how a key matches but not whether the author meant the entry to stay unmatched. */
export const NEUTRAL_DECORATORS: ReadonlySet<string> = new Set([
    'priority',
    'match_full_word',
    'match_partial_word',
    'recursive',
    'unrecursive',
    'no_recursive_search',
])

/** Scan decorators that only return false so the next fallback line runs; judged by the fallback lines' own names. */
export const INERT_DECORATORS: ReadonlySet<string> = new Set([
    'instruct_depth',
    'reverse_instruct_depth',
    'instruct_scan_depth',
    'is_user_icon',
])

export function isExcludedDecorator(name: string): boolean {
    return EXCLUDED_DECORATORS.has(name) || name.startsWith(EXCLUDED_DECORATOR_PREFIX)
}

/** The entry fields lore recall reads, as the scan's `fullLore` carries them. */
export interface LoreRecallEntry {
    key: string
    content: string
    id?: string | null
    mode?: string
    selective?: boolean
    useRegex?: boolean
    comment?: string
}

export interface LoreRender {
    text: string
    tokens: number
}

/** What the scan hands the step after its cut; every field is read-only for the step. */
export interface LoreRecallView extends LoreScanEntries {
    entries: ReadonlyArray<LoreRecallEntry>
    /** Final-pass keyword misses by `entries` index: the stripped body and the decorator names the scan saw. */
    missed: ReadonlyMap<number, { body: string, decorators: readonly string[] }>
    cutForBudget: boolean
    loreToken: number
    unusedTokens: number
    /** `min(unusedTokens, cap)`, the budget the scan will enforce. */
    limit: number
    /** The `id` of every child entry: a parent linked by a child already reaches the prompt through it. */
    linkedIds: ReadonlySet<string>
    /** The scan's side-effect-free render and token count for entry `index`, cached per index. */
    render(index: number): Promise<LoreRender>
}

export interface LoreRecallTap {
    /** The `loreRecallCap` the step was built with. */
    cap: number
    /** The entries to place, best first. Any list is accepted; the scan drops what it must not place. */
    run(view: LoreRecallView): Promise<number[]> | number[]
}

export type LoreRecallOutcome =
    | 'placed'
    | 'would-place'
    | 'budget-cut'
    | 'no-budget'
    | 'no-query'
    | 'index-building'
    | 'no-candidates'
    | 'nothing-admitted'
    | 'nothing-fit'
    | 'error'

export interface ChroLoreTraceItem {
    source: { kind: 'lore', from: 'character' | 'chat' | 'module', index: number, name: string }
    /** `lexical` is 0 for an entry the lexical list does not hold; `dense` and `fused` are null on the lexical path. */
    rank: { lexical: number, dense: number | null, fused: number | null }
    score: number
    tokens: number
    /** The entry's cosine to the query; present only on the dense path, null when the entry has no vector. */
    cosine?: number | null
}

/** What the dense side of one send did; absent on the trace when the step has no embedder. */
export interface LoreDenseStatus {
    state: DenseState
    /** Why the state is off, paused or limited: an embedder refusal, a provider class or a persistence mode; null otherwise. */
    reason: string | null
    /** Eligible candidates that have a vector. */
    vectors: number
    /** Statically eligible keyword misses. */
    candidates: number
    /** Fused members the lexical list did not hold. */
    denseOnly: number
    floor: number | null
    /** The best cosine of the send, present for the custom model only: the settings page shows it beside the threshold. */
    customBest?: number
    queryMs: number
    ms: number
}

export interface ChroLoreTrace {
    v: 1
    chatKey: string
    at: number
    ms: number
    mode: 'shadow' | 'inject'
    outcome: LoreRecallOutcome
    query: { chars: number, terms: number }
    budget: { loreToken: number, unused: number, cap: number, limit: number, used: number }
    candidates: { missed: number, staticExcluded: number, linked: number, duplicate: number, identityMiss: number, eligible: number }
    admission: { tau: number | null, rejected: number }
    index: LoreIndexInfo
    items: ChroLoreTraceItem[]
    renders: number
    droppedEmpty: number
    trimmed: { removed: number } | null
    dense?: LoreDenseStatus
    error?: string
}

/** The admission threshold for lore (an S4 output, tuned by the harness). */
export const LORE_TAU = 0.02

/** The most entries recalled per send when the owner sets no cap (an S4 output); see `lorePicksOf`. */
export const LORE_MAX_PICKS = LORE_PICKS_DEFAULT

/** Bounds the CBS work a send spends on candidates it may drop: 2N + 2 renders for the default cap. */
export const LORE_MAX_RENDERS = 2 * LORE_MAX_PICKS + 2

/** The render bound that goes with a cap of `maxPicks` entries: 2N + 2. */
function rendersFor(maxPicks: number): number {
    return 2 * maxPicks + 2
}

/** The query is the last this many code points of the newest sent message. */
export const LORE_QUERY_CHARS = 500

const ERROR_MAX_CHARS = 200

export function staticExclusion(entry: LoreRecallEntry, decorators: readonly string[], linkedIds: ReadonlySet<string>): 'static' | 'linked' | null {
    for (const name of decorators) if (isExcludedDecorator(name)) return 'static'
    if (entry.selective === true || entry.useRegex === true) return 'static'
    if (entry.mode === 'folder' || entry.mode === 'child' || entry.mode === 'constant') return 'static'
    if (!splitLoreKeys(entry.key ?? '', false).some((k) => k.trim().length > 0)) return 'static'
    if (entry.id != null && linkedIds.has(entry.id)) return 'linked'
    return null
}

export function staticallyEligible(entry: LoreRecallEntry, decorators: readonly string[], linkedIds: ReadonlySet<string>): boolean {
    return staticExclusion(entry, decorators, linkedIds) === null
}

/** The tail of the newest sent message's raw `data`; '' when there is none. A surrogate pair is never split. */
export function loreQueryOf(messages: Message[], splitSent: (messages: Message[]) => { sent: Message[] }): string {
    const newest = splitSent(messages).sent.at(-1)
    const data = newest?.data
    if (typeof data !== 'string') return ''
    const points = Array.from(data)
    return points.length <= LORE_QUERY_CHARS ? data : points.slice(points.length - LORE_QUERY_CHARS).join('')
}

export interface ScoredLoreDoc {
    doc: number
    score: number
}

export interface LoreScoring {
    /** Admitted documents with a positive score, best first, ties to the lower document id. */
    ranked: ScoredLoreDoc[]
    /** Documents that scored but failed admission. */
    rejected: number
    qTokens: string[]
}

/**
 * The single lexical scoring function of lore recall. Admission (spec 5.6) keeps a document only when it holds a query
 * token whose document frequency is at most max(1, floor(tau x N)); that is exactly a positive BM25 score over the rare
 * query tokens, so no document text is tokenized again. A score of 0 is never ranked.
 */
export function scoreLoreCandidates(index: Bm25Index, query: string, tau: number | null): LoreScoring {
    const qTokens = [...new Set(tokenize(query))]
    const scores = index.scoreTokens(qTokens)
    let adm: Float64Array | null = null
    if (tau !== null) {
        const lim = Math.max(1, Math.floor(tau * index.size))
        adm = index.scoreTokens(qTokens.filter((t) => {
            const df = index.df(t)
            return df >= 1 && df <= lim
        }))
    }
    const ranked: ScoredLoreDoc[] = []
    let rejected = 0
    for (let doc = 0; doc < scores.length; doc++) {
        if (!(scores[doc] > 0)) continue
        if (adm !== null && !(adm[doc] > 0)) {
            rejected++
            continue
        }
        ranked.push({ doc, score: scores[doc] })
    }
    ranked.sort((a, b) => b.score - a.score || a.doc - b.doc)
    return { ranked, rejected, qTokens }
}

export interface LoreRecallDeps {
    store: LoreIndexStore
    /** The scan's content-hash fallback, `(c) => pickHashRand(5555, c)`. */
    hash(content: string): number
    now(): number
    tau?: number | null
    /** The owner's effective cap (`lorePicksOf`); defaults to `LORE_MAX_PICKS`. */
    maxPicks?: number
    /** Defaults to 2 x `maxPicks` + 2. */
    maxRenders?: number
    /** Dense ranking is on only with all three of `embedder`, `vectors` and a floor; without `embedder` the step is purely lexical. */
    embedder?: () => DenseEmbedderResult
    vectors?: LoreVectorSource
    /** The model's cosine floor, or null for a model that has none; defaults to the fixed MC-8128 table. */
    denseFloor?: (modelKey: string) => number | null
    queryTimeoutMs?: number
}

interface LoreDenseOff {
    kind: 'off'
    reason: string
    floor: number | null
}

interface LoreDenseOn {
    kind: 'on'
    embedder: DenseEmbedder
    modelKey: string
    floor: number
    vectors: LoreVectorSource
    st: LoreVectorStatus
}

/** What the dense side of a send is, settled before the recall step runs. */
type LoreDenseContext = LoreDenseOff | LoreDenseOn

/** The dense result the walk consumes: the fused order and each member's lexical and dense standing. */
interface LoreDenseRun {
    fused: Array<{ index: number, score: number }>
    lexicalOf: Map<number, { rank: number, score: number }>
    denseRankOf: Map<number, number>
    cosineOf: Map<number, number>
}

export interface LoreRecallStepArgs {
    mode: 'shadow' | 'inject'
    settings: Pick<LtmSettings, 'loreRecallCap'>
    query: string
    /** The owning character's id, the first part of the index key. */
    ownerKey: string
    chatKey: string
    deps: LoreRecallDeps
}

let lastLoreTrace: ChroLoreTrace | null = null

function publishLoreTrace(trace: ChroLoreTrace): void {
    lastLoreTrace = trace
    try {
        chroLoreTrace.set(trace)
    } catch {
        // A subscriber's throw must not fail the send.
    }
}

/** Re-publishes this chat's last lore trace with the number of recalled entries step 1 removed. */
export function markLoreRecallTrimmed(chatKey: string, removed: number): void {
    try {
        const t = lastLoreTrace
        if (!t || t.chatKey !== chatKey) return
        publishLoreTrace({ ...t, trimmed: { removed } })
    } catch {
        // A trace mark never fails a send.
    }
}

/** Drops this chat's lore trace when a send ran no recall, so the modal never shows a send that carried no lore as injected. */
export function clearLoreRecallTrace(chatKey: string): void {
    try {
        if (!lastLoreTrace || lastLoreTrace.chatKey !== chatKey) return
        lastLoreTrace = null
        chroLoreTrace.set(null)
    } catch {
        // A trace clear never fails a send.
    }
}

function sourceOfIndex(view: LoreScanEntries, i: number): { from: 'character' | 'chat' | 'module', index: number } {
    if (i < view.characterCount) return { from: 'character', index: i }
    const chatIndex = i - view.characterCount
    if (chatIndex < view.chatCount) return { from: 'chat', index: chatIndex }
    return { from: 'module', index: chatIndex - view.chatCount }
}

function offStatus(reason: string, floor: number | null): LoreDenseStatus {
    return { state: 'off', reason, vectors: 0, candidates: 0, denseOnly: 0, floor, queryMs: 0, ms: 0 }
}

function errorText(e: unknown): string {
    return (e instanceof Error ? e.message : String(e)).slice(0, ERROR_MAX_CHARS)
}

export function createLoreRecallStep(args: LoreRecallStepArgs): LoreRecallTap {
    const { mode, settings, query, ownerKey, chatKey, deps } = args
    const tau = deps.tau === undefined ? LORE_TAU : deps.tau
    const maxPicks = deps.maxPicks ?? LORE_MAX_PICKS
    const maxRenders = deps.maxRenders ?? rendersFor(maxPicks)
    const safeNow = (): number => {
        try {
            return deps.now()
        } catch {
            return 0
        }
    }
    return {
        cap: settings.loreRecallCap,
        async run(view) {
            const startedAt = safeNow()
            const trace: ChroLoreTrace = {
                v: 1,
                chatKey,
                at: startedAt,
                ms: 0,
                mode,
                outcome: 'no-candidates',
                query: { chars: query.length, terms: 0 },
                budget: { loreToken: view.loreToken, unused: view.unusedTokens, cap: settings.loreRecallCap, limit: view.limit, used: 0 },
                candidates: { missed: view.missed.size, staticExcluded: 0, linked: 0, duplicate: 0, identityMiss: 0, eligible: 0 },
                admission: { tau, rejected: 0 },
                index: { state: 'none', entries: 0, buildMs: 0 },
                items: [],
                renders: 0,
                droppedEmpty: 0,
                trimmed: null,
            }
            const dense = denseContext()
            let picks: number[] = []
            try {
                picks = await recallInto(trace, view, dense)
            } catch (e) {
                picks = []
                trace.outcome = 'error'
                trace.error = errorText(e)
                trace.items = []
                trace.budget.used = 0
            }
            requestFill(view, dense, trace.outcome)
            trace.ms = Math.max(0, safeNow() - startedAt)
            publishLoreTrace(trace)
            return mode === 'inject' && trace.outcome === 'placed' ? picks : []
        },
    }

    /** Settles what the dense side of this send is; null when the step has no embedder. A throw is an `internal` off, never an error. */
    function denseContext(): LoreDenseContext | null {
        if (!deps.embedder) return null
        try {
            const resolved = deps.embedder()
            if (!resolved.embedder) return { kind: 'off', reason: resolved.reason ?? 'unavailable', floor: null }
            const modelKey = resolved.embedder.modelKey
            const floor = (deps.denseFloor ?? loreDenseFloor)(modelKey)
            if (floor === null) return { kind: 'off', reason: 'no-floor', floor: null }
            if (!deps.vectors) return { kind: 'off', reason: 'internal', floor }
            return { kind: 'on', embedder: resolved.embedder, modelKey, floor, vectors: deps.vectors, st: deps.vectors.prepare(modelKey) }
        } catch {
            return { kind: 'off', reason: 'internal', floor: null }
        }
    }

    /** Asks the fill to cover this lore. It never embeds or awaits, and it does not depend on how far the dense path got. */
    function requestFill(view: LoreRecallView, dense: LoreDenseContext | null, outcome: LoreRecallOutcome): void {
        if (!dense || dense.kind !== 'on' || dense.st.storage === 'none' || dense.st.stopped || outcome === 'error') return
        try {
            dense.vectors.request({
                ownerKey,
                entries: view.entries,
                moduleOwners: view.moduleOwners,
                linkedIds: view.linkedIds,
                modelKey: dense.modelKey,
                fingerprint: loreFingerprint(view),
            })
        } catch {
            // A fill request never fails the send.
        }
    }

    async function recallInto(trace: ChroLoreTrace, view: LoreRecallView, dense: LoreDenseContext | null): Promise<number[]> {
        if (dense && dense.kind === 'off') trace.dense = offStatus(dense.reason, dense.floor)
        const ready = deps.store.ensure(ownerKey, view)
        trace.index = deps.store.info()
        if (view.cutForBudget) {
            trace.outcome = 'budget-cut'
            return []
        }
        if (!(view.limit > 0)) {
            trace.outcome = 'no-budget'
            return []
        }
        if (query === '') {
            trace.outcome = 'no-query'
            return []
        }
        if (!ready) {
            trace.outcome = 'index-building'
            return []
        }
        const scoring = scoreLoreCandidates(ready.bm25, query, tau)
        trace.query.terms = scoring.qTokens.length
        trace.admission.rejected = scoring.rejected
        const lookup = createLoreLiveLookup(view, (i) => view.missed.has(i), deps.hash)
        const taken: number[] = []
        const takenSet = new Set<number>()
        let used = 0
        let rebuild = false
        let run: LoreDenseRun | null = null
        if (dense && dense.kind === 'on') {
            const counted = { ...trace.candidates }
            try {
                run = await denseRunOf(trace, view, dense, ready, scoring, lookup, () => { rebuild = true })
            } catch {
                run = null
                rebuild = false
                trace.candidates = counted
                trace.dense = offStatus('internal', dense.floor)
            }
        }
        if (scoring.ranked.length === 0 && (!run || run.fused.length === 0)) {
            trace.outcome = scoring.rejected > 0 ? 'nothing-admitted' : 'no-candidates'
            return []
        }
        const place = async (i: number, lexical: number, score: number, ranks: { dense: number | null, fused: number, cosine: number | null } | null): Promise<void> => {
            trace.candidates.eligible++
            trace.renders++
            const rendered = await view.render(i)
            if (rendered.text.trim() === '') {
                trace.droppedEmpty++
                return
            }
            if (!(used + rendered.tokens <= view.limit)) return
            used += rendered.tokens
            taken.push(i)
            takenSet.add(i)
            const src = sourceOfIndex(view, i)
            const item: ChroLoreTraceItem = {
                source: { kind: 'lore', from: src.from, index: src.index, name: loreEntryName(view.entries[i]) },
                rank: ranks ? { lexical, dense: ranks.dense, fused: ranks.fused } : { lexical, dense: null, fused: null },
                score,
                tokens: rendered.tokens,
            }
            if (ranks) item.cosine = ranks.cosine
            trace.items.push(item)
        }
        if (run) {
            for (let f = 0; f < run.fused.length; f++) {
                if (taken.length >= maxPicks || trace.renders >= maxRenders) break
                const i = run.fused[f].index
                if (takenSet.has(i)) continue
                const lexical = run.lexicalOf.get(i)
                await place(i, lexical?.rank ?? 0, lexical?.score ?? 0, { dense: run.denseRankOf.get(i) ?? null, fused: f + 1, cosine: run.cosineOf.get(i) ?? null })
            }
        } else for (let rank = 0; rank < scoring.ranked.length; rank++) {
            if (taken.length >= maxPicks || trace.renders >= maxRenders) break
            const { doc, score } = scoring.ranked[rank]
            const res = lookup.resolve(ready.docs[doc])
            if (res.kind === 'prefiltered') continue
            if (res.indexes.length === 0) {
                trace.candidates.identityMiss++
                rebuild = true
                continue
            }
            if (res.indexes.length >= 2) {
                trace.candidates.duplicate++
                continue
            }
            const i = res.indexes[0]
            if (takenSet.has(i)) continue
            const record = view.missed.get(i)
            if (!record) continue
            const exclusion = staticExclusion(view.entries[i], record.decorators, view.linkedIds)
            if (exclusion === 'linked') {
                trace.candidates.linked++
                continue
            }
            if (exclusion === 'static') {
                trace.candidates.staticExcluded++
                continue
            }
            await place(i, rank + 1, score, null)
        }
        trace.budget.used = used
        if (rebuild) deps.store.requestRebuild(ownerKey, view)
        if (taken.length === 0) {
            trace.outcome = 'nothing-fit'
            return []
        }
        trace.outcome = mode === 'inject' ? 'placed' : 'would-place'
        return taken
    }

    /**
     * The dense side of one send, after the lexical scoring: null whenever dense is unavailable (the walk then stays
     * lexical), otherwise the fused order. It awaits only the raced query, never the store, the load or an entry embed.
     */
    async function denseRunOf(
        trace: ChroLoreTrace,
        view: LoreRecallView,
        dense: LoreDenseOn,
        ready: ReadyLoreIndex,
        scoring: LoreScoring,
        lookup: LoreLiveLookup,
        markRebuild: () => void,
    ): Promise<LoreDenseRun | null> {
        const { vectors, st, embedder, modelKey, floor } = dense
        const startedAt = safeNow()
        const record = (state: DenseState, reason: string | null, extra: Partial<LoreDenseStatus> = {}): null => {
            trace.dense = { state, reason, vectors: 0, candidates: 0, denseOnly: 0, floor, queryMs: 0, ms: Math.max(0, safeNow() - startedAt), ...extra }
            return null
        }
        if (st.storage === 'none') return record('off', 'no-store')
        if (st.storage === 'pending') return record('building', 'loading')
        if (st.stopped) return record('paused', 'error')
        const pause = currentDensePause()
        if (pause) return record('paused', pause.reason)
        if (!st.loaded) return record('building', 'loading')

        // Eligible candidates: keyword misses that pass the static rules with the scan's own decorators and hold a body.
        const candidates: Array<{ i: number, hash: string }> = []
        for (const [i, missed] of view.missed) {
            const entry = view.entries[i]
            if (!entry || missed.body === '') continue
            if (staticExclusion(entry, missed.decorators, view.linkedIds) !== null) continue
            candidates.push({ i, hash: rawHash(missed.body) })
        }
        const stored: Array<Float32Array | undefined> = new Array<Float32Array | undefined>(view.entries.length)
        let have = 0
        for (const c of candidates) {
            const v = vectors.lookup(modelKey, c.hash)
            if (!v) continue
            stored[c.i] = v
            have++
        }
        if (have < candidates.length) vectors.noteMissing()
        const counts = { vectors: have, candidates: candidates.length }
        if (isEnglishOnlyHypaModel(modelKey.split('|')[0]) && hasCjkScript(query)) return record('off', 'script', counts)
        if (candidates.length === 0) return record('off', 'no-candidates', counts)
        if (have === 0) return record('building', st.busy ? 'fill-busy' : 'no-vectors', counts)
        if (st.busy) return record('partial', 'fill-busy', counts)
        if (st.queryPending) return record('off', 'query-pending', counts)

        const queryStart = safeNow()
        const pending = (async () => embedder.embedQuery(queryInput(query)))()
        vectors.trackQuery(pending)
        let q: Float32Array
        try {
            q = await raceTimeout(pending, deps.queryTimeoutMs ?? QUERY_TIMEOUT_MS)
        } catch (e) {
            const queryMs = Math.max(0, safeNow() - queryStart)
            if (e instanceof DenseTimeoutError) return record('off', 'timeout', { ...counts, queryMs })
            return record('paused', pauseDenseAfter(e), { ...counts, queryMs })
        }
        const queryMs = Math.max(0, safeNow() - queryStart)
        if (candidates.some((c) => stored[c.i] !== undefined && stored[c.i]!.length !== q.length)) vectors.noteQueryDim(modelKey, q.length)
        const order = loreCosineOrder(q, stored)

        // The lexical list, resolved eagerly into live entries by the same rules the lexical walk applies.
        const lexicalOf = new Map<number, { rank: number, score: number }>()
        const blocked = new Set<number>()
        const lex: number[] = []
        for (let rank = 0; rank < scoring.ranked.length; rank++) {
            const { doc, score } = scoring.ranked[rank]
            const res = lookup.resolve(ready.docs[doc])
            if (res.kind === 'prefiltered') continue
            if (res.indexes.length === 0) {
                trace.candidates.identityMiss++
                markRebuild()
                continue
            }
            if (res.indexes.length >= 2) {
                trace.candidates.duplicate++
                for (const j of res.indexes) blocked.add(j)
                continue
            }
            const i = res.indexes[0]
            if (lexicalOf.has(i)) continue
            const missed = view.missed.get(i)
            if (!missed) continue
            const exclusion = staticExclusion(view.entries[i], missed.decorators, view.linkedIds)
            if (exclusion === 'linked') {
                trace.candidates.linked++
                continue
            }
            if (exclusion === 'static') {
                trace.candidates.staticExcluded++
                continue
            }
            lexicalOf.set(i, { rank: rank + 1, score })
            lex.push(i)
        }
        const denseRankOf = new Map<number, number>()
        const cosineOf = new Map<number, number>()
        order.forEach((d, pos) => {
            denseRankOf.set(d.index, pos + 1)
            cosineOf.set(d.index, d.cosine)
        })
        const fused = fuseLore(lex, order, floor).filter((m) => !blocked.has(m.index))
        let reason: string | null = null
        if (st.storage === 'memory-only') reason = 'persist-failed'
        else if (st.storage === 'read-only') reason = 'read-only'
        else if (st.capped) reason = 'cap'
        record(have === candidates.length ? 'ready' : 'partial', reason, {
            ...counts,
            denseOnly: fused.reduce((n, m) => n + (lexicalOf.has(m.index) ? 0 : 1), 0),
            queryMs,
            ...(modelKey.startsWith('custom|') && order.length > 0 ? { customBest: order[0].cosine } : {}),
        })
        return { fused, lexicalOf, denseRankOf, cosineOf }
    }
}
