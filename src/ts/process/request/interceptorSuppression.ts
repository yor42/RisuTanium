/**
 * Marks the abort signals of runs whose requests are guarded from plugin body interceptors. Iris, a workspace Utility run
 * and every Hybrid run mark their own signal; every request and tool follow-up of that run carries the same signal object,
 * so the transport checks the signal it was handed. Membership is by identity: a request with another signal (a derived
 * signal, none at all) is never guarded, so a missed registration keeps the interceptors running instead of silently
 * skipping them for an unrelated request. Every channel checks: `globalFetch` and `fetchNative` go through the shared
 * interceptor loop in `bodyInterceptors.ts`, so each adapter must hand its request the run's signal.
 */
export type InterceptorGuard =
    /** Only plugins the user allowed to edit guarded requests are called. */
    | 'allowed-only'
    /** No plugin is called, whatever the user allowed. */
    | 'closed'

const guards = new WeakMap<AbortSignal, InterceptorGuard>()

/** Closes every request that carries `signal` to all interceptors. It wins over `limitInterceptorsFor` in either order. */
export function suppressInterceptorsFor(signal: AbortSignal): void {
    guards.set(signal, 'closed')
}

/** Leaves the requests that carry `signal` only to the plugins the user allowed to edit guarded requests. */
export function limitInterceptorsFor(signal: AbortSignal): void {
    if (guards.get(signal) !== 'closed') {
        guards.set(signal, 'allowed-only')
    }
}

/** The guard of the request carrying `signal`, or null when every interceptor is called. */
export function interceptorGuardOf(signal: AbortSignal | null | undefined): InterceptorGuard | null {
    return signal === null || signal === undefined ? null : guards.get(signal) ?? null
}

/** Whether the request carrying `signal` is guarded, in either way: a plugin the user did not allow never sees it. */
export function interceptorsSuppressed(signal: AbortSignal | null | undefined): boolean {
    return interceptorGuardOf(signal) !== null
}
