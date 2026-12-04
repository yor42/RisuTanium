// A frame-paced work loop: each animation frame runs `step` at least once and keeps stepping until the frame's time
// budget is spent, so a long list of mounts is spread over frames instead of landing in one task. The global
// requestAnimationFrame, cancelAnimationFrame and performance.now are read at call time, so a test that replaces them
// takes effect.

export interface FrameHost {
    request: (callback: () => void) => number
    cancel: (handle: number) => void
    now: () => number
}

export interface FrameStagerOptions {
    // Does one unit of work and reports whether more remain.
    step: () => boolean
    // While true a frame does no work and the next frame is requested.
    paused: () => boolean
    budgetMs: number
    // Read after each step; true ends the frame's loop even with budget left, and more work still requests the next frame.
    endFrame?: () => boolean
    host?: FrameHost
}

export interface FrameStager {
    // Requests the first frame when none is pending; calling it again while running queues nothing more.
    start: () => void
    // Drops the pending frame; no further step runs until `start`.
    cancel: () => void
    readonly running: boolean
}

const defaultHost: FrameHost = {
    request: (callback) => requestAnimationFrame(() => callback()),
    cancel: (handle) => cancelAnimationFrame(handle),
    now: () => performance.now(),
}

export function createFrameStager(options: FrameStagerOptions): FrameStager {
    const host = options.host ?? defaultHost
    let pending: number | null = null

    function frame(): void {
        pending = null
        if (options.paused()) {
            pending = host.request(frame)
            return
        }
        const startedAt = host.now()
        let more = true
        do {
            more = options.step()
        } while (more && !(options.endFrame?.() ?? false) && host.now() - startedAt < options.budgetMs)
        if (more) {
            pending = host.request(frame)
        }
    }

    return {
        start() {
            if (pending === null) {
                pending = host.request(frame)
            }
        },
        cancel() {
            if (pending !== null) {
                host.cancel(pending)
                pending = null
            }
        },
        get running() {
            return pending !== null
        },
    }
}
