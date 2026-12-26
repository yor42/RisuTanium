/**
 * The send path of a workspace-server client. It is the `send` option of `MCPClient`, so every request the
 * client makes passes through here: the client never holds a slot value, the transport attaches slot headers
 * itself, pins every URL to one origin, and owns the abort controllers of its requests. `close()` is terminal.
 *
 * The private-network and redirect rules are enforced by the native side only, or on a Node-served page by the page's
 * own server; this module refuses to send anywhere else because nothing else would enforce them there.
 */
import { libraryNativeFetch, NativeDestinationError, nodeLibraryAvailable } from "../../network/untrustedFetch"
import { getAllowPrivate } from "../../network/privateNetworkConsent"
import { hasServerLanConsent } from "../../network/mcpServerNetworkConsent"
import { basicCredentials } from "./library/mcpOAuthFlow"
import { isTauri as platformIsTauri } from "../../platform"
import { detach, linkedAbort } from "../abortRace"

export type LibrarySendInit = {
    method: 'GET' | 'POST'
    headers?: Record<string, string>
    body?: string
    signal?: AbortSignal
    /** False keeps the request and its response out of the request log; OAuth calls carry codes and tokens. */
    logFetch?: boolean
}

export type LibrarySend = (url: string, init: LibrarySendInit) => Promise<Response>

export type TransportFailure = 'closed' | 'origin-refused' | 'redirect-refused' | 'blocked-private' | 'auth-required' | 'secret-unavailable' | 'network'

/** `retry` marks a failure that says nothing about the sign-in. */
export type BearerOutcome = { token: string } | { fail: 'auth-required' | 'secret-unavailable', retry?: true }

/**
 * Where a transport gets an OAuth access token. The transport never sees a refresh token: it asks for the current
 * token before a send, asks once for a replacement after a 401, and reports a token the server accepted.
 */
export type BearerSource = {
    current(signal: AbortSignal): Promise<BearerOutcome>
    renew(stale: string, signal: AbortSignal): Promise<BearerOutcome>
    markProven(token: string): void
}

export type TransportSlot = {
    use: 'header' | 'bearer'
    /** The header name; read only for `use: 'header'`. */
    header?: string
    value: string
}

export interface LibraryTransport {
    readonly send: LibrarySend
    /** Aborts when the transport closes. Races of waits that never settle after a close use it. */
    readonly closedSignal: AbortSignal
    readonly closed: boolean
    lastFailure(): TransportFailure | null
    /** Terminal and idempotent: aborts every request, drops the slot values and refuses every later send. */
    close(): void
}

export type TransportSpec = {
    origin: string
    slots: readonly TransportSlot[]
    /** Read for every request, after the request has been checked and before it is sent. */
    allowPrivate: () => Promise<boolean>
    /** An OAuth access-token source. The transport owns the Authorization header whenever it is given. */
    bearer?: BearerSource
}

export type TransportSeams = {
    fetch?: typeof libraryNativeFetch
    isTauri?: boolean
}

function pinnedOrigin(origin: string): string | null {
    try {
        return new URL(origin).origin
    } catch {
        return null
    }
}

export function createLibraryTransport(spec: TransportSpec, seams: TransportSeams = {}): LibraryTransport {
    const pinned = pinnedOrigin(spec.origin)
    let slots: TransportSlot[] = spec.slots.map((slot) => ({ ...slot }))
    let bearer: BearerSource | null = spec.bearer ?? null
    const hasSecret = slots.length > 0 || bearer !== null
    const redactHeaders: string[] = []
    for (const slot of slots) {
        if (slot.use === 'bearer') {
            redactHeaders.push('Authorization')
        } else if (slot.header) {
            redactHeaders.push(slot.header)
        }
    }
    if (bearer !== null && !redactHeaders.includes('Authorization')) {
        redactHeaders.push('Authorization')
    }
    const owned = new Set(redactHeaders.map((name) => name.toLowerCase()))
    owned.add('authorization')

    const closeController = new AbortController()
    const links = new Set<() => void>()
    let closed = false
    let failure: TransportFailure | null = null

    const record = (kind: TransportFailure) => {
        // A close ends requests with an abort; it must not hide the reason a request failed earlier.
        if (kind === 'closed' && failure !== null) {
            return
        }
        failure = kind
    }
    const refuse = (kind: TransportFailure, message: string): never => {
        record(kind)
        throw new Error(message)
    }

    /** Resolves to null when the transport closes first, so a wait that never settles cannot outlive the close. */
    const untilClosed = <T>(work: Promise<T>): Promise<T | null> => new Promise<T | null>((resolve, reject) => {
        const onAbort = () => resolve(null)
        if (closeController.signal.aborted) {
            resolve(null)
            return
        }
        closeController.signal.addEventListener('abort', onAbort, { once: true })
        work.then(
            (value) => {
                closeController.signal.removeEventListener('abort', onAbort)
                resolve(value)
            },
            (error) => {
                closeController.signal.removeEventListener('abort', onAbort)
                reject(error)
            },
        )
    })

    const send: LibrarySend = async (url, init) => {
        if (closed) {
            return refuse('closed', 'MCP server connection is closed')
        }
        if (!(seams.isTauri ?? platformIsTauri) && !(await nodeLibraryAvailable())) {
            return refuse('network', 'Workspace servers work only in the app')
        }
        if (closed) {
            return refuse('closed', 'MCP server connection is closed')
        }

        let parsed: URL
        try {
            parsed = new URL(url)
        } catch {
            return refuse('origin-refused', 'MCP request refused: invalid address')
        }
        if (parsed.username !== '' || parsed.password !== '' || pinned === null || parsed.origin !== pinned) {
            return refuse('origin-refused', 'MCP request refused: address is not the server origin')
        }

        const headers: Record<string, string> = {}
        for (const [name, value] of Object.entries(init.headers ?? {})) {
            if (!owned.has(name.toLowerCase())) {
                headers[name] = value
            }
        }
        for (const slot of slots) {
            if (slot.use === 'bearer') {
                headers['Authorization'] = `Bearer ${slot.value}`
            } else if (slot.header) {
                headers[slot.header] = slot.value
            }
        }

        const source = bearer
        let token: string | null = null
        if (source !== null) {
            let outcome: BearerOutcome | null
            try {
                outcome = await untilClosed(source.current(closeController.signal))
            } catch {
                outcome = { fail: 'auth-required' }
            }
            if (closed || outcome === null) {
                return refuse('closed', 'MCP server connection is closed')
            }
            if ('fail' in outcome) {
                return refuse(outcome.fail, 'MCP request not sent: no access token')
            }
            token = outcome.token
        }

        let allowPrivate = false
        try {
            allowPrivate = await spec.allowPrivate()
        } catch {
            allowPrivate = false
        }
        if (closed) {
            return refuse('closed', 'MCP server connection is closed')
        }

        const policy: Parameters<typeof libraryNativeFetch>[2] = hasSecret
            ? { allowPrivate, redactHeaders }
            : { allowPrivate }

        const attempt = async (accessToken: string | null): Promise<Response> => {
            const sentHeaders = accessToken === null ? headers : { ...headers, Authorization: `Bearer ${accessToken}` }
            const link = linkedAbort(init.signal, closeController.signal)
            links.add(link.dispose)
            const arg: Parameters<typeof libraryNativeFetch>[1] = {
                method: init.method,
                headers: sentHeaders,
                signal: link.signal,
            }
            if (init.method === 'POST') {
                arg.body = init.body ?? ''
            }
            let response: Response
            try {
                response = await (seams.fetch ?? libraryNativeFetch)(parsed.href, arg, policy)
            } catch (error) {
                if (closed) {
                    record('closed')
                } else if (error instanceof NativeDestinationError) {
                    record(error.kind)
                } else {
                    record('network')
                }
                throw error
            }
            if (closed) {
                const body = response.body
                if (body) {
                    detach('Cancelling a late MCP response', () => body.cancel())
                }
                return refuse('closed', 'MCP server connection is closed')
            }
            return response
        }
        const discard = (response: Response) => {
            const body = response.body
            if (body) {
                detach('Cancelling a rejected MCP response', () => body.cancel())
            }
        }

        let response = await attempt(token)
        if (response.status === 401 && source !== null && token !== null) {
            const rejected = token
            let next: BearerOutcome | null
            try {
                next = await untilClosed(source.renew(rejected, closeController.signal))
            } catch {
                next = { fail: 'auth-required' }
            }
            if (closed || next === null) {
                discard(response)
                return refuse('closed', 'MCP server connection is closed')
            }
            if ('token' in next && next.token !== rejected) {
                discard(response)
                token = next.token
                response = await attempt(token)
            } else {
                record('fail' in next ? next.fail : 'auth-required')
                return response
            }
        }
        if (response.status === 401) {
            record('auth-required')
        } else if (source !== null && token !== null && !closed) {
            source.markProven(token)
        }
        return response
    }
    return {
        send,
        closedSignal: closeController.signal,
        get closed() {
            return closed
        },
        lastFailure: () => failure,
        close() {
            if (closed) {
                return
            }
            closed = true
            bearer = null
            closeController.abort()
            for (const slot of slots) {
                slot.value = ''
            }
            slots = []
            for (const dispose of links) {
                dispose()
            }
            links.clear()
        },
    }
}

export const OAUTH_EGRESS_MAX_BYTES = 64 * 1024
export const OAUTH_EGRESS_TIMEOUT_MS = 30_000

export type OAuthEgressErrorKind =
    | 'app-only' | 'origin-refused' | 'oversize' | 'timeout' | 'aborted' | 'redirect-refused' | 'blocked-private' | 'network'

/** A request the OAuth egress refused or could not complete. The message never carries a body or a header. */
export class OAuthEgressError extends Error {
    readonly kind: OAuthEgressErrorKind

    constructor(kind: OAuthEgressErrorKind, message: string) {
        super(message)
        this.name = 'OAuthEgressError'
        this.kind = kind
    }
}

export type OAuthEgressRequest = {
    method: 'GET' | 'POST'
    form?: Record<string, string>
    json?: unknown
    /** Defaults to `application/json`. */
    accept?: string
    /** The only credential the egress sends: an `Authorization: Basic` header built here. */
    basic?: { id: string, secret: string }
}

export type OAuthEgressRule = {
    allowed: (origin: string) => boolean
    signal: AbortSignal
}

export type OAuthEgressResult = {
    status: number
    contentType: string | null
    wwwAuthenticate: string | null
    text: string
}

export interface OAuthEgress {
    request(url: string, init: OAuthEgressRequest, rule: OAuthEgressRule): Promise<OAuthEgressResult>
}

async function readBounded(response: Response): Promise<string> {
    const body = response.body
    if (body === null) {
        const text = await response.text()
        if (new TextEncoder().encode(text).length > OAUTH_EGRESS_MAX_BYTES) {
            throw new OAuthEgressError('oversize', 'OAuth response is too large')
        }
        return text
    }
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let total = 0
    let text = ''
    for (;;) {
        const { done, value } = await reader.read()
        if (done) {
            break
        }
        total += value.byteLength
        if (total > OAUTH_EGRESS_MAX_BYTES) {
            detach('Cancelling an oversize OAuth response', () => reader.cancel())
            throw new OAuthEgressError('oversize', 'OAuth response is too large')
        }
        text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
}

/**
 * The only network path of the OAuth code. It takes no slot and no bearer, builds its own headers, never logs the
 * request or the response, masks `Authorization` should anything log it, and refuses an origin the caller's rule
 * does not name. It runs in the app and on a Node page whose server offers the library route; elsewhere it refuses
 * `app-only` with nothing sent. In the app, private-network access follows the global toggle or this entry's consent for
 * the request origin; on a Node page the server's own private-address rule decides and neither is read.
 */
export function createOAuthEgress(entryId: string, seams: TransportSeams = {}): OAuthEgress {
    return {
        async request(url, init, rule) {
            const tauri = seams.isTauri ?? platformIsTauri
            if (!tauri && !(await nodeLibraryAvailable())) {
                throw new OAuthEgressError('app-only', 'OAuth works only in the app or on a page whose server offers the library route')
            }
            let parsed: URL
            try {
                parsed = new URL(url)
            } catch {
                throw new OAuthEgressError('origin-refused', 'OAuth request refused: invalid address')
            }
            if (
                (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
                || parsed.username !== '' || parsed.password !== ''
                || !rule.allowed(parsed.origin)
            ) {
                throw new OAuthEgressError('origin-refused', 'OAuth request refused: address is not allowed')
            }

            const headers: Record<string, string> = { Accept: init.accept ?? 'application/json' }
            let body: string | undefined
            if (init.method === 'POST') {
                if (init.form !== undefined) {
                    body = new URLSearchParams(init.form).toString()
                    headers['Content-Type'] = 'application/x-www-form-urlencoded'
                } else if (init.json !== undefined) {
                    body = JSON.stringify(init.json)
                    headers['Content-Type'] = 'application/json'
                }
            }
            if (init.basic !== undefined) {
                headers['Authorization'] = `Basic ${basicCredentials(init.basic.id, init.basic.secret)}`
            }

            // On a Node page the server's own rule decides private destinations; the page toggle and consent are never read.
            let allowPrivate = false
            if (tauri) {
                try {
                    allowPrivate = (await getAllowPrivate()) || await hasServerLanConsent(entryId, parsed.href)
                } catch {
                    allowPrivate = false
                }
            }

            const timeout = new AbortController()
            let timedOut = false
            const timer = setTimeout(() => {
                timedOut = true
                timeout.abort()
            }, OAUTH_EGRESS_TIMEOUT_MS)
            const link = linkedAbort(rule.signal, timeout.signal)
            const arg: Parameters<typeof libraryNativeFetch>[1] = {
                method: init.method,
                headers,
                signal: link.signal,
            }
            if (body !== undefined) {
                arg.body = body
            }
            try {
                const response = await (seams.fetch ?? libraryNativeFetch)(
                    parsed.href,
                    arg,
                    { allowPrivate, redactHeaders: ['Authorization'], log: false },
                )
                const text = await readBounded(response)
                return {
                    status: response.status,
                    contentType: response.headers.get('content-type'),
                    wwwAuthenticate: response.headers.get('www-authenticate'),
                    text,
                }
            } catch (error) {
                if (error instanceof OAuthEgressError) {
                    throw error
                }
                if (timedOut) {
                    throw new OAuthEgressError('timeout', 'OAuth request timed out')
                }
                if (rule.signal.aborted) {
                    throw new OAuthEgressError('aborted', 'OAuth request was cancelled')
                }
                if (error instanceof NativeDestinationError) {
                    throw new OAuthEgressError(error.kind, 'OAuth request refused by the network rules')
                }
                throw new OAuthEgressError('network', 'OAuth request failed')
            } finally {
                clearTimeout(timer)
                link.dispose()
            }
        },
    }
}
