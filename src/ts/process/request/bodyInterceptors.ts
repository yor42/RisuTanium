import { bodyIntercepterStore } from "src/ts/stores.svelte"
import { raceAbort, type RaceOutcome } from "../abortRace"
import { interceptorGuardOf } from "./interceptorSuppression"
import { mayEditGuardedRequests } from "../../plugins/apiV3/pluginRequestEdits.svelte"
import { PluginsReloadedError, assertSendNotEnded, blockSendForReload, endSendForReload, watchPluginReload } from "../../plugins/pluginReload"

type InterceptorCallback = (typeof bodyIntercepterStore)[number]['callback']

/**
 * The one loop that calls the registered body interceptors, in registration order. Each call is raced on
 * `signal`: an interceptor that never settles cannot hold the caller after a Stop, and no later interceptor
 * is called once one is abandoned. A throw is logged and the next interceptor runs. A signal closed through
 * `suppressInterceptorsFor` calls none, and one limited through `limitInterceptorsFor` calls only those of plugins the user
 * allowed, asked again before each call, so turning it off holds for the rest of the run. Every entry point inherits the check. The loop runs over the list as it was, so removing the entry being
 * awaited does not skip the next one. A reload during a call blocks the later requests of the send; with
 * `throwOnReload` it also ends the send, so this request does not go out.
 */
async function forEachBodyInterceptor(
    signal: AbortSignal | null | undefined,
    call: (callback: InterceptorCallback) => Promise<unknown>,
    throwOnReload: boolean,
): Promise<{ settled: boolean }> {
    const guard = interceptorGuardOf(signal)
    if (guard === 'closed') {
        return { settled: true }
    }
    for (const interceptor of [...bodyIntercepterStore]) {
        if (guard === 'allowed-only' && !mayEditGuardedRequests(interceptor.scriptHash)) {
            continue
        }
        const reloaded = watchPluginReload()
        try {
            const raced = await raceAbort(signal, () => call(interceptor.callback), { label: 'A body interceptor' })
            if (!raced.settled) {
                return { settled: false }
            }
        }
        catch (e) {
            console.error(e)
        }
        if (reloaded()) {
            if (throwOnReload) {
                endSendForReload(signal)
                throw new PluginsReloadedError()
            }
            blockSendForReload(signal)
        }
    }
    return { settled: true }
}

/**
 * Chaining entry point: each interceptor receives the current payload, and a falsy return keeps it.
 * Used by `globalFetch` and `fetchNative`. A send a reload ended throws here, with or without an interceptor.
 */
export async function runBodyInterceptors<T>(payload: T, kind: string, signal: AbortSignal | null | undefined): Promise<RaceOutcome<T>> {
    assertSendNotEnded(signal)
    const outcome = await forEachBodyInterceptor(signal, async (callback) => {
        payload = (await callback(payload, kind)) || payload
    }, true)
    return outcome.settled ? { settled: true, value: payload } : { settled: false }
}

/**
 * Non-chaining entry point: each interceptor receives `argumentOf()`, evaluated for that call, and its return
 * value is ignored. Used by the Gemini event callbacks, on a reply that has arrived: a reload keeps the reply and only
 * stops the later requests of the send.
 */
export async function notifyBodyInterceptors(argumentOf: () => unknown, kind: string, signal: AbortSignal | null | undefined): Promise<RaceOutcome<void>> {
    const outcome = await forEachBodyInterceptor(signal, async (callback) => {
        await callback(argumentOf(), kind)
    }, false)
    return outcome.settled ? { settled: true, value: undefined } : { settled: false }
}
