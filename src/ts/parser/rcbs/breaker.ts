// The engine-error breaker: three engine errors within ten minutes trip the engine path for the rest of the session or
// until the setting is toggled. Module memory only; the loader's reset hook clears it.
const TRIP_COUNT = 3
const WINDOW_MS = 600_000

let errorTimes: number[] = []

// Records one engine error and returns true when it trips the breaker.
export function noteEngineError(now: number = Date.now()): boolean {
    errorTimes = errorTimes.filter((at) => now - at <= WINDOW_MS)
    errorTimes.push(now)
    return errorTimes.length >= TRIP_COUNT
}

export function resetBreaker(): void {
    errorTimes = []
}
