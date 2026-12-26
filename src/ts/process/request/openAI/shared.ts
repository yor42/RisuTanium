import { getDatabase } from "src/ts/storage/database.svelte"
import { isLocalNetworkUrl } from "src/ts/network/localNetwork"

export interface LocalNetworkRequestOptions {
    networkRoute?: 'auto' | 'local_network'
    requestTimeoutMs?: number
}

export function getLocalNetworkRequestOptions(url: string, db = getDatabase(), useStreaming = false): LocalNetworkRequestOptions {
    if (!db.localNetworkMode || !isLocalNetworkUrl(url)) {
        return {}
    }

    const timeoutSec = Number.isFinite(db.localNetworkTimeoutSec) && db.localNetworkTimeoutSec > 0
        ? db.localNetworkTimeoutSec
        : 600

    return {
        networkRoute: 'local_network',
        requestTimeoutMs: useStreaming ? Math.max(1, Math.floor(timeoutSec * 1000)) : undefined
    }
}

/** How long the source of an errored owned stream is given to end by itself, counted only while the page is visible. */
export const ERROR_SOURCE_WAIT_MS = 2000

/**
 * Reads the source of an errored owned stream to its end, so that its record closes as the server ends it. When the wait
 * runs out, or on a stop, the source is cancelled. It never rejects: the reply fails with the server's error, not with
 * what ending the source brings.
 */
export function awaitSourceEnd(source: ReadableStream<Uint8Array>, stops: (AbortSignal | null | undefined)[]): Promise<void> {
    const reader = source.getReader()
    return new Promise<void>((resolve) => {
        const page = typeof document === 'undefined' ? null : document
        let timer: ReturnType<typeof setTimeout> | undefined
        let over = false
        const finish = () => {
            if(over){
                return
            }
            over = true
            clearTimeout(timer)
            page?.removeEventListener('visibilitychange', count)
            for(const stop of stops){
                stop?.removeEventListener('abort', giveUp)
            }
            resolve()
        }
        const giveUp = () => {
            reader.cancel().catch(() => {})
            finish()
        }
        const count = () => {
            clearTimeout(timer)
            if(page?.visibilityState !== 'hidden'){
                timer = setTimeout(giveUp, ERROR_SOURCE_WAIT_MS)
            }
        }
        if(stops.some((stop) => stop?.aborted)){
            giveUp()
            return
        }
        for(const stop of stops){
            stop?.addEventListener('abort', giveUp, { once: true })
        }
        page?.addEventListener('visibilitychange', count)
        count()
        void (async () => {
            try {
                while(!over && !(await reader.read()).done){ /* nothing after the error is used */ }
            } catch (error) {}
            finish()
        })()
    })
}
