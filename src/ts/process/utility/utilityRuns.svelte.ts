/**
 * Run bookkeeping for Utility requests. A Utility run has its own id and its own AbortController and is tracked here
 * only: it shares no state with a chat send, so stopping one never stops the other, in either direction.
 */

export interface UtilityRun {
    id: string
    signal: AbortSignal
    /** Releases the run's conversation. Safe to call more than once. */
    end: () => void
}

interface LiveRun {
    conversationId: string
    controller: AbortController
}

const liveRuns = new Map<string, LiveRun>()
const endListeners = new Set<() => void>()
let nextRunNumber = 0

/**
 * Calls `listener` once for every run that ends, in a microtask after `end()` so the ending code finishes first. A run that is
 * only aborted has not ended; a second `end()` of the same run notifies nobody. A listener that throws is logged. Returns its unsubscribe.
 */
export function onUtilityRunEnded(listener: () => void): () => void {
    endListeners.add(listener)
    return () => {
        endListeners.delete(listener)
    }
}

const startListeners = new Set<() => void>()

/**
 * Calls `listener` once for every run that starts, in a microtask after `startUtilityRun` so the starting code finishes first.
 * A listener that throws is logged. Returns its unsubscribe.
 */
export function onUtilityRunStarted(listener: () => void): () => void {
    startListeners.add(listener)
    return () => {
        startListeners.delete(listener)
    }
}

function notifyRunStarted(): void {
    if (startListeners.size === 0) {
        return
    }
    queueMicrotask(() => {
        for (const listener of [...startListeners]) {
            try {
                listener()
            } catch (error) {
                console.error('Utility: A run-start listener failed:', error)
            }
        }
    })
}

/** The conversations that have a run neither ended nor aborted: the busy set the host is told about. */
export function liveUtilityConversationIds(): string[] {
    const ids = new Set<string>()
    for (const live of liveRuns.values()) {
        if (!live.controller.signal.aborted) {
            ids.add(live.conversationId)
        }
    }
    return [...ids]
}

function notifyRunEnded(): void {
    if (endListeners.size === 0) {
        return
    }
    queueMicrotask(() => {
        for (const listener of [...endListeners]) {
            try {
                listener()
            } catch (error) {
                console.error('Utility: A run-end listener failed:', error)
            }
        }
    })
}

/**
 * Starts a run for `conversationId`, or returns null while that conversation already has a live run. An aborted run
 * no longer holds its conversation, so a new run may start while the aborted one is still unwinding.
 */
export function startUtilityRun(conversationId: string): UtilityRun | null {
    if (utilityRunLive(conversationId)) {
        return null
    }
    nextRunNumber += 1
    const id = `utility-run-${nextRunNumber}`
    const controller = new AbortController()
    liveRuns.set(id, { conversationId, controller })
    notifyRunStarted()
    return {
        id,
        signal: controller.signal,
        end: () => {
            if (liveRuns.delete(id)) {
                notifyRunEnded()
            }
        },
    }
}

/** Aborts the run `id` only. False when no such run is live. */
export function abortUtilityRun(id: string): boolean {
    const live = liveRuns.get(id)
    if (!live) {
        return false
    }
    live.controller.abort()
    return true
}

/** Aborts every live run of `conversationId`; returns how many were aborted. A deleted conversation calls this before its list entry goes. */
export function abortConversationRuns(conversationId: string): number {
    let aborted = 0
    for (const live of liveRuns.values()) {
        if (live.conversationId === conversationId && !live.controller.signal.aborted) {
            live.controller.abort()
            aborted += 1
        }
    }
    return aborted
}

/** Aborts every live run; returns how many were aborted. The notification Stop calls it: a run per conversation may be live, and all of them stop. */
export function abortAllUtilityRuns(): number {
    let aborted = 0
    for (const live of liveRuns.values()) {
        if (!live.controller.signal.aborted) {
            live.controller.abort()
            aborted += 1
        }
    }
    return aborted
}

/** Whether `conversationId` still has a run entry, aborted or not: an aborted run keeps unwinding, and writes its settle, until its end(). */
export function utilityRunUnwinding(conversationId: string): boolean {
    for (const live of liveRuns.values()) {
        if (live.conversationId === conversationId) {
            return true
        }
    }
    return false
}

/** Whether `conversationId` has a run that has not ended or been aborted. */
export function utilityRunLive(conversationId: string): boolean {
    for (const live of liveRuns.values()) {
        if (live.conversationId === conversationId && !live.controller.signal.aborted) {
            return true
        }
    }
    return false
}
