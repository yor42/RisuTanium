import { deflateSync } from 'fflate'
import type { ExportCancelToken } from '../exportCancel'
import { MEASURE } from '../process/memory/measureFlag'
import { shouldBypassFrozenPagePaths } from '../storage/tauriByteTransport'
import type { BlockDeflater, DeflateLevel } from './rtb/zip64Writer'
import type { InflateStep, PassInflater } from './rtb/zip64Reader'
import type { GzipFreezeWatch } from './exportGzipClient'

/**
 * The page side of the `.rtb` block worker (`drive/rtbBlockWorker.ts`). One client serves one export call or one restore pass: it spawns the
 * worker at the first job large enough to be worth a round trip, matches replies to jobs by id and terminates the
 * worker when the call ends.
 *
 * Invariants: a worker failure of any kind (an error or messageerror event, a malformed reply, a failed post, a throwing
 * constructor, a timeout, a page that turned hidden while a job was pending) latches the client, terminates the worker
 * and answers every pending job with "use the calling thread"; every later job of the call then runs on the calling
 * thread without a spawn or a wait. The posted bytes are always a copy, so the caller's buffer is never detached. A
 * settled or terminated client holds no worker, timer or listener.
 */

const MIB = 1024 * 1024

/** Bodies below this deflate on the calling thread: a round trip costs more than the deflate it would move. */
export const BLOCK_WORKER_MIN_BYTES = 256 * 1024

/**
 * The longest the worker may stay silent about one job: 30 s plus 250 ms per MiB of the job's raw bytes, far above the
 * rate measured on the phone. A false timeout costs time, never bytes.
 */
export function blockWorkerTimeoutMs(rawBytes: number): number {
    return 30_000 + 250 * Math.ceil(rawBytes / MIB)
}

export interface BlockClientOptions {
    /** The knob that keeps every job on the calling thread. */
    disabled?: boolean
    freeze?: GzipFreezeWatch
    /** Replaces `blockWorkerTimeoutMs(bytes)`. */
    timeoutMs?: number
    /** Replaces `BLOCK_WORKER_MIN_BYTES`. */
    minBytes?: number
}

export interface BlockStats {
    /** Jobs answered by the worker. */
    worker: number
    /** Jobs that ran on the calling thread. */
    main: number
    /** Why the calling thread ran the first job that was large enough for the worker; absent when none did. */
    reason?: string
}

/** What an accepted reply carries; a job the worker did not answer resolves to null. */
type JobReply =
    | { packed: Uint8Array }
    | { parts: Uint8Array[], overflow: boolean }
    | { parts: Uint8Array[], member: boolean, final: boolean }
    | { inflated: Uint8Array }
    | { inflateError: string }

interface PendingJob {
    kind: 'deflate' | 'inflate' | 'gunzip' | 'decompress'
    resolve: (reply: JobReply | null) => void
    timer: ReturnType<typeof setTimeout>
}

interface RawReply {
    id?: unknown
    packed?: unknown
    parts?: unknown
    overflow?: unknown
    member?: unknown
    final?: unknown
    inflated?: unknown
    inflateError?: unknown
    error?: unknown
}

/** The reply as its job's kind expects it, or null when the reply is malformed. */
function acceptedReply(kind: PendingJob['kind'], reply: RawReply): JobReply | null {
    if (reply.error !== undefined) {
        return null
    }
    if (kind === 'deflate') {
        return reply.packed instanceof Uint8Array && reply.packed.length > 0 ? { packed: reply.packed } : null
    }
    if (typeof reply.inflateError === 'string') {
        return { inflateError: reply.inflateError }
    }
    if (kind === 'decompress') {
        return reply.inflated instanceof Uint8Array ? { inflated: reply.inflated } : null
    }
    if (kind === 'gunzip') {
        return Array.isArray(reply.parts) && reply.parts.every((part) => part instanceof Uint8Array) && typeof reply.member === 'boolean' && typeof reply.final === 'boolean'
            ? { parts: reply.parts as Uint8Array[], member: reply.member, final: reply.final }
            : null
    }
    if (Array.isArray(reply.parts) && reply.parts.every((part) => part instanceof Uint8Array) && typeof reply.overflow === 'boolean') {
        return { parts: reply.parts as Uint8Array[], overflow: reply.overflow }
    }
    return null
}

const noop = () => undefined

export interface BlockClientCore {
    /** The worker's compressed bytes, or null when the calling thread must deflate. Never rejects. */
    deflate(data: Uint8Array, level: DeflateLevel): Promise<Uint8Array | null>
    /** A session number for an entry of `declared` uncompressed bytes, or null when the calling thread inflates it. */
    openInflate(declared: number): number | null
    /** The worker's answer to one read of a session, or null when the calling thread must redo the entry. Never rejects. */
    inflate(session: number, declared: number, bytes: Uint8Array, final: boolean): Promise<{ parts: Uint8Array[], overflow: boolean } | { inflateError: string } | null>
    /** A session number for a gzip stream of `entryBytes` compressed bytes, or null when the calling thread inflates it. */
    openGunzip(entryBytes: number): number | null
    /** The worker's facts about one push of a gzip session, or null when the calling thread must redo the stream. Never rejects. */
    gunzip(session: number, entryBytes: number, bytes: Uint8Array, final: boolean): Promise<{ parts: Uint8Array[], member: boolean, final: boolean } | { inflateError: string } | null>
    /** The worker's inflate of one whole body, `{ inflateError }` when fflate refused it, or null when the calling thread must inflate it. Never rejects. */
    decompress(bytes: Uint8Array): Promise<{ inflated: Uint8Array } | { inflateError: string } | null>
    /** Drops a session's state in the worker; no reply is awaited. Never throws. */
    endSession(session: number): void
    /** Stops trusting the worker: terminates it and sends every later job to the calling thread. */
    distrust(): void
    /** Ends the worker, answers every pending job with null and refuses later jobs. Never throws. */
    terminate(): void
    stats(): BlockStats
}

/** The shared core of the block client: lazy spawn, id matching, the failure latch, timeout and freeze handling. */
export function createBlockClientCore(options: BlockClientOptions = {}): BlockClientCore {
    const minBytes = options.minBytes ?? BLOCK_WORKER_MIN_BYTES
    const freeze = options.freeze
    const pending = new Map<number, PendingJob>()
    let worker: Worker | null = null
    let latched = false
    let closed = false
    let nextId = 1
    let nextSession = 1
    let unsubscribe: () => void = noop
    let workerJobs = 0
    let mainJobs = 0
    let firstReason: string | undefined

    const toMain = (reason: string): null => {
        mainJobs += 1
        if (reason !== 'small') {
            firstReason ??= reason
        }
        return null
    }

    const end = () => {
        const ended = worker
        worker = null
        unsubscribe()
        unsubscribe = noop
        if (ended !== null) {
            try {
                ended.terminate()
            } catch {
                // The worker is already gone.
            }
        }
        const jobs = [...pending.values()]
        pending.clear()
        for (const job of jobs) {
            clearTimeout(job.timer)
            job.resolve(null)
        }
    }

    const latch = (reason: string) => {
        if (!latched) {
            latched = true
            firstReason ??= reason
        }
        end()
    }

    const spawn = (): Worker | null => {
        let spawned: Worker
        try {
            spawned = new Worker(new URL('./rtbBlockWorker.ts', import.meta.url), { type: 'module' })
        } catch {
            latch('spawn')
            return null
        }
        spawned.onmessage = (event: MessageEvent<unknown>) => {
            if (worker !== spawned) {
                return
            }
            const reply = event.data as RawReply | null
            const job = typeof reply === 'object' && reply !== null && typeof reply.id === 'number' ? pending.get(reply.id) : undefined
            const accepted = job === undefined || reply === null ? null : acceptedReply(job.kind, reply)
            if (job === undefined || reply === null || accepted === null) {
                latch('reply')
                return
            }
            pending.delete(reply.id as number)
            clearTimeout(job.timer)
            workerJobs += 1
            job.resolve(accepted)
        }
        spawned.onerror = () => {
            if (worker === spawned) {
                latch('error')
            }
        }
        spawned.onmessageerror = () => {
            if (worker === spawned) {
                latch('messageerror')
            }
        }
        worker = spawned
        if (freeze !== undefined) {
            unsubscribe = freeze.onChange(() => {
                if (freeze.frozen()) {
                    latch('hidden')
                }
            })
        }
        return spawned
    }

    /** Why a job of `rawBytes` stays on the calling thread, or null when it may go to the worker. */
    const refusal = (rawBytes: number): string | null => {
        if (closed) {
            return 'closed'
        }
        if (rawBytes < minBytes) {
            return 'small'
        }
        if (options.disabled === true) {
            return 'disabled'
        }
        if (latched) {
            return 'latched'
        }
        if (typeof Worker === 'undefined') {
            return 'no-worker'
        }
        // A page that is frozen when the job starts runs on the calling thread; nothing latches, so a later visible
        // job may still use the worker.
        if (freeze !== undefined && freeze.frozen()) {
            return 'hidden'
        }
        return null
    }

    /** Posts one job and resolves with the worker's reply, or null when the job went to the calling thread. */
    const post = (kind: PendingJob['kind'], rawBytes: number, bytes: Uint8Array, message: (id: number, copy: Uint8Array) => object): Promise<JobReply | null> => {
        const active = worker
        if (active === null || closed || latched) {
            return Promise.resolve(toMain(firstReason ?? 'failed'))
        }
        const id = nextId
        nextId += 1
        return new Promise<JobReply | null>((resolve) => {
            const timer = setTimeout(() => latch('timeout'), options.timeoutMs ?? blockWorkerTimeoutMs(rawBytes))
            pending.set(id, {
                kind,
                resolve: (reply) => {
                    if (reply === null) {
                        toMain(firstReason ?? 'failed')
                    }
                    resolve(reply)
                },
                timer,
            })
            // A copy: the caller keeps its own bytes until the job is answered, and a transferred buffer must
            // never be one the caller still reads.
            const copy = new Uint8Array(bytes)
            try {
                active.postMessage(message(id, copy), [copy.buffer as ArrayBuffer])
            } catch {
                latch('post')
            }
        })
    }

    return {
        async deflate(data, level) {
            const reason = refusal(data.length)
            if (reason !== null) {
                return toMain(reason)
            }
            if ((worker ?? spawn()) === null) {
                return toMain('spawn')
            }
            const reply = await post('deflate', data.length, data, (id, copy) => ({ op: 'deflate', id, bytes: copy, level }))
            return reply !== null && 'packed' in reply ? reply.packed : null
        },
        openInflate(declared) {
            const reason = refusal(declared)
            if (reason !== null) {
                return toMain(reason)
            }
            if ((worker ?? spawn()) === null) {
                return toMain('spawn')
            }
            const session = nextSession
            nextSession += 1
            return session
        },
        async inflate(session, declared, bytes, final) {
            const reply = await post('inflate', declared, bytes, (id, copy) => ({ op: 'inflate', id, session, declared, bytes: copy, final }))
            return reply !== null && ('inflateError' in reply || 'overflow' in reply) ? reply : null
        },
        openGunzip(entryBytes) {
            const reason = refusal(entryBytes)
            if (reason !== null) {
                return toMain(reason)
            }
            if ((worker ?? spawn()) === null) {
                return toMain('spawn')
            }
            const session = nextSession
            nextSession += 1
            return session
        },
        async gunzip(session, entryBytes, bytes, final) {
            const reply = await post('gunzip', entryBytes, bytes, (id, copy) => ({ op: 'gunzip', id, session, bytes: copy, final }))
            return reply !== null && ('inflateError' in reply || 'member' in reply) ? reply : null
        },
        async decompress(bytes) {
            const reason = refusal(bytes.length)
            if (reason !== null) {
                return toMain(reason)
            }
            if ((worker ?? spawn()) === null) {
                return toMain('spawn')
            }
            const reply = await post('decompress', bytes.length, bytes, (id, copy) => ({ op: 'decompress', id, bytes: copy }))
            return reply !== null && ('inflateError' in reply || 'inflated' in reply) ? reply : null
        },
        endSession(session) {
            try {
                worker?.postMessage({ op: 'end', session })
            } catch {
                // The worker is already gone.
            }
        },
        distrust() {
            latch('invalid')
        },
        terminate() {
            closed = true
            end()
        },
        stats: () => ({ worker: workerJobs, main: mainJobs, ...(firstReason === undefined ? {} : { reason: firstReason }) }),
    }
}

export interface BlockDeflaterOptions extends BlockClientOptions {
    /** Checked before the job and again before any deflate on the calling thread that follows a worker attempt. */
    cancel?: Pick<ExportCancelToken, 'throwIfCancelled'>
}

export interface BlockDeflaterHandle {
    deflate: BlockDeflater
    /** Ends the worker; safe to call more than once and from a cancel action. */
    terminate(): void
    stats(): BlockStats
}

/**
 * A `BlockDeflater` over the block worker. The worker's bytes equal `deflateSync(data, { level })`, as do the bytes of
 * the calling thread's path, so the file does not depend on which path ran. A cancel before the job, or one that comes
 * while a job is pending (the cancel action terminates the worker, which answers the job with "calling thread"),
 * rejects with the token's error and never deflates on the calling thread.
 */
export function createBlockDeflater(options: BlockDeflaterOptions = {}): BlockDeflaterHandle {
    const core = createBlockClientCore(options)
    const cancel = options.cancel
    return {
        async deflate(data, level) {
            cancel?.throwIfCancelled()
            const packed = await core.deflate(data, level)
            if (packed !== null) {
                return packed
            }
            cancel?.throwIfCancelled()
            return deflateSync(data, { level })
        },
        terminate: () => core.terminate(),
        stats: () => core.stats(),
    }
}

export interface BlockInflaterHandle extends PassInflater {
    stats(): BlockStats
}

/**
 * A `BlockInflater` over the block worker, for one restore pass. A worker that answers `negative` (the stream is
 * damaged) does not stop later entries from using it; one that fails, times out or returns something the caller had to
 * reject does. The caller never takes the worker's word for a verdict: see `readEntryOffMain`.
 */
export function createBlockInflater(options: BlockClientOptions = {}): BlockInflaterHandle {
    const core = createBlockClientCore(options)
    return {
        open(declared) {
            const session = core.openInflate(declared)
            if (session === null) {
                return null
            }
            // A session the worker answered `negative` or failed holds no state any more, so it needs no `end`.
            let ended = false
            const endIfOpen = () => {
                if (!ended) {
                    ended = true
                    core.endSession(session)
                }
            }
            return {
                async push(bytes, final): Promise<InflateStep> {
                    if (ended) {
                        return { kind: 'failed' }
                    }
                    const reply = await core.inflate(session, declared, bytes, final)
                    if (reply === null) {
                        ended = true
                        return { kind: 'failed' }
                    }
                    if ('inflateError' in reply) {
                        ended = true
                        return { kind: 'negative' }
                    }
                    return { kind: 'out', parts: reply.parts, overflow: reply.overflow }
                },
                close: endIfOpen,
                abandon(untrusted) {
                    endIfOpen()
                    if (untrusted === true) {
                        core.distrust()
                    }
                },
            }
        },
        terminate: () => core.terminate(),
        stats: () => core.stats(),
    }
}

/** What one push of a gzip session gives back: the worker's facts, or "the calling thread must take over". */
export type GunzipStep =
    | { kind: 'out', parts: Uint8Array[], member: boolean, final: boolean }
    | { kind: 'failed' }

export interface GunzipSession {
    /**
     * Sends one push to the worker and resolves with its facts. `failed` covers every case in which the worker did not
     * give clean facts (a failure of the worker, a timeout, a hidden page, an `inflateError`); the session then holds
     * no state and every later push is `failed`. Never rejects.
     */
    push(bytes: Uint8Array, final: boolean): Promise<GunzipStep>
}

export interface BlockGunzipperHandle {
    /** A session for a gzip stream of `entryBytes` compressed bytes, or null when the calling thread inflates it. */
    open(entryBytes: number): GunzipSession | null
    /** Ends the worker; safe to call more than once. Never throws. */
    terminate(): void
    stats(): BlockStats
}

/**
 * A gzip session over the block worker. The worker never judges the stream: whatever it reports that is not a clean
 * push is `failed`, and the caller redoes the stream on the calling thread.
 */
export function createBlockGunzipper(options: BlockClientOptions = {}): BlockGunzipperHandle {
    const core = createBlockClientCore(options)
    return {
        open(entryBytes) {
            const session = core.openGunzip(entryBytes)
            if (session === null) {
                return null
            }
            let ended = false
            return {
                async push(bytes, final): Promise<GunzipStep> {
                    if (ended) {
                        return { kind: 'failed' }
                    }
                    const reply = await core.gunzip(session, entryBytes, bytes, final)
                    if (reply === null || 'inflateError' in reply) {
                        ended = true
                        return { kind: 'failed' }
                    }
                    return { kind: 'out', parts: reply.parts, member: reply.member, final: reply.final }
                },
            }
        },
        terminate: () => core.terminate(),
        stats: () => core.stats(),
    }
}

/**
 * Inflates one whole zlib, gzip or raw deflate body in a worker of its own and resolves with the bytes, or null when
 * the calling thread must do it (a body below `minBytes`, no Worker, a frozen page, any worker failure or any refusal
 * by fflate). Never rejects; the caller's bytes are only copied, never detached. The worker is ended before it resolves.
 */
export async function decompressOffMain(bytes: Uint8Array, options: BlockClientOptions & { minBytes: number }): Promise<Uint8Array | null> {
    let core: BlockClientCore | null = null
    let result: Uint8Array | null = null
    try {
        core = createBlockClientCore({ ...options, freeze: options.freeze ?? pageFreezeWatch(), disabled: options.disabled ?? blockOnMainKnob() })
        const reply = await core.decompress(bytes)
        result = reply !== null && 'inflated' in reply ? reply.inflated : null
    } catch {
        result = null
    } finally {
        let reason: string | undefined
        try {
            reason = core?.stats().reason
            core?.terminate()
        } catch {
            // The worker is already gone.
        }
        if (MEASURE) {
            const note = `save gunzip ${result === null ? 'main' : 'worker'} bytes=${bytes.length}${reason === undefined ? '' : ` reason=${reason}`}`
            void import('./storeImport').then(({ noteImportPhase }) => {
                noteImportPhase(note)
            }).catch(noop)
        }
    }
    return result
}

const BLOCK_MEASURE_KEY = 'risu-measure-rtb-block'

/** Measurement builds only (`MEASURE`): whether the stored knob `main` keeps every block on the calling thread. */
function blockOnMainKnob(): boolean {
    if (!MEASURE) {
        return false
    }
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(BLOCK_MEASURE_KEY) === 'main'
    } catch {
        return false
    }
}

/** A hidden Android page may be frozen with its worker, so a job then stays on the calling thread. */
export function pageFreezeWatch(): GzipFreezeWatch {
    return {
        // Read at each call, so building the watch touches nothing in the transport module.
        frozen: () => shouldBypassFrozenPagePaths(),
        onChange: (callback) => {
            if (typeof document === 'undefined') {
                return () => undefined
            }
            document.addEventListener('visibilitychange', callback)
            return () => document.removeEventListener('visibilitychange', callback)
        },
    }
}

/** The page's inflater for one restore pass; the measurement note of its counts is written when it terminates. */
export function liveBlockInflater(): BlockInflaterHandle {
    const handle = createBlockInflater({ freeze: pageFreezeWatch(), disabled: blockOnMainKnob() })
    if (!MEASURE) {
        return handle
    }
    let noted = false
    return {
        ...handle,
        terminate() {
            handle.terminate()
            if (!noted) {
                noted = true
                const stats = handle.stats()
                void import('./storeImport').then(({ noteImportPhase }) => {
                    noteImportPhase(`restore rtb blocks worker=${stats.worker} main=${stats.main}${stats.reason === undefined ? '' : ` reason=${stats.reason}`}`)
                }).catch(noop)
            }
        },
    }
}

/** The page's gzip sessions for one `.bin` import pass; the measurement note of its counts is written when it terminates. */
export function liveBlockGunzipper(): BlockGunzipperHandle {
    const handle = createBlockGunzipper({ freeze: pageFreezeWatch(), disabled: blockOnMainKnob() })
    if (!MEASURE) {
        return handle
    }
    let noted = false
    return {
        ...handle,
        terminate() {
            handle.terminate()
            if (!noted) {
                noted = true
                const stats = handle.stats()
                void import('./storeImport').then(({ noteImportPhase }) => {
                    noteImportPhase(`bin gunzip worker=${stats.worker} main=${stats.main}${stats.reason === undefined ? '' : ` reason=${stats.reason}`}`)
                }).catch(noop)
            }
        },
    }
}

/** The page's deflater for one export call; the measurement note of its counts is written when it terminates. */
export function liveBlockDeflater(cancel: Pick<ExportCancelToken, 'throwIfCancelled'>): BlockDeflaterHandle {
    const handle = createBlockDeflater({ freeze: pageFreezeWatch(), disabled: blockOnMainKnob(), cancel })
    if (!MEASURE) {
        return handle
    }
    let noted = false
    return {
        ...handle,
        terminate() {
            handle.terminate()
            if (!noted) {
                noted = true
                const stats = handle.stats()
                void import('./storeImport').then(({ noteImportPhase }) => {
                    noteImportPhase(`export rtb blocks worker=${stats.worker} main=${stats.main}${stats.reason === undefined ? '' : ` reason=${stats.reason}`}`)
                }, noop)
            }
        },
    }
}
