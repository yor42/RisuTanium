// Background warm-up of the token count cache for the chat that is open, so the
// first send after a cold start does not encode the whole chat on its own path.
// Pure scheduling: the counting and the idle hook are injected.

/** Longest stretch of counting before the thread is handed back. */
export const PREWARM_SLICE_MS = 8

/** Newest messages warmed; older ones are trimmed from a send first or already counted. */
export const PREWARM_MAX_TEXTS = 600

export type WarmOutcome = 'hit' | 'miss' | 'skipped'

export type PrewarmDeps = {
    /** Runs the callback when the page is idle, or soon after where it has no idle callback. */
    whenIdle: (callback: () => void) => void
    now: () => number
    warm: (text: string) => Promise<WarmOutcome>
}

export type PrewarmStats = { counted: number, hits: number, skipped: boolean, cancelled: boolean }

export type PrewarmHandle = {
    cancel: () => void
    /** Resolves when the run ended, whether it finished, was cancelled or stopped on a skipped configuration. */
    done: Promise<PrewarmStats>
}

/** Warms `texts` (newest first) in slices of at most PREWARM_SLICE_MS, one idle callback per slice. */
export function startTokenPrewarm(texts: readonly string[], deps: PrewarmDeps): PrewarmHandle {
    const queue = texts.filter(text => typeof text === 'string' && text.length > 0).slice(0, PREWARM_MAX_TEXTS)
    const stats: PrewarmStats = { counted: 0, hits: 0, skipped: false, cancelled: false }
    let cancelled = false
    let resolveDone: (value: PrewarmStats) => void = () => { }
    const done = new Promise<PrewarmStats>(resolve => { resolveDone = resolve })
    let next = 0

    const finish = () => resolveDone(stats)
    const slice = async () => {
        if (cancelled) {
            stats.cancelled = true
            return finish()
        }
        const start = deps.now()
        try {
            while (next < queue.length && deps.now() - start < PREWARM_SLICE_MS) {
                const outcome = await deps.warm(queue[next++])
                if (outcome === 'skipped') {
                    stats.skipped = true
                    return finish()
                }
                stats.counted++
                if (outcome === 'hit') stats.hits++
                if (cancelled) break
            }
        } catch {
            // A failing tokenizer load is left for the send, which reports it.
            return finish()
        }
        if (cancelled) {
            stats.cancelled = true
            return finish()
        }
        if (next >= queue.length) return finish()
        deps.whenIdle(slice)
    }
    deps.whenIdle(slice)
    return {
        cancel: () => { cancelled = true },
        done,
    }
}

const IDLE_TIMEOUT_MS = 4000

export function browserPrewarmDeps(warm: PrewarmDeps['warm']): PrewarmDeps {
    return {
        whenIdle: callback => {
            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(() => callback(), { timeout: IDLE_TIMEOUT_MS })
            } else {
                setTimeout(callback, 50)
            }
        },
        now: () => performance.now(),
        warm,
    }
}

let tokenizerModule: Promise<typeof import('./tokenizer')> | null = null

/** The app's warm-up: the tokenizer module is loaded here, off the boot path, on the first idle slice. */
export function startChatTokenPrewarm(texts: readonly string[]): PrewarmHandle {
    return startTokenPrewarm(texts, browserPrewarmDeps(async text => {
        tokenizerModule ??= import('./tokenizer')
        return (await tokenizerModule).warmTokenCount(text)
    }))
}
