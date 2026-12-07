import { CCardLib } from '@risuai/ccardlib'
import { beginInFlight, inFlightChatCount, inFlightSince, subscribeInFlight } from '../../inFlightWork'
import {
    DENSE_BATCH,
    DENSE_BATCH_TIMEOUT_MS,
    DENSE_IDLE_MS,
    DENSE_READY_WAIT_MS,
    DenseTimeoutError,
    currentDensePause,
    pauseDenseAfter,
    type DenseEmbedder,
    type DenseEmbedderResult,
} from './dense'
import { LORE_BUILD_CHUNK, isIndexedMode } from './loreIndex'
import { staticExclusion, type LoreRecallEntry } from './loreRecall'
import type { LoreStorage, LoreVectorCache } from './loreVectors'
import { rawHash } from './records'

/**
 * The background fill of the lore vector cache, and the source the lore recall step reads. It embeds every statically
 * eligible entry of the current lore at idle, never on the send path: `request` only keeps references and arms timers.
 * Its quiet/idle rule, single run, batch race and shared provider pause mirror `denseIndexer.ts`.
 *
 * Every await is bounded and every asynchronous result is applied only while the run's model is still the current one.
 */

/** Requests whose result the fill gave up on and that have not settled yet; a run starts only below this. */
const UNSETTLED_CAP = 2
/** The fill persists after this many embedded batches of one run, and at every exit. */
const PERSIST_EVERY_BATCHES = 64
/** Failed runs in a row after which a model is left alone until it changes or the page restarts. */
const MAX_FAILED_RUNS = 3

export interface LoreVectorStatus {
    storage: LoreStorage
    /** The stored vectors of the model have been read, so a missing vector is really missing. */
    loaded: boolean
    stopped: boolean
    /** An embedding batch is in flight. */
    busy: boolean
    capped: boolean
    /** A lore query of an earlier send has not settled yet. */
    queryPending: boolean
}

/** What the scan hands the fill: references only, read when the fill runs. */
export interface LoreFillRequest {
    ownerKey: string
    entries: ReadonlyArray<LoreRecallEntry>
    moduleOwners: readonly string[]
    linkedIds: ReadonlySet<string>
    modelKey: string
    fingerprint: string
}

export interface LoreVectorSource {
    prepare(modelKey: string): LoreVectorStatus
    lookup(modelKey: string, textHash: string): Float32Array | undefined
    noteQueryDim(modelKey: string, dim: number): void
    /** The step saw an eligible candidate without a vector. */
    noteMissing(): void
    /** Counts a lore query as unsettled until it settles, either way. */
    trackQuery(query: Promise<unknown>): void
    request(req: LoreFillRequest): void
}

export interface LoreVectorFill extends LoreVectorSource {
    resetForTests(): void
}

export interface LoreVectorFillDeps {
    /** The embedder for the owner of the job; a refusal ends the job, so a setting turned off mid-fill stops the next batch. */
    embedder: (ownerKey: string) => DenseEmbedderResult
}

interface Job {
    req: LoreFillRequest
    key: string
}

type BatchOutcome =
    | { kind: 'ok', vectors: Float32Array[] }
    | { kind: 'error', error: unknown }
    | { kind: 'timeout' }

/**
 * How a run ended. `done` and `cap` finish the job; `drop` ends it until a later request; `rearm` runs again through the
 * normal plan (a change, a pause or lost quiet); `wait` runs again no sooner than the idle time; `fail` is a failed run.
 */
type Exit = 'done' | 'cap' | 'drop' | 'rearm' | 'wait' | 'fail'

/** `p`'s value, or null when it did not settle within `ms` or rejected; the timer never outlives `p`. */
function bounded<T>(p: Promise<T>, ms: number): Promise<T | null> {
    return new Promise<T | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), ms)
        p.then(
            (v) => {
                clearTimeout(timer)
                resolve(v)
            },
            () => {
                clearTimeout(timer)
                resolve(null)
            },
        )
    })
}

const macrotask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

function visible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

const tupleOf = (req: LoreFillRequest): string => `${req.ownerKey}\u0000${req.fingerprint}\u0000${req.modelKey}`

/** The entries the fill embeds: indexed, statically eligible and with a non-empty body, keyed by the body's hash. */
async function buildTargets(req: LoreFillRequest, stale: () => boolean): Promise<Map<string, string> | null> {
    const out = new Map<string, string>()
    for (let start = 0; start < req.entries.length; start += LORE_BUILD_CHUNK) {
        const end = Math.min(req.entries.length, start + LORE_BUILD_CHUNK)
        for (let i = start; i < end; i++) {
            const entry = req.entries[i]
            if (!isIndexedMode(entry.mode)) continue
            const decorators: string[] = []
            let body: string
            try {
                body = CCardLib.decorator.parse(entry.content, (name) => {
                    decorators.push(name)
                })
            } catch {
                continue
            }
            if (body.length === 0 || staticExclusion(entry, decorators, req.linkedIds) !== null) continue
            const hash = rawHash(body)
            if (!out.has(hash)) out.set(hash, body)
        }
        await macrotask()
        if (stale()) return null
    }
    return out
}

export function createLoreVectorFill(cache: LoreVectorCache, deps: LoreVectorFillDeps): LoreVectorFill {
    let job: Job | null = null
    let running = false
    let generation = 0
    let quietSince: number | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let unsubscribe: (() => void) | null = null
    let currentKey: string | null = null
    let unsettledBatches = 0
    let unsettledQueries = 0
    let failures = 0
    let stoppedKey: string | null = null
    let lastRunModel: string | null = null
    let firstGcDone = false
    let completedKey: string | null = null
    let cappedKey: string | null = null
    let missingNoted = false

    function refreshQuiet(): void {
        if (inFlightChatCount() === 0 && visible()) {
            if (quietSince === null) quietSince = Date.now()
        } else {
            quietSince = null
        }
    }

    function clearTimer(): void {
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
    }

    function attach(): void {
        if (unsubscribe) return
        const stop = subscribeInFlight(onChange)
        const watch = typeof document !== 'undefined'
        if (watch) document.addEventListener('visibilitychange', onChange)
        unsubscribe = () => {
            stop()
            if (watch) document.removeEventListener('visibilitychange', onChange)
        }
    }

    function drop(): void {
        job = null
        clearTimer()
        if (unsubscribe) {
            unsubscribe()
            unsubscribe = null
        }
    }

    function onChange(): void {
        if (!job || running) return
        refreshQuiet()
        clearTimer()
        timer = setTimeout(tick, 0)
    }

    /** The ms before a run may start; 0 means now, null means wait for an event. */
    function plan(): number | null {
        if (unsettledBatches >= UNSETTLED_CAP) return null
        const pause = currentDensePause()
        if (pause) return Math.max(1, pause.until - Date.now())
        if (quietSince === null) return null
        const idle = Date.now() - quietSince
        if (idle < DENSE_IDLE_MS) return DENSE_IDLE_MS - idle
        // A young embed token (a query or a batch of another consumer) may be a cold model load; a hung one is not waited on.
        const since = inFlightSince('embed')
        if (since !== null) {
            const age = Date.now() - since
            if (age < DENSE_BATCH_TIMEOUT_MS) return DENSE_BATCH_TIMEOUT_MS - age
        }
        return 0
    }

    function tick(): void {
        timer = null
        if (!job || running) return
        if (job.req.modelKey === stoppedKey || job.req.modelKey !== currentKey) {
            drop()
            return
        }
        refreshQuiet()
        const wait = plan()
        if (wait === null) return
        if (wait === 0) {
            void run()
            return
        }
        timer = setTimeout(tick, wait)
    }

    /** Races one batch against the batch timeout; a result after the timeout is discarded. */
    function embedBatch(embedder: DenseEmbedder, texts: string[]): Promise<BatchOutcome> {
        const mine = generation
        const request = (async () => embedder.embedDocuments(texts))()
        unsettledBatches++
        return new Promise<BatchOutcome>((resolve) => {
            let decided = false
            const limit = setTimeout(() => {
                if (decided) return
                decided = true
                resolve({ kind: 'timeout' })
            }, DENSE_BATCH_TIMEOUT_MS)
            const settle = (outcome: BatchOutcome): void => {
                if (mine === generation) unsettledBatches--
                if (decided) {
                    if (mine === generation) onChange()
                    return
                }
                decided = true
                clearTimeout(limit)
                resolve(outcome)
            }
            request.then(
                (vectors) => settle({ kind: 'ok', vectors }),
                (error: unknown) => settle({ kind: 'error', error }),
            )
        })
    }

    function noteModelRun(modelKey: string): void {
        if (lastRunModel !== modelKey) {
            lastRunModel = modelKey
            failures = 0
            if (stoppedKey !== modelKey) stoppedKey = null
        }
    }

    async function run(): Promise<void> {
        const mine = generation
        const started = job
        if (!started) return
        const modelKey = started.req.modelKey
        running = true
        const state: { endToken: (() => void) | null, wrote: boolean, token: number | null } = { endToken: null, wrote: false, token: null }
        let exit: Exit = 'rearm'
        const stale = (): boolean => mine !== generation || job !== started || currentKey !== modelKey
        const failRun = (e: unknown): Exit => {
            pauseDenseAfter(e)
            failures++
            return 'fail'
        }

        async function work(): Promise<Exit> {
            const first = deps.embedder(started.req.ownerKey)
            if (first.embedder === null || first.embedder.modelKey !== modelKey) return 'drop'
            noteModelRun(modelKey)
            const opened = await bounded(cache.open(modelKey), DENSE_READY_WAIT_MS)
            if (stale()) return 'rearm'
            if (opened === null) return 'wait'
            if (opened.storage === 'none' || opened.storage === 'pending') return 'drop'
            if (!opened.loaded) return cache.info().model === modelKey ? 'drop' : 'wait'
            if (opened.storage === 'read-only') return 'drop'

            const bodies = await buildTargets(started.req, stale)
            if (bodies === null) return 'rearm'
            const hashes = [...bodies.keys()]
            const token = cache.protect(modelKey, hashes)
            state.token = token
            if (!firstGcDone) {
                if (cache.storage() === 'persist') {
                    const collected = await bounded(cache.gc(token), DENSE_READY_WAIT_MS)
                    if (stale()) return 'rearm'
                    if (collected === null) return 'wait'
                }
                firstGcDone = true
            }
            if (stale()) return 'rearm'
            if (!cache.isLoaded(modelKey)) return 'wait'

            const missing = hashes.filter((h) => cache.lookup(modelKey, h) === undefined)
            if (missing.length === 0) return 'done'

            let dim = 0
            let batches = 0
            let capGcDone = false
            let at = 0
            while (at < missing.length) {
                if (stale()) return 'rearm'
                if (!cache.isLoaded(modelKey)) return 'wait'
                refreshQuiet()
                if (currentDensePause() || quietSince === null || Date.now() - quietSince < DENSE_IDLE_MS) return 'rearm'
                const resolved = deps.embedder(started.req.ownerKey)
                if (resolved.embedder === null || resolved.embedder.modelKey !== modelKey) return 'drop'
                const capBytes = cache.info().capBytes
                let size = Math.min(DENSE_BATCH, missing.length - at)
                if (dim > 0 && cache.protectedBytes() + size * dim * 4 > capBytes) {
                    if (!capGcDone && cache.storage() === 'persist') {
                        capGcDone = true
                        if ((await bounded(cache.gc(token), DENSE_READY_WAIT_MS)) === null) return stale() ? 'rearm' : 'wait'
                        if (stale()) return 'rearm'
                    }
                    const room = Math.floor((capBytes - cache.protectedBytes()) / (dim * 4))
                    if (room <= 0) {
                        cache.markCapped()
                        return 'cap'
                    }
                    size = Math.min(size, room)
                }
                const slice = missing.slice(at, at + size)
                state.endToken ??= beginInFlight('embed')
                const outcome = await embedBatch(resolved.embedder, slice.map((h) => bodies.get(h) ?? ''))
                if (mine !== generation) return 'rearm'
                if (outcome.kind === 'timeout') return failRun(new DenseTimeoutError())
                if (outcome.kind === 'error') return failRun(outcome.error)
                const vectors = outcome.vectors
                if (vectors.length !== slice.length) return failRun(new Error('embedding count mismatch'))
                dim = vectors[0].length
                if (dim < 1 || vectors.some((v) => v.length !== dim)) return failRun(new Error('embedding width mismatch'))
                // Rows go to the model they were embedded for; the cache keeps them out of any other model's memory.
                const fit = Math.max(0, Math.floor((capBytes - cache.protectedBytes()) / (dim * 4)))
                const keep = Math.min(vectors.length, fit)
                cache.add(modelKey, slice.slice(0, keep).map((h, i) => ({ textHash: h, vec: vectors[i] })))
                state.wrote = true
                failures = 0
                if (keep < vectors.length) {
                    cache.markCapped()
                    return 'cap'
                }
                at += size
                if (++batches % PERSIST_EVERY_BATCHES === 0) void cache.persist()
                if (stale()) return 'rearm'
                // A macrotask between batches lets a chat or a visibility change land before the next check.
                await macrotask()
                if (mine !== generation) return 'rearm'
            }
            return 'done'
        }

        try {
            exit = await work()
        } catch (e) {
            if (mine === generation) exit = failRun(e)
        } finally {
            state.endToken?.()
            if (mine === generation) {
                const current = job === started
                if (state.wrote) {
                    void cache.persist()
                    if (state.token !== null && current && currentKey === modelKey) void cache.gc(state.token)
                }
                running = false
                finish(started, exit, modelKey, current)
            }
        }
    }

    /** The job's fate after a run: finished, dropped until a later request, or armed again. */
    function finish(started: Job, exit: Exit, modelKey: string, current: boolean): void {
        if (exit === 'done') completedKey = started.key
        if (exit === 'cap') cappedKey = started.key
        if (exit === 'fail' && failures >= MAX_FAILED_RUNS) {
            stoppedKey = modelKey
            if (current) drop()
        }
        if (!job) return
        const ends = exit === 'done' || exit === 'cap' || exit === 'drop'
        if (ends && current) {
            drop()
            return
        }
        if (job.req.modelKey === stoppedKey || job.req.modelKey !== currentKey) {
            drop()
            return
        }
        clearTimer()
        timer = setTimeout(tick, exit === 'wait' ? DENSE_IDLE_MS : 0)
    }

    function request(req: LoreFillRequest): void {
        currentKey = req.modelKey
        if (stoppedKey !== null && stoppedKey !== req.modelKey) {
            stoppedKey = null
            failures = 0
        }
        if (stoppedKey === req.modelKey) return
        const key = tupleOf(req)
        if (key === cappedKey) return
        if (key === completedKey && !missingNoted) return
        if (job !== null && job.key === key) return
        missingNoted = false
        job = { req, key }
        attach()
        refreshQuiet()
        if (!running) {
            clearTimer()
            timer = setTimeout(tick, 0)
        }
    }

    function prepare(modelKey: string): LoreVectorStatus {
        currentKey = modelKey
        cache.useModel(modelKey)
        const info = cache.info()
        return {
            storage: info.storage,
            loaded: cache.isLoaded(modelKey),
            stopped: stoppedKey === modelKey,
            busy: unsettledBatches > 0,
            capped: info.capped,
            queryPending: unsettledQueries > 0,
        }
    }

    function trackQuery(query: Promise<unknown>): void {
        const mine = generation
        unsettledQueries++
        const done = (): void => {
            if (mine === generation && unsettledQueries > 0) unsettledQueries--
        }
        query.then(done, done)
    }

    function resetForTests(): void {
        generation++
        drop()
        running = false
        quietSince = null
        currentKey = null
        unsettledBatches = 0
        unsettledQueries = 0
        failures = 0
        stoppedKey = null
        lastRunModel = null
        firstGcDone = false
        completedKey = null
        cappedKey = null
        missingNoted = false
        cache.resetForTests()
    }

    return {
        prepare,
        lookup: (modelKey, textHash) => cache.lookup(modelKey, textHash),
        noteQueryDim: (modelKey, dim) => cache.noteQueryDim(modelKey, dim),
        noteMissing: () => {
            missingNoted = true
        },
        trackQuery,
        request,
        resetForTests,
    }
}
