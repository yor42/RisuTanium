// Page side of the tokenizer worker. The libraries (about 37 MB of wasm and vocabulary once loaded) live in a
// worker that is terminated after a quiet period, so a session that stopped sending gives the memory back; the
// next call starts a new worker. Where there is no worker, or it fails, the same request runs on the page's own
// engines, which return the same ids.

import type { TokenEncoding, TokenizerEngines, TokenizerRequest } from './tokenizerEngines'

export type TokenizerWorkerRequest = { id: number, request: TokenizerRequest, text: string }

export type TokenizerWorkerReply =
    | { id: number, ok: true, result: TokenEncoding }
    | { id: number, ok: false, message: string }

/** What the client needs of a worker; `createTokenizerWorkerPort` adapts a real one. */
export interface TokenizerWorkerPort {
    post(message: TokenizerWorkerRequest): void
    listen(onReply: (reply: TokenizerWorkerReply) => void, onFailure: () => void): void
    terminate(): void
}

/**
 * Quiet time before the worker is terminated. Sends are minutes apart, so the next send after a pause pays one
 * library reload, while a send burst or a chat-open warm-up (one call per uncached text) keeps the worker.
 */
export const TOKENIZER_IDLE_MS = 5 * 60 * 1000

export type TokenizerClientDeps = {
    /** The page's own engines: the fallback, and the retry after a worker failure. */
    fallback: TokenizerEngines
    /** Starts a worker, or returns null where none can run. */
    spawn: () => TokenizerWorkerPort | null
    idleMs?: number
}

export interface TokenizerClient {
    encode(request: TokenizerRequest, text: string): Promise<TokenEncoding>
}

type Pending = {
    request: TokenizerRequest
    text: string
    resolve: (result: TokenEncoding) => void
    reject: (error: unknown) => void
}

export function createTokenizerClient(deps: TokenizerClientDeps): TokenizerClient {
    const idleMs = deps.idleMs ?? TOKENIZER_IDLE_MS
    let port: TokenizerWorkerPort | null = null
    // After a worker failure or a failed start every call runs on the page: no restart loop.
    let workerDisabled = false
    let nextId = 1
    const pending = new Map<number, Pending>()
    let idleTimer: ReturnType<typeof setTimeout> | null = null

    const clearIdle = () => {
        if (idleTimer !== null) {
            clearTimeout(idleTimer)
            idleTimer = null
        }
    }

    const armIdle = () => {
        clearIdle()
        if (port === null) {
            return
        }
        idleTimer = setTimeout(() => {
            idleTimer = null
            // A request in flight keeps the worker; its completion arms the timer again.
            if (pending.size > 0 || port === null) {
                return
            }
            port.terminate()
            port = null
        }, idleMs)
    }

    const runOnPage = (job: Pending) => {
        deps.fallback.encode(job.request, job.text).then(job.resolve, job.reject)
    }

    const failWorker = () => {
        workerDisabled = true
        clearIdle()
        port?.terminate()
        port = null
        const jobs = [...pending.values()]
        pending.clear()
        for (const job of jobs) {
            runOnPage(job)
        }
    }

    const onReply = (reply: TokenizerWorkerReply) => {
        const job = pending.get(reply.id)
        if (job === undefined) {
            return
        }
        pending.delete(reply.id)
        if (reply.ok) {
            job.resolve(reply.result)
        } else {
            // The page's engines either succeed where the worker could not load a library, or raise the same load error.
            runOnPage(job)
        }
        if (pending.size === 0) {
            armIdle()
        }
    }

    const ensurePort = (): TokenizerWorkerPort | null => {
        if (port !== null) {
            return port
        }
        if (workerDisabled) {
            return null
        }
        let started: TokenizerWorkerPort | null = null
        try {
            started = deps.spawn()
        } catch {
            started = null
        }
        if (started === null) {
            workerDisabled = true
            return null
        }
        const mine = started
        mine.listen(
            reply => { if (port === mine) onReply(reply) },
            () => { if (port === mine) failWorker() },
        )
        port = mine
        return mine
    }

    return {
        encode(request, text) {
            clearIdle()
            const active = ensurePort()
            if (active === null) {
                return deps.fallback.encode(request, text)
            }
            return new Promise<TokenEncoding>((resolve, reject) => {
                const id = nextId++
                pending.set(id, { request, text, resolve, reject })
                try {
                    active.post({ id, request, text })
                } catch {
                    failWorker()
                }
            })
        },
    }
}

/** The real worker, or null where workers are unavailable. */
export function createTokenizerWorkerPort(): TokenizerWorkerPort | null {
    if (typeof Worker === 'undefined') {
        return null
    }
    try {
        const worker = new Worker(new URL('./tokenizer.worker.ts', import.meta.url), { type: 'module' })
        return {
            post: message => worker.postMessage(message),
            listen(onReply, onFailure) {
                worker.onmessage = (event: MessageEvent<TokenizerWorkerReply>) => onReply(event.data)
                worker.onerror = () => onFailure()
                worker.onmessageerror = () => onFailure()
            },
            terminate: () => worker.terminate(),
        }
    } catch {
        return null
    }
}
