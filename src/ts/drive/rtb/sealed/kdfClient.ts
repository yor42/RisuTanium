import { deriveKek, type Kdf, type KdfParams } from './kdf'
import type { KdfRequest } from './kdfWorker'

/**
 * The page side of the key-derivation worker: a `Kdf` that derives in a module worker and gives the main-thread
 * `deriveKek` key whenever the worker cannot. The key is bit-identical on both paths, because the worker runs the same
 * function with the same parameters.
 *
 * One fresh worker per derivation, ended before the derivation settles and before any fallback starts, so no worker
 * outlives its key. One derivation runs at a time per `createWorkerKdf` instance, so at most one Argon2id allocation of
 * `m` is live on the worker path. There is no timeout: a timed-out worker that is still deriving plus a fallback would
 * hold two allocations at once, and the worker's reply path replies or raises an uncaught error on every outcome.
 */

/** Above this memory the derivation stays on the main thread: measured at 1 GiB, a worker was slower and still left a long main-thread gap. */
export const WORKER_M_MAX_KIB = 524288

const KEK_LENGTH = 32

/** What the page needs of a worker; `createKdfWorkerPort` adapts a real one. */
export interface KdfWorkerPort {
    post(message: KdfRequest): void
    listen(onReply: (data: unknown) => void, onFailure: () => void): void
    /** Ends the worker and detaches its handlers. */
    terminate(): void
}

/** `null` where the page has no `Worker`; a throwing constructor propagates and counts as a worker failure. */
export function createKdfWorkerPort(): KdfWorkerPort | null {
    if (typeof Worker === 'undefined') {
        return null
    }
    const worker = new Worker(new URL('./kdfWorker.ts', import.meta.url), { type: 'module' })
    return {
        post: (message) => worker.postMessage(message),
        listen(onReply, onFailure) {
            worker.onmessage = (event: MessageEvent<unknown>) => onReply(event.data)
            worker.onerror = (event) => {
                // The fault is handled by the fallback; it must not also reach the window error guard.
                event.preventDefault()
                onFailure()
            }
            worker.onmessageerror = () => onFailure()
        },
        terminate() {
            worker.onmessage = null
            worker.onerror = null
            worker.onmessageerror = null
            worker.terminate()
        },
    }
}

export interface WorkerKdfOptions {
    /** A port for one derivation, or `null` where there is no worker. Tests inject one. */
    spawn?: () => KdfWorkerPort | null
    /** The main-thread derivation; `deriveKek` by default, read at call time. */
    fallback?: Kdf
}

/** The key of a reply that carries the posted id and 32 key bytes; any other array of a reply is zeroed. */
function acceptedKek(data: unknown, id: number): Uint8Array | null {
    if (typeof data !== 'object' || data === null) {
        return null
    }
    const reply = data as { id?: unknown, kek?: unknown }
    if (!(reply.kek instanceof Uint8Array)) {
        return null
    }
    if (reply.id === id && reply.kek.length === KEK_LENGTH) {
        return reply.kek
    }
    reply.kek.fill(0)
    return null
}

export function createWorkerKdf(options: WorkerKdfOptions = {}): Kdf {
    const spawn = options.spawn ?? createKdfWorkerPort
    let nextId = 0
    let tail: Promise<unknown> = Promise.resolve()

    /** The worker's key, or `null` when the worker could not give one. The worker is ended before this returns. */
    async function viaWorker(password: Uint8Array, salt: Uint8Array, params: KdfParams): Promise<Uint8Array | null> {
        let port: KdfWorkerPort | null = null
        try {
            port = spawn()
            if (port === null) {
                return null
            }
            const active = port
            const id = ++nextId
            const answer = new Promise<Uint8Array | null>((resolve) => {
                active.listen((data) => resolve(acceptedKek(data, id)), () => resolve(null))
            })
            // `new Uint8Array(...)` always owns fresh memory; `slice()` of a Buffer is a view of the caller's bytes.
            const posted = new Uint8Array(password)
            try {
                active.post({ id, password: posted, salt: new Uint8Array(salt), m: params.m, t: params.t, p: params.p })
            } finally {
                posted.fill(0)
            }
            return await answer
        } catch {
            return null
        } finally {
            try {
                port?.terminate()
            } catch {
                // A worker that cannot be ended is abandoned; the derivation goes on.
            }
        }
    }

    async function derive(password: Uint8Array, salt: Uint8Array, params: KdfParams): Promise<Uint8Array> {
        const fallback = options.fallback ?? deriveKek
        if (params.m > WORKER_M_MAX_KIB) {
            return await fallback(password, salt, params)
        }
        const key = await viaWorker(password, salt, params)
        if (key !== null) {
            return key
        }
        return await fallback(password, salt, params)
    }

    return (password, salt, params) => {
        const result = tail.then(() => derive(password, salt, params))
        tail = result.then(() => undefined, () => undefined)
        return result
    }
}

/** The `Kdf` of the sealed writer and reader: a worker where the page has one, the main thread otherwise. */
export const workerKdf: Kdf = createWorkerKdf()
