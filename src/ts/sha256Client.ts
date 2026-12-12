import { MEASURE } from './process/memory/measureFlag'
import { noteMeasurePhase } from './drive/importPhaseRing'
import { hashOwnedYielding } from './sha256Core'
import type { Sha256Request } from './sha256Worker'

/**
 * The page side of the SHA-256 worker (`sha256Worker.ts`) for `sha256Hex` on a page without `crypto.subtle`. A buffer
 * of `SHA256_WORKER_MIN_BYTES` up to `SHA256_WORKER_MAX_BYTES` goes to one stateless worker; every other buffer, and
 * every buffer the worker cannot answer, is hashed by the same owned core on the calling thread, which yields between
 * pieces, so the digest does not depend on which path ran. `sha256Core.ts` stays a leaf: it must never import this
 * module, or the worker bundle would nest a worker.
 *
 * Invariants: the page posts an exact-length copy, taken synchronously at the call, and never the caller's array, so
 * a caller keeps its own bytes until the answer; a redo hashes the caller's array, never the transferred copy. Every
 * size and budget refusal comes before the copy and arms no timer, and the bytes posted and not yet answered never
 * exceed `SHA256_WORKER_MAX_BYTES`, so the worker's copies never add more than that to the page's memory. Any worker
 * failure (an error or messageerror event, a malformed or error reply, a failed post, a throwing constructor, a
 * timeout) latches the client, ends any live worker (cancelling an `error` event first) and answers every pending job with "run
 * it here" in one synchronous run; every later job then runs on the calling thread with no spawn. A worker that has
 * been idle for `SHA256_WORKER_IDLE_MS` is ended and respawned by the next eligible job. No fallback is announced; a
 * measurement build records only counts and the first reason.
 */

const MIB = 1024 * 1024

/** Buffers below this size are hashed on the calling thread: a round trip costs more than the hash it would move. */
export const SHA256_WORKER_MIN_BYTES = 64 * 1024

/** Buffers above this size stay on the calling thread, so the worker's copies never add more than this to the page's memory. */
export const SHA256_WORKER_MAX_BYTES = 64 * 1024 * 1024

/** The worker is ended once no job has been pending for this long, so no worker outlives the work that needed it. */
export const SHA256_WORKER_IDLE_MS = 15_000

/** The longest the worker may stay silent about one job: 30 s plus 1 s per MiB of the job's bytes. A false timeout costs time, never bytes. */
export function sha256JobTimeoutMs(bytes: number): number {
    return 30_000 + 1_000 * Math.ceil(bytes / MIB)
}

export interface Sha256WorkerClientOptions {
    /** Replaces `SHA256_WORKER_MIN_BYTES`. */
    minBytes?: number
    /** Replaces `SHA256_WORKER_MAX_BYTES`. */
    maxBytes?: number
    /** Replaces `sha256JobTimeoutMs(bytes)`. */
    timeoutMs?: number
    /** Replaces `SHA256_WORKER_IDLE_MS`. */
    idleMs?: number
    /** The calling-thread hash; `hashOwnedYielding` by default. A test injects one to see when a redo starts. */
    inline?: (bytes: Uint8Array) => Promise<string>
    /** The exact-length copy that is posted; `new Uint8Array(bytes)` by default. A test injects one to count copies. */
    copy?: (bytes: Uint8Array) => Uint8Array
}

export interface Sha256WorkerStats {
    /** Jobs the worker answered. */
    worker: number
    /** Jobs that ran on the calling thread. */
    main: number
    /** Why the calling thread ran the first job that was eligible for the worker; absent when none did. */
    reason?: string
}

export interface Sha256WorkerClient {
    /** The digest as 64 lowercase hex digits: the worker's, or the calling thread's when the worker could not answer. */
    hash(bytes: Uint8Array): Promise<string>
    /**
     * Ends the worker now, as the idle timer does: the handlers are detached, every timer is cleared and any pending
     * job is answered "run it here". The client stays usable and its next eligible job respawns.
     */
    close(): void
    stats(): Sha256WorkerStats
}

interface PendingJob {
    /** The bytes this job holds against the in-flight budget. */
    bytes: number
    /** The digest, or null when the job must run on the calling thread. */
    resolve: (hex: string | null) => void
    timer: ReturnType<typeof setTimeout>
}

interface RawReply {
    id?: unknown
    hex?: unknown
}

const HEX_DIGEST = /^[0-9a-f]{64}$/

/** Refusals that are not failures: they never name the first reason. */
const NEUTRAL_REASONS: ReadonlySet<string> = new Set(['small', 'large', 'busy'])

export function createSha256WorkerClient(options: Sha256WorkerClientOptions = {}): Sha256WorkerClient {
    const minBytes = options.minBytes ?? SHA256_WORKER_MIN_BYTES
    const maxBytes = options.maxBytes ?? SHA256_WORKER_MAX_BYTES
    const idleMs = options.idleMs ?? SHA256_WORKER_IDLE_MS
    const inline = options.inline ?? hashOwnedYielding
    const copyOf = options.copy ?? ((bytes: Uint8Array) => new Uint8Array(bytes))
    const pending = new Map<number, PendingJob>()
    let worker: Worker | null = null
    let latched = false
    let nextId = 0
    let inFlightBytes = 0
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    let workerJobs = 0
    let mainJobs = 0
    let firstReason: string | undefined

    const toMain = (reason: string) => {
        mainJobs += 1
        if (!NEUTRAL_REASONS.has(reason)) {
            firstReason ??= reason
        }
    }

    const noteStats = () => {
        if (MEASURE && workerJobs + mainJobs > 0) {
            noteMeasurePhase(`sha256 worker=${workerJobs} main=${mainJobs}${firstReason === undefined ? '' : ` reason=${firstReason}`}`)
        }
    }

    const clearIdle = () => {
        if (idleTimer !== undefined) {
            clearTimeout(idleTimer)
            idleTimer = undefined
        }
    }

    /** Ends the worker and answers every pending job "run it here"; the terminate comes before any answer. */
    const end = () => {
        const ended = worker
        worker = null
        clearIdle()
        if (ended !== null) {
            ended.onmessage = null
            ended.onerror = null
            ended.onmessageerror = null
            try {
                ended.terminate()
            } catch {
                // The worker is already gone.
            }
        }
        const jobs = [...pending.values()]
        pending.clear()
        inFlightBytes = 0
        for (const job of jobs) {
            clearTimeout(job.timer)
            job.resolve(null)
        }
        noteStats()
    }

    const latch = (reason: string) => {
        if (!latched) {
            latched = true
            firstReason ??= reason
        }
        end()
    }

    const armIdle = () => {
        clearIdle()
        if (worker !== null && pending.size === 0) {
            idleTimer = setTimeout(end, idleMs)
        }
    }

    const spawn = (): Worker | null => {
        let spawned: Worker
        try {
            spawned = new Worker(new URL('./sha256Worker.ts', import.meta.url), { type: 'module' })
        } catch {
            latch('spawn')
            toMain('spawn')
            noteStats()
            return null
        }
        spawned.onmessage = (event: MessageEvent<unknown>) => {
            if (worker !== spawned) {
                return
            }
            const reply = typeof event.data === 'object' && event.data !== null ? event.data as RawReply : null
            const job = reply !== null && typeof reply.id === 'number' ? pending.get(reply.id) : undefined
            if (job === undefined || reply === null || typeof reply.hex !== 'string' || !HEX_DIGEST.test(reply.hex)) {
                latch('reply')
                return
            }
            pending.delete(reply.id as number)
            clearTimeout(job.timer)
            inFlightBytes -= job.bytes
            workerJobs += 1
            job.resolve(reply.hex)
            armIdle()
        }
        spawned.onerror = (event) => {
            if (worker === spawned) {
                try {
                    // The fault is handled by the redo; it must not also reach the window error guard.
                    event.preventDefault()
                } catch {
                    // An event that cannot be cancelled is still a failure.
                }
                latch('error')
            }
        }
        spawned.onmessageerror = () => {
            if (worker === spawned) {
                latch('messageerror')
            }
        }
        worker = spawned
        return spawned
    }

    /** Why a buffer stays on the calling thread, or null when it may go to the worker. Nothing here copies or arms a timer. */
    const refusal = (length: number): string | null => {
        if (length < minBytes) {
            return 'small'
        }
        if (length > maxBytes) {
            return 'large'
        }
        if (latched) {
            return 'latched'
        }
        if (typeof Worker === 'undefined') {
            return 'no-worker'
        }
        if (inFlightBytes + length > maxBytes) {
            return 'busy'
        }
        return null
    }

    /** Posts one job and resolves with the worker's digest, or null when the job must run on the calling thread. */
    const post = (bytes: Uint8Array): Promise<string | null> => {
        const reason = refusal(bytes.length)
        if (reason !== null) {
            toMain(reason)
            return Promise.resolve(null)
        }
        // The exact copy is made before the worker is spawned and before anything awaits: the caller keeps its own
        // array until the answer, and a copy that fails leaves no worker, no timer and no budget charge behind.
        let sent: Uint8Array
        try {
            sent = copyOf(bytes)
        } catch {
            toMain('copy')
            return Promise.resolve(null)
        }
        const active = worker ?? spawn()
        if (active === null) {
            return Promise.resolve(null)
        }
        const id = nextId
        nextId += 1
        const message: Sha256Request = { id, bytes: sent }
        return new Promise<string | null>((resolve) => {
            clearIdle()
            const timer = setTimeout(() => latch('timeout'), options.timeoutMs ?? sha256JobTimeoutMs(bytes.length))
            pending.set(id, {
                bytes: bytes.length,
                resolve: (hex) => {
                    if (hex === null) {
                        toMain(firstReason ?? 'failed')
                    }
                    resolve(hex)
                },
                timer,
            })
            inFlightBytes += bytes.length
            try {
                active.postMessage(message, { transfer: [sent.buffer as ArrayBuffer] })
            } catch {
                latch('post')
            }
        })
    }

    return {
        async hash(bytes) {
            const hex = await post(bytes)
            return hex !== null ? hex : await inline(bytes)
        },
        close: end,
        stats() {
            return { worker: workerJobs, main: mainJobs, ...(firstReason === undefined ? {} : { reason: firstReason }) }
        },
    }
}

let shared: Sha256WorkerClient | undefined

/** The page-wide client `sha256Hex` uses, created at first use. */
export function sharedSha256Client(): Sha256WorkerClient {
    shared ??= createSha256WorkerClient()
    return shared
}
