import { nobleAead } from './aead'

/**
 * The AES-GCM worker of `aeadClient.ts`: runs one noble seal or open per message, off the main thread, on the exact
 * copies the page posted. It keeps no state between jobs: the key and the data are zeroed on every exit the worker
 * itself runs. It imports only `aead.ts`, which stays a leaf, so the worker carries nothing else. Every outcome either
 * replies or raises an uncaught error that reaches the page's `onerror`; no console output, and no key or data byte,
 * and no library message, ever appears in a reply.
 */

/** A job: the key, nonce, data and associated data as exact-length copies, and the id its reply is matched by. */
export interface AeadRequest {
    id: number
    op: 'seal' | 'open'
    key: Uint8Array
    nonce: Uint8Array
    /** The plaintext for a seal, the ciphertext followed by the tag for an open. */
    data: Uint8Array
    aad: Uint8Array
}

/** `auth` is the one reply that carries a verdict: an open's tag did not match. */
export type AeadReply = { id: number, out: Uint8Array } | { id: number, auth: true } | { id: number, error: string }

const KEY_LENGTH = 32
const NONCE_LENGTH = 12
export const AEAD_MALFORMED = 'malformed AEAD message'
export const AEAD_FAILED = 'the AEAD job failed'
export const AEAD_NOT_SENT = 'the AEAD reply could not be sent'

function isAeadRequest(data: unknown): data is AeadRequest {
    if (typeof data !== 'object' || data === null) {
        return false
    }
    const candidate = data as { id?: unknown, op?: unknown, key?: unknown, nonce?: unknown, data?: unknown, aad?: unknown }
    return typeof candidate.id === 'number' && Number.isSafeInteger(candidate.id) && candidate.id >= 0
        && (candidate.op === 'seal' || candidate.op === 'open')
        && candidate.key instanceof Uint8Array && candidate.key.length === KEY_LENGTH
        && candidate.nonce instanceof Uint8Array && candidate.nonce.length === NONCE_LENGTH
        && candidate.data instanceof Uint8Array && candidate.aad instanceof Uint8Array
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

/** Zeroes each byte array a message carries, whatever else it holds; reading a field never throws out of here. */
function wipeFields(data: unknown): void {
    if (typeof data !== 'object' || data === null) {
        return
    }
    for (const field of ['key', 'nonce', 'data', 'aad'] as const) {
        try {
            const value = (data as Record<string, unknown>)[field]
            if (value instanceof Uint8Array) {
                value.fill(0)
            }
        } catch {
            // A getter that throws leaves that field untouched.
        }
    }
}

/**
 * The reply to one message: the output under the message's id, a tag verdict, or the id and a fixed text. It never
 * rejects. The worker's copies of the key and the data are zeroed on every exit; noble's own errors are never echoed.
 * noble returns an array over a buffer of exactly its bytes, so a transfer of `out.buffer` moves the output alone.
 */
export async function handleAeadMessage(data: unknown): Promise<AeadReply> {
    try {
        if (!isAeadRequest(data)) {
            wipeFields(data)
            return { id: idOf(data), error: AEAD_MALFORMED }
        }
        const { id, op, key, nonce, data: payload, aad } = data
        try {
            const backend = nobleAead()
            if (op === 'seal') {
                return { id, out: await backend.seal(key, nonce, payload, aad) }
            }
            const opened = await backend.open(key, nonce, payload, aad)
            return opened === null ? { id, auth: true } : { id, out: opened }
        } catch {
            return { id, error: AEAD_FAILED }
        } finally {
            key.fill(0)
            payload.fill(0)
        }
    } catch {
        // Only validating a hostile message reaches here: a job's own failures are answered inside.
        wipeFields(data)
        return { id: idOf(data), error: AEAD_MALFORMED }
    }
}

/** The transfer list of a reply: the output's buffer, so no copy stays in the worker; empty for a reply without one. */
export function aeadReplyTransfer(reply: AeadReply): ArrayBuffer[] {
    return 'out' in reply ? [reply.out.buffer as ArrayBuffer] : []
}

/** What the wiring needs of a worker global scope; the real `self` fits. */
export interface AeadWorkerScope {
    postMessage(message: AeadReply, options?: StructuredSerializeOptions): void
    onmessage: ((event: MessageEvent<unknown>) => void) | null
}

/** Re-raises a failure as an uncaught exception in a task, so the owner's `onerror` fires. */
function raiseUncaught(error: unknown): void {
    setTimeout(() => {
        throw error
    }, 0)
}

async function answer(scope: AeadWorkerScope, data: unknown): Promise<void> {
    const reply = await handleAeadMessage(data)
    try {
        if ('out' in reply) {
            scope.postMessage(reply, { transfer: aeadReplyTransfer(reply) })
        } else {
            scope.postMessage(reply)
        }
    } catch (error) {
        if ('out' in reply) {
            reply.out.fill(0)
        }
        try {
            scope.postMessage({ id: reply.id, error: AEAD_NOT_SENT })
        } catch {
            raiseUncaught(error)
        }
    }
}

/** Answers each message of `scope` with the reply, transferring the output so no copy stays in the worker. */
export function wireAeadWorker(scope: AeadWorkerScope): void {
    scope.onmessage = (event) => {
        void answer(scope, event.data)
    }
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    wireAeadWorker(self)
}
