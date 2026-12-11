/**
 * Page side of the Android exit record's call marks. A script call writes one start mark before it runs and one end mark
 * when it is over, so a later process exit can be set against what the page was doing. The host object only accepts
 * marks and returns nothing; everywhere it is absent (web, desktop, an old host) every function here does nothing and
 * the JS heap is not read. Nothing here throws and nothing awaits: a failing mark must never change a call.
 */

const KIND = {
    start: 0,
    ran: 1,
    stopped: 2,
    'time-cap': 3,
    'memory-cap': 4,
    'lua-error': 5,
    'bad-result': 6,
    unavailable: 7,
    'stopped-unstarted': 8,
} as const

/** How a started call ended, or `stopped-unstarted` for a stop that came before the call began. */
export type ScriptMarkEnd = Exclude<keyof typeof KIND, 'start'>

/** The host object `ExitMarksBridge` exposes to every frame; it has this one method. */
interface ExitMarksHost {
    mark(call: number, kind: number, used: number, limit: number): unknown
}

/** Call ordinal of this page life; the host rejects a start or end mark without one of at least 1. */
let calls = 0

function hostOf(): ExitMarksHost | null {
    const found: unknown = (globalThis as { __risuTaniumExitMarks?: unknown }).__risuTaniumExitMarks
    if ((typeof found !== 'object' && typeof found !== 'function') || found === null) {
        return null
    }
    return typeof (found as { mark?: unknown }).mark === 'function' ? found as ExitMarksHost : null
}

/** -1 when the engine reports no usable value, which the host stores as absent. */
function heapValue(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : -1
}

function send(call: number, kind: number): void {
    try {
        const host = hostOf()
        if (host === null) {
            return
        }
        const memory: unknown = (globalThis.performance as unknown as { memory?: unknown } | undefined)?.memory
        const heap = typeof memory === 'object' && memory !== null ? memory as { usedJSHeapSize?: unknown, jsHeapSizeLimit?: unknown } : {}
        host.mark(call, kind, heapValue(heap.usedJSHeapSize), heapValue(heap.jsHeapSizeLimit))
    } catch {
        // A mark that cannot be written is dropped; the call goes on.
    }
}

/** Writes the start mark of a call and returns its ordinal for `markScriptEnd`. Synchronous. */
export function markScriptStart(): number {
    calls += 1
    const call = calls
    send(call, KIND.start)
    return call
}

/** Writes the end mark of a started call; pass 0 with `stopped-unstarted` for a stop before the start. Synchronous. */
export function markScriptEnd(call: number, end: ScriptMarkEnd): void {
    send(call, KIND[end])
}
