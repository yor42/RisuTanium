export interface RenderTimers {
    setTimeout: (fn: () => void, ms: number) => unknown
    clearTimeout: (handle: unknown) => void
    now: () => number
}

const defaultTimers: RenderTimers = {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
}

export interface CoalescedRender {
    request: () => void
    dispose: () => void
}

/**
 * Serializes an async render: at most one `run` is in flight, and any number of requests during it, or during the
 * wait for `minIntervalMs` after the last start, give exactly one further run that sees the latest state. After
 * `dispose` no run starts. A throwing `run` is logged and does not stop later requests.
 */
export function createCoalescedRender(options: {
    run: () => Promise<void> | void
    minIntervalMs?: number
    timers?: RenderTimers
}): CoalescedRender {
    const { run } = options
    const minIntervalMs = options.minIntervalMs ?? 0
    const timers = options.timers ?? defaultTimers
    let running = false
    let pending = false
    let disposed = false
    let timer: unknown = null
    let lastStart = Number.NEGATIVE_INFINITY

    function start() {
        running = true
        lastStart = timers.now()
        Promise.resolve()
            .then(run)
            .catch((error) => console.error('onboarding render failed', error))
            .finally(() => {
                running = false
                if (!disposed && pending) {
                    pending = false
                    schedule()
                }
            })
    }

    function schedule() {
        if (timer !== null) {
            return
        }
        const wait = lastStart + minIntervalMs - timers.now()
        if (wait <= 0) {
            start()
            return
        }
        timer = timers.setTimeout(() => {
            timer = null
            if (disposed) {
                return
            }
            if (running) {
                pending = true
                return
            }
            start()
        }, wait)
    }

    return {
        request() {
            if (disposed) {
                return
            }
            if (running) {
                pending = true
                return
            }
            schedule()
        },
        dispose() {
            disposed = true
            pending = false
            if (timer !== null) {
                timers.clearTimeout(timer)
                timer = null
            }
        },
    }
}
