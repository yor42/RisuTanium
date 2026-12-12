import { Sha256 } from './sha256Core'

/**
 * The SHA-256 worker of `sha256Client.ts`: hashes the one exact copy of a buffer that each message carries, off the
 * main thread, with the owned core. It keeps no state between messages and imports only `sha256Core.ts`, which stays
 * a leaf, so the worker carries nothing else. Every outcome either replies or raises an uncaught error that reaches
 * the page's `onerror`; no console output, and no library message, ever appears in a reply.
 */

/** A job: the bytes as an exact-length copy, and the id its reply is matched by. */
export interface Sha256Request {
    id: number
    bytes: Uint8Array
}

export type Sha256Reply = { id: number, hex: string } | { id: number, error: string }

export const SHA256_MALFORMED = 'malformed SHA-256 message'
export const SHA256_FAILED = 'the SHA-256 job failed'
export const SHA256_NOT_SENT = 'the SHA-256 reply could not be sent'

function isSha256Request(data: unknown): data is Sha256Request {
    if (typeof data !== 'object' || data === null) {
        return false
    }
    const candidate = data as { id?: unknown, bytes?: unknown }
    return typeof candidate.id === 'number' && Number.isSafeInteger(candidate.id) && candidate.id >= 0
        && candidate.bytes instanceof Uint8Array
}

/** The id of a message, or -1; reading it never throws. */
function idOf(data: unknown): number {
    try {
        if (typeof data === 'object' && data !== null) {
            const id = (data as { id?: unknown }).id
            if (typeof id === 'number') {
                return id
            }
        }
    } catch {
        // A getter that throws leaves the id unknown.
    }
    return -1
}

/** The reply to one message: the digest under the message's id, or the id and a fixed text. It never throws. */
export function handleSha256Message(data: unknown): Sha256Reply {
    try {
        if (!isSha256Request(data)) {
            return { id: idOf(data), error: SHA256_MALFORMED }
        }
        const { id, bytes } = data
        try {
            return { id, hex: new Sha256().update(bytes).digestHex() }
        } catch {
            return { id, error: SHA256_FAILED }
        }
    } catch {
        // Only validating a hostile message reaches here: a job's own failure is answered inside.
        return { id: idOf(data), error: SHA256_MALFORMED }
    }
}

/** What the wiring needs of a worker global scope; the real `self` fits. */
export interface Sha256WorkerScope {
    postMessage(message: Sha256Reply): void
    onmessage: ((event: MessageEvent<unknown>) => void) | null
}

/** Re-raises a failure as an uncaught exception in a task, so the owner's `onerror` fires. */
function raiseUncaught(error: unknown): void {
    setTimeout(() => {
        throw error
    }, 0)
}

function answer(scope: Sha256WorkerScope, data: unknown): void {
    const reply = handleSha256Message(data)
    try {
        scope.postMessage(reply)
    } catch (error) {
        try {
            scope.postMessage({ id: reply.id, error: SHA256_NOT_SENT })
        } catch {
            raiseUncaught(error)
        }
    }
}

/** Answers each message of `scope` with its reply. */
export function wireSha256Worker(scope: Sha256WorkerScope): void {
    scope.onmessage = (event) => {
        answer(scope, event.data)
    }
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    wireSha256Worker(self)
}
