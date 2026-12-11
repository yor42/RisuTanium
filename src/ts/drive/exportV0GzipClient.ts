import { assembleRisuSaveV0, gzipV0Block, v0GzipInputs, type V0Plan } from '../storage/risuSaveV0'
import type { GzipFreezeWatch } from './exportGzipClient'

/**
 * The page side of the V0 compat export's gzip worker (`drive/exportV0GzipWorker.ts`). The plan (the one step that reads
 * the tree) is built by the caller; this only moves the per-block gzip off the calling thread. The page keeps the plan's
 * raw blocks until the worker answers, and any failure (no worker, a throwing constructor, a hidden page, an error or
 * malformed reply, a failed post, a timeout) gzips them on the calling thread with `gzipV0Block`, so the entry's bytes
 * are the same on every route and a worker failure never fails the export. The worker is terminated on every exit.
 */

const JOB_ID = 1
const MIB = 1024 * 1024

/** The longest the worker may stay silent: 30 s plus 250 ms per MiB of raw JSON, as for the streamed route. */
export function v0GzipTimeoutMs(rawBytes: number): number {
    return 30_000 + 250 * Math.ceil(rawBytes / MIB)
}

export interface V0GzipOptions {
    disabled?: boolean
    freeze?: GzipFreezeWatch
    timeoutMs?: number
}

export interface V0GzipResult {
    data: Uint8Array
    via: 'worker' | 'main'
    reason?: string
    rawBytes: number
}

export interface V0GzipJob {
    result(): Promise<V0GzipResult>
    pending(): boolean
    /** Terminates the worker and drops the kept blocks; `result()` then rejects. A no-op once settled. */
    abort(): void
}

function parseReply(data: unknown, count: number): Uint8Array[] | null {
    if (typeof data !== 'object' || data === null) {
        return null
    }
    const candidate = data as { id?: unknown, pieces?: unknown, error?: unknown }
    if (candidate.id !== JOB_ID || candidate.error !== undefined || !Array.isArray(candidate.pieces) || candidate.pieces.length !== count) {
        return null
    }
    return candidate.pieces.every((piece) => piece instanceof Uint8Array) ? candidate.pieces as Uint8Array[] : null
}

const noop = () => undefined

export function startV0Gzip(plan: V0Plan, options: V0GzipOptions = {}): V0GzipJob {
    const inputs = v0GzipInputs(plan)
    const rawBytes = inputs.reduce((sum, raw) => sum + raw.length, 0)
    const viaMain = (reason: string): V0GzipResult => ({ data: assembleRisuSaveV0(plan, inputs.map(gzipV0Block)), via: 'main', reason, rawBytes })
    const inline = (reason: string): V0GzipJob => {
        // The main-thread route throws here, like `writeRisuSaveV0`.
        const result = Promise.resolve(viaMain(reason))
        return { result: () => result, pending: () => false, abort: noop }
    }
    const freeze = options.freeze
    if (options.disabled === true) {
        return inline('disabled')
    }
    if (typeof Worker === 'undefined') {
        return inline('no-worker')
    }
    if (freeze !== undefined && freeze.frozen()) {
        return inline('hidden')
    }
    let spawned: Worker
    try {
        spawned = new Worker(new URL('./exportV0GzipWorker.ts', import.meta.url), { type: 'module' })
    } catch {
        return inline('spawn')
    }

    let worker: Worker | null = spawned
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let unsubscribe: () => void = noop
    let resolveJob: (result: V0GzipResult) => void = noop
    let rejectJob: (error: unknown) => void = noop
    const promise = new Promise<V0GzipResult>((resolve, reject) => {
        resolveJob = resolve
        rejectJob = reject
    })
    promise.catch(noop)

    const release = () => {
        settled = true
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
        unsubscribe()
        unsubscribe = noop
        const ended = worker
        worker = null
        try {
            ended?.terminate()
        } catch {
            // The worker is already gone.
        }
    }
    const fallback = (reason: string) => {
        if (settled) {
            return
        }
        release()
        try {
            resolveJob(viaMain(reason))
        } catch (error) {
            rejectJob(error)
        }
    }

    spawned.onmessage = (event: MessageEvent<unknown>) => {
        if (worker !== spawned || settled) {
            return
        }
        const pieces = parseReply(event.data, inputs.length)
        if (pieces === null) {
            fallback('reply')
            return
        }
        release()
        try {
            resolveJob({ data: assembleRisuSaveV0(plan, pieces), via: 'worker', rawBytes })
        } catch (error) {
            rejectJob(error)
        }
    }
    spawned.onerror = () => {
        if (worker === spawned) {
            fallback('error')
        }
    }
    spawned.onmessageerror = () => {
        if (worker === spawned) {
            fallback('messageerror')
        }
    }
    if (freeze !== undefined) {
        unsubscribe = freeze.onChange(() => {
            if (freeze.frozen()) {
                fallback('hidden')
            }
        })
    }

    try {
        // Exact copies travel; the page keeps the originals for the fallback.
        const copies = inputs.map((raw) => new Uint8Array(raw))
        spawned.postMessage({ id: JOB_ID, raws: copies }, copies.map((copy) => copy.buffer as ArrayBuffer))
        timer = setTimeout(() => fallback('timeout'), options.timeoutMs ?? v0GzipTimeoutMs(rawBytes))
    } catch {
        fallback('post')
    }

    return {
        result: () => promise,
        pending: () => !settled,
        abort() {
            if (settled) {
                return
            }
            release()
            rejectJob(new Error('The database gzip was aborted'))
        },
    }
}
