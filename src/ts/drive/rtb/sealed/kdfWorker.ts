import { deriveKek } from './kdf'

/**
 * The key-derivation worker of `kdfClient.ts`: runs `deriveKek` off the main thread with the parameters exactly as
 * received, so the key is the one the main-thread call gives. It imports only the KDF, so it carries nothing else.
 * Every outcome either replies or raises an uncaught error that reaches the page's `onerror`; no console output, and
 * no password, salt or key byte ever appears in an error text.
 */

/** A job: the password and salt as exact-length copies, the Argon2id parameters, and the id its reply is matched by. */
export interface KdfRequest {
    id: number
    password: Uint8Array
    salt: Uint8Array
    m: number
    t: number
    p: number
}

export type KdfReply = { id: number, kek: Uint8Array } | { id: number, error: string }

const KEK_LENGTH = 32
const MALFORMED = 'malformed key derivation message'
const FAILED = 'the key derivation failed'
const NOT_SENT = 'the key derivation reply could not be sent'

function isKdfRequest(data: unknown): data is KdfRequest {
    if (typeof data !== 'object' || data === null) {
        return false
    }
    const candidate = data as { id?: unknown, password?: unknown, salt?: unknown, m?: unknown, t?: unknown, p?: unknown }
    return typeof candidate.id === 'number' && Number.isInteger(candidate.id)
        && candidate.password instanceof Uint8Array && candidate.salt instanceof Uint8Array
        && Number.isSafeInteger(candidate.m) && Number.isSafeInteger(candidate.t) && Number.isSafeInteger(candidate.p)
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

/**
 * The key as an array that owns a buffer of exactly its own bytes, so a transfer moves the key and nothing else. Any
 * other array is copied and the original zeroed.
 */
function ownedExact(kek: Uint8Array): Uint8Array {
    if (kek.buffer instanceof ArrayBuffer && kek.byteOffset === 0 && kek.byteLength === kek.buffer.byteLength) {
        return kek
    }
    const copy = new Uint8Array(kek.byteLength)
    copy.set(kek)
    kek.fill(0)
    return copy
}

/**
 * The reply to one message: the key under the message's id, or the id and the reason it could not be derived. It never
 * rejects. The worker's copy of the password is zeroed on every exit.
 */
export async function handleKdfMessage(data: unknown): Promise<KdfReply> {
    try {
        if (!isKdfRequest(data)) {
            return { id: idOf(data), error: MALFORMED }
        }
        const { id, password, salt, m, t, p } = data
        try {
            const kek = ownedExact(await deriveKek(password, salt, { m, t, p }))
            if (kek.length !== KEK_LENGTH) {
                kek.fill(0)
                return { id, error: FAILED }
            }
            return { id, kek }
        } catch (error) {
            return { id, error: error instanceof Error && error.message !== '' ? error.message : FAILED }
        } finally {
            password.fill(0)
        }
    } catch {
        return { id: idOf(data), error: FAILED }
    }
}

/** What the wiring needs of a worker global scope; the real `self` fits. */
export interface KdfWorkerScope {
    postMessage(message: KdfReply, options?: StructuredSerializeOptions): void
    onmessage: ((event: MessageEvent<unknown>) => void) | null
}

/** Re-raises a failure as an uncaught exception in a task, so the owner's `onerror` fires. */
function raiseUncaught(error: unknown): void {
    setTimeout(() => {
        throw error
    }, 0)
}

async function answer(scope: KdfWorkerScope, data: unknown): Promise<void> {
    const reply = await handleKdfMessage(data)
    try {
        if ('kek' in reply) {
            scope.postMessage(reply, { transfer: [reply.kek.buffer as ArrayBuffer] })
        } else {
            scope.postMessage(reply)
        }
    } catch (error) {
        if ('kek' in reply) {
            reply.kek.fill(0)
        }
        try {
            scope.postMessage({ id: reply.id, error: NOT_SENT })
        } catch {
            raiseUncaught(error)
        }
    }
}

/** Answers each message of `scope` with the reply, transferring the key so no copy stays in the worker. */
export function wireKdfWorker(scope: KdfWorkerScope): void {
    scope.onmessage = (event) => {
        void answer(scope, event.data)
    }
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    wireKdfWorker(self)
}
