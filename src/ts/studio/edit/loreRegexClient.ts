// Runs one lorebook find and replace job in a Web Worker under a deadline. Invariant: the job never runs in the page's
// thread. A catastrophic-backtracking pattern cannot be interrupted in the thread that runs it, so the only way to stop
// one is to terminate the worker; every job therefore owns a fresh worker that is terminated when the job settles, at
// the deadline or on abort included. A pattern that does not compile is refused before any worker exists.

import { compileLoreRegex, type LoreRegexPattern } from './loreRegexCore'
import type { LoreRegexReply, LoreRegexRequest } from './loreRegex.worker'

export const LORE_REGEX_DEADLINE_MS = 2000

/** What the page needs of a worker; `createLoreRegexPort` adapts a real one. */
export interface LoreRegexPort {
    post(request: LoreRegexRequest): void
    listen(onReply: (reply: LoreRegexReply) => void, onFailure: () => void): void
    terminate(): void
}

export function createLoreRegexPort(): LoreRegexPort | null {
    if (typeof Worker === 'undefined') return null
    try {
        const worker = new Worker(new URL('./loreRegex.worker.ts', import.meta.url), { type: 'module' })
        return {
            post: (request) => worker.postMessage(request),
            listen(onReply, onFailure) {
                worker.onmessage = (event: MessageEvent<LoreRegexReply>) => onReply(event.data)
                worker.onerror = () => onFailure()
                worker.onmessageerror = () => onFailure()
            },
            terminate: () => worker.terminate(),
        }
    } catch {
        return null
    }
}

export type LoreRegexOutcome =
    | { results: string[]; matchCount: number }
    | { invalid: string }
    | { cancelled: 'timeout' | 'abort' }
    | { failed: 'unavailable' | 'worker' }

export interface LoreRegexRunOptions {
    /** Tests inject a port; the default adapts a real worker, or is `null` where the page has none. */
    spawn?: () => LoreRegexPort | null
    /** The whole job, from the post to the reply. */
    deadlineMs?: number
    signal?: AbortSignal
    /** Starts a timer and returns its cancel; tests inject a fake clock. */
    schedule?: (ms: number, fire: () => void) => () => void
}

function defaultSchedule(ms: number, fire: () => void): () => void {
    const handle = setTimeout(fire, ms)
    return () => clearTimeout(handle)
}

let nextJob = 0

/** One result per text, in order. Never throws. */
export function runLoreRegex(texts: readonly string[], pattern: LoreRegexPattern, options: LoreRegexRunOptions = {}): Promise<LoreRegexOutcome> {
    const compiled = compileLoreRegex(pattern.pattern, pattern.flags)
    if ('invalid' in compiled) return Promise.resolve({ invalid: compiled.invalid })
    const { signal } = options
    if (signal?.aborted === true) return Promise.resolve({ cancelled: 'abort' })
    const port = (options.spawn ?? createLoreRegexPort)()
    if (port === null) return Promise.resolve({ failed: 'unavailable' })
    const id = ++nextJob
    return new Promise<LoreRegexOutcome>((resolve) => {
        let settled = false
        let cancelTimer: () => void = () => {}
        const onAbort = (): void => finish({ cancelled: 'abort' })
        function finish(outcome: LoreRegexOutcome): void {
            if (settled) return
            settled = true
            cancelTimer()
            signal?.removeEventListener('abort', onAbort)
            port!.terminate()
            resolve(outcome)
        }
        port.listen(
            (reply) => {
                if (reply.id !== id) return
                finish(reply.kind === 'done' ? { results: reply.results, matchCount: reply.matchCount } : { invalid: reply.message })
            },
            () => finish({ failed: 'worker' }),
        )
        signal?.addEventListener('abort', onAbort, { once: true })
        cancelTimer = (options.schedule ?? defaultSchedule)(options.deadlineMs ?? LORE_REGEX_DEADLINE_MS, () => finish({ cancelled: 'timeout' }))
        port.post({ id, texts: [...texts], pattern: pattern.pattern, flags: pattern.flags, replacement: pattern.replacement })
    })
}
