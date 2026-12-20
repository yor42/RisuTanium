/**
 * How a speech clip request reaches the network. The app uses the library native fetch, whose Rust side
 * refuses a redirect that leaves the origin and enforces the private-network decision. A browser page uses
 * `fetch` with redirects off and refuses every 3xx. Neither path goes through the proxy route, the user
 * script fetch or the global fetch, all of which follow redirects or run interceptors.
 *
 * Node-safe at load: the platform and the native fetch are imported only inside the selection, so a
 * context without a window never loads them.
 */
import { isPrivateNetworkHost } from './clipPolicy'
import type { SpeechFailure } from './types'

export interface SpeechTransportRequest {
    headers: Record<string, string>
    body: string
    signal: AbortSignal
}

export type SpeechTransport = (url: string, request: SpeechTransportRequest) => Promise<Response>

export interface TransportPolicy {
    /** The approved connection's private-network decision: enforced by the native side in the app, on literal hosts in a page. */
    allowPrivate: boolean
    /** Whether the request carries an Authorization header, which the native fetch log then masks. */
    keyed: boolean
}

/** A refusal the transport itself decided; the adapter reports it as the failure it names. */
export class SpeechTransportError extends Error {
    readonly failure: SpeechFailure

    constructor(failure: SpeechFailure) {
        super(failure.detail ?? failure.kind)
        this.name = 'SpeechTransportError'
        this.failure = failure
    }
}

export type TransportSelection =
    | { ok: true, transport: SpeechTransport, failure?: undefined }
    | { ok: false, failure: SpeechFailure }

/**
 * Plain `fetch` that never follows a redirect: a 3xx or an opaque redirect is refused and its body dropped.
 * A page cannot resolve names, so the private-network decision is enforced on the literal host only, with
 * the classification the app's native policy uses: loopback (`localhost`, `*.localhost`, 127/8, 0.0.0.0, `::`,
 * `::1`) and public hosts are always allowed; literal private addresses (RFC 1918, link-local, 100.64/10,
 * unique-local, multicast and reserved, and IPv4 embedded in mapped, translated, NAT64, 6to4 and compatible
 * forms) are refused before any request unless `allowPrivate` is on.
 */
export function createBrowserSpeechTransport(policy: TransportPolicy): SpeechTransport {
    return async (url, request) => {
        if (!policy.allowPrivate && isPrivateNetworkHost(new URL(url).hostname)) {
            throw new SpeechTransportError({ kind: 'blocked-private' })
        }
        return browserFetch(url, request)
    }
}

async function browserFetch(url: string, request: SpeechTransportRequest): Promise<Response> {
    const response = await fetch(url, {
        method: 'POST',
        headers: request.headers,
        body: request.body,
        signal: request.signal,
        redirect: 'manual',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
    })
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        response.body?.cancel().catch(() => {})
        throw new SpeechTransportError({ kind: 'redirect-refused', status: response.status || undefined })
    }
    return response
}

/** The app's transport: the library native fetch with the connection's private-network decision and no fetch log. */
export function createNativeSpeechTransport(policy: TransportPolicy): SpeechTransport {
    return async (url, request) => {
        const { libraryNativeFetch, NativeDestinationError } = await import('src/ts/network/untrustedFetch')
        try {
            return await libraryNativeFetch(
                url,
                { method: 'POST', headers: request.headers, body: request.body, signal: request.signal },
                {
                    allowPrivate: policy.allowPrivate,
                    redactHeaders: policy.keyed ? ['Authorization'] : undefined,
                    log: false,
                },
            )
        } catch (error) {
            if (error instanceof NativeDestinationError) {
                throw new SpeechTransportError({ kind: error.kind })
            }
            throw error
        }
    }
}

/** The transport for this context, or `unavailable` where there is no window to run a request from. */
export async function selectTransport(policy: TransportPolicy): Promise<TransportSelection> {
    if (typeof window === 'undefined') {
        return { ok: false, failure: { kind: 'unavailable', detail: 'Speech needs the app or a browser page.' } }
    }
    const { isTauri } = await import('src/ts/platform')
    return { ok: true, transport: isTauri ? createNativeSpeechTransport(policy) : createBrowserSpeechTransport(policy) }
}
