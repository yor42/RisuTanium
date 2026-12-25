// The engine-error breaker: three engine errors within ten minutes count as a trip. The trip flag lives in
// `parser/rapidcbs.ts` and lasts until reload or the test-only reset in that file; toggling `useLegacyCBS`
// does not clear it. This list is module memory only.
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
