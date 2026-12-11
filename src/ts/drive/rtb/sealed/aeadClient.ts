import { MEASURE } from '../../../process/memory/measureFlag'
import { noteMeasurePhase } from '../../importPhaseRing'
import { nobleAead, webCryptoAead, type AeadBackend, type AeadEnv, type AeadKey } from './aead'
import type { AeadRequest } from './aeadWorker'

/**
 * The page side of the AES-GCM worker (`aeadWorker.ts`): an `AeadBackend` for a page without `crypto.subtle`, where
 * @noble/ciphers runs. A job of at least `AEAD_WORKER_MIN_BYTES` goes to one stateless worker; every other job, and
 * every job the worker cannot answer, runs the same noble code on the calling thread, so the bytes and the verdicts do
 * not depend on which path ran. `aead.ts` stays a leaf: it must never import this module, or the worker bundle would
 * nest a worker.
 *
 * Invariants: the page posts exact-length copies of the key and the data and never the caller's arrays, so a caller
 * keeps its own bytes until the answer; the page zeroes its key copy (and, for a seal, its data copy) on every exit,
 * and the worker zeroes its copies on every exit the worker itself runs. A worker that is terminated releases its
 * copies with its heap, unzeroed, and so does an `out` that is lost to `messageerror` or that arrives after the
 * handlers were detached. Any worker failure (an error or messageerror event, a malformed or error reply, a failed
 * post, a throwing constructor, a timeout, an `auth` reply that the page's own check disproves) latches the client,
 * terminates the worker and answers every pending job with "run it here" in one synchronous run, before any job is
 * redone; every later job then runs on the calling thread with no spawn. `null` from `open` only ever comes from the
 * page's own check: an `auth` reply is confirmed with the page's noble before it is believed. A worker that has been
 * idle for `AEAD_WORKER_IDLE_MS` is ended and respawned by the next eligible job. No fallback is announced; a
 * measurement build records only counts and the first reason.
 */

const MIB = 1024 * 1024
const KEY_LENGTH = 32
const NONCE_LENGTH = 12
const TAG_LENGTH = 16

/** Jobs below this size run on the calling thread: a round trip costs more than the AES it would move. */
export const AEAD_WORKER_MIN_BYTES = 64 * 1024

/** The worker is ended once no job has been pending for this long, so no worker outlives the work that needed it. */
export const AEAD_WORKER_IDLE_MS = 15_000

/** The longest the worker may stay silent about one job: 30 s plus 1 s per MiB of the job's data. A false timeout costs time, never bytes. */
export function aeadJobTimeoutMs(bytes: number): number {
    return 30_000 + 1_000 * Math.ceil(bytes / MIB)
}

export interface AeadWorkerClientOptions {
    /** Replaces `AEAD_WORKER_MIN_BYTES`. */
    minBytes?: number
    /** Replaces `aeadJobTimeoutMs(bytes)`. */
    timeoutMs?: number
    /** Replaces `AEAD_WORKER_IDLE_MS`. */
    idleMs?: number
    /** The calling-thread backend; `nobleAead()` by default. A test injects one to see when a redo starts. */
    inline?: AeadBackend
}

export interface AeadWorkerStats {
    /** Jobs the worker answered. */
    worker: number
    /** Jobs that ran on the calling thread. */
    main: number
    /** Why the calling thread ran the first job that was large enough for the worker; absent when none did. */
    reason?: string
}

export interface AeadWorkerClient {
    /** The sealed bytes: the worker's, or the calling thread's when the worker could not answer. */
    seal(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Promise<Uint8Array>
    /** The plaintext, or `null` for an authentication failure that the page's own check confirmed. */
    open(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Promise<Uint8Array | null>
    /**
     * Ends the worker now, as the idle timer does: the handlers are detached, every timer is cleared and any pending
     * job is answered "run it here". The client stays usable and its next eligible job respawns. Unlike
     * `BlockClientCore.terminate` it never refuses later jobs.
     */
    close(): void
    stats(): AeadWorkerStats
}

/** What an accepted reply carries; a job the worker did not answer resolves to null. */
type Answer = { out: Uint8Array } | { auth: true }

interface PendingJob {
    op: AeadRequest['op']
    /** The length an accepted `out` has. */
    outLength: number
    resolve: (answer: Answer | null) => void
    timer: ReturnType<typeof setTimeout>
}

interface RawReply {
    id?: unknown
    out?: unknown
    auth?: unknown
    error?: unknown
}

/** The reply as its job expects it, or null when the reply is malformed or an error. */
function acceptedAnswer(job: PendingJob, reply: RawReply): Answer | null {
    if (reply.error !== undefined) {
        return null
    }
    if (reply.auth === true) {
        return job.op === 'open' ? { auth: true } : null
    }
    return reply.out instanceof Uint8Array && reply.out.length === job.outLength ? { out: reply.out } : null
}

/** Zeroes a copy this page still holds; a detached array has no bytes and refuses `fill`. */
function wipe(bytes: Uint8Array): void {
    if (bytes.byteLength > 0) {
        bytes.fill(0)
    }
}

function nobleKey(key: AeadKey): Uint8Array {
    if (!ArrayBuffer.isView(key)) {
        throw new TypeError('a WebCrypto key was given to the noble backend')
    }
    return key
}

export function createAeadWorkerClient(options: AeadWorkerClientOptions = {}): AeadWorkerClient {
    const minBytes = options.minBytes ?? AEAD_WORKER_MIN_BYTES
    const idleMs = options.idleMs ?? AEAD_WORKER_IDLE_MS
    const inline = options.inline ?? nobleAead()
    const pending = new Map<number, PendingJob>()
    let worker: Worker | null = null
    let latched = false
    let nextId = 0
    let idleTimer: ReturnType<typeof setTimeout> | undefined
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

    const noteStats = () => {
        if (MEASURE && workerJobs + mainJobs > 0) {
            noteMeasurePhase(`aead worker=${workerJobs} main=${mainJobs}${firstReason === undefined ? '' : ` reason=${firstReason}`}`)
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
            spawned = new Worker(new URL('./aeadWorker.ts', import.meta.url), { type: 'module' })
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
            const accepted = job === undefined || reply === null ? null : acceptedAnswer(job, reply)
            if (job === undefined || reply === null || accepted === null) {
                if (reply !== null && reply.out instanceof Uint8Array) {
                    reply.out.fill(0)
                }
                latch('reply')
                return
            }
            pending.delete(reply.id as number)
            clearTimeout(job.timer)
            workerJobs += 1
            job.resolve(accepted)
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

    /** Why a job stays on the calling thread, or null when it may go to the worker. */
    const refusal = (op: AeadRequest['op'], key: Uint8Array, nonce: Uint8Array, data: Uint8Array): string | null => {
        if (data.length < minBytes || (op === 'open' && data.length < TAG_LENGTH)) {
            return 'small'
        }
        if (key.length !== KEY_LENGTH || nonce.length !== NONCE_LENGTH) {
            return 'small'
        }
        if (latched) {
            return 'latched'
        }
        if (typeof Worker === 'undefined') {
            return 'no-worker'
        }
        return null
    }

    /** Posts one job and resolves with the worker's answer, or null when the job must run on the calling thread. */
    const post = (op: AeadRequest['op'], key: Uint8Array, nonce: Uint8Array, data: Uint8Array, aad: Uint8Array): Promise<Answer | null> => {
        const reason = refusal(op, key, nonce, data)
        if (reason !== null) {
            return Promise.resolve(toMain(reason))
        }
        // Exact copies, all made before the worker is spawned and before anything awaits: the caller keeps its own
        // arrays until the answer, a transferred buffer is never one the caller still reads or one that holds more than
        // the job, and a copy that fails leaves neither a key copy nor a worker behind. The key copy is made last.
        let dataCopy: Uint8Array | undefined
        let keyCopy: Uint8Array | undefined
        let message: AeadRequest
        try {
            dataCopy = new Uint8Array(data)
            const nonceCopy = new Uint8Array(nonce)
            const aadCopy = new Uint8Array(aad)
            keyCopy = new Uint8Array(key)
            message = { id: nextId, op, key: keyCopy, nonce: nonceCopy, data: dataCopy, aad: aadCopy }
        } catch (error) {
            if (keyCopy !== undefined) {
                wipe(keyCopy)
            }
            if (dataCopy !== undefined && op === 'seal') {
                wipe(dataCopy)
            }
            throw error
        }
        const sentKey = message.key
        const sentData = message.data
        const active = worker ?? spawn()
        if (active === null) {
            wipe(sentKey)
            if (op === 'seal') {
                wipe(sentData)
            }
            return Promise.resolve(null)
        }
        nextId += 1
        return new Promise<Answer | null>((resolve) => {
            clearIdle()
            const timer = setTimeout(() => latch('timeout'), options.timeoutMs ?? aeadJobTimeoutMs(data.length))
            pending.set(message.id, {
                op,
                outLength: op === 'seal' ? data.length + TAG_LENGTH : data.length - TAG_LENGTH,
                resolve: (answer) => {
                    if (answer === null) {
                        toMain(firstReason ?? 'failed')
                    }
                    resolve(answer)
                },
                timer,
            })
            try {
                active.postMessage(message, { transfer: [sentKey.buffer as ArrayBuffer, sentData.buffer as ArrayBuffer] })
            } catch {
                latch('post')
            } finally {
                // A transferred copy is detached and holds nothing; a failed post leaves both copies here.
                wipe(sentKey)
                if (op === 'seal') {
                    wipe(sentData)
                }
            }
        })
    }

    return {
        async seal(key, nonce, plaintext, aad) {
            const answer = await post('seal', key, nonce, plaintext, aad)
            if (answer !== null && 'out' in answer) {
                return answer.out
            }
            return await inline.seal(key, nonce, plaintext, aad)
        },
        async open(key, nonce, sealed, aad) {
            const answer = await post('open', key, nonce, sealed, aad)
            if (answer === null) {
                return await inline.open(key, nonce, sealed, aad)
            }
            if ('out' in answer) {
                return answer.out
            }
            // The worker's verdict is only a claim: the page's own check decides, and a disproved claim is a worker failure.
            const confirmed = await inline.open(key, nonce, sealed, aad)
            if (confirmed !== null) {
                latch('auth')
            }
            return confirmed
        },
        close: end,
        stats: () => ({ worker: workerJobs, main: mainJobs, ...(firstReason === undefined ? {} : { reason: firstReason }) }),
    }
}

let shared: AeadWorkerClient | undefined

/** The page's one client for the production defaults, created at first use. */
function sharedClient(): AeadWorkerClient {
    shared ??= createAeadWorkerClient()
    return shared
}

/** The noble backend with its AES moved off the calling thread; `importKey` is noble's, so a key stays a plain `Uint8Array` that the page can wipe. */
export function nobleWorkerAead(client: AeadWorkerClient = sharedClient()): AeadBackend {
    return {
        name: 'noble',
        async importKey(raw) {
            return new Uint8Array(raw)
        },
        async seal(key, nonce, plaintext, aad) {
            return await client.seal(nobleKey(key), nonce, plaintext, aad)
        },
        async open(key, nonce, sealed, aad) {
            return await client.open(nobleKey(key), nonce, sealed, aad)
        },
    }
}

/** The backend of the sealed writer and reader: WebCrypto where the page has `crypto.subtle`, the worker-backed noble otherwise. */
export function selectSealedAead(env: AeadEnv = globalThis): AeadBackend {
    const subtle = env.crypto?.subtle
    return subtle === undefined ? nobleWorkerAead() : webCryptoAead(subtle)
}
