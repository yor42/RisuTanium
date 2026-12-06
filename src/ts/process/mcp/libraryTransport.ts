/**
 * The send path of a workspace-server client. It is the `send` option of `MCPClient`, so every request the
 * client makes passes through here: the client never holds a slot value, the transport attaches slot headers
 * itself, pins every URL to one origin, and owns the abort controllers of its requests. `close()` is terminal.
 *
 * The private-network and redirect rules are enforced by the native side only; this module refuses to send
 * outside the app because nothing else would enforce them there.
 */
import { libraryNativeFetch, NativeDestinationError } from "../../network/untrustedFetch"
import { isTauri as platformIsTauri } from "../../platform"
import { detach, linkedAbort } from "../abortRace"

export type LibrarySendInit = {
    method: 'GET' | 'POST'
    headers?: Record<string, string>
    body?: string
    signal?: AbortSignal
}

export type LibrarySend = (url: string, init: LibrarySendInit) => Promise<Response>

export type TransportFailure = 'closed' | 'origin-refused' | 'redirect-refused' | 'blocked-private' | 'auth-required' | 'network'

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
    const hasSecret = slots.length > 0
    const redactHeaders: string[] = []
    for (const slot of slots) {
        if (slot.use === 'bearer') {
            redactHeaders.push('Authorization')
        } else if (slot.header) {
            redactHeaders.push(slot.header)
        }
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

    const send: LibrarySend = async (url, init) => {
        if (closed) {
            return refuse('closed', 'MCP server connection is closed')
        }
        if (!(seams.isTauri ?? platformIsTauri)) {
            return refuse('network', 'Workspace servers work only in the app')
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

        let allowPrivate = false
        try {
            allowPrivate = await spec.allowPrivate()
        } catch {
            allowPrivate = false
        }
        if (closed) {
            return refuse('closed', 'MCP server connection is closed')
        }

        const link = linkedAbort(init.signal, closeController.signal)
        links.add(link.dispose)
        const arg: Parameters<typeof libraryNativeFetch>[1] = {
            method: init.method,
            headers,
            signal: link.signal,
        }
        if (init.method === 'POST') {
            arg.body = init.body ?? ''
        }
        const policy: Parameters<typeof libraryNativeFetch>[2] = hasSecret
            ? { allowPrivate, redactHeaders }
            : { allowPrivate }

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
        if (response.status === 401) {
            record('auth-required')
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
