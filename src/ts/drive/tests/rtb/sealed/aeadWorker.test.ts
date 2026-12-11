// @vitest-environment node
import { describe, expect, test, vi } from 'vitest'
import { nobleAead } from 'src/ts/drive/rtb/sealed/aead'
import {
    AEAD_FAILED,
    AEAD_MALFORMED,
    AEAD_NOT_SENT,
    handleAeadMessage,
    wireAeadWorker,
    type AeadReply,
    type AeadRequest,
    type AeadWorkerScope,
} from 'src/ts/drive/rtb/sealed/aeadWorker'
import { seededBytes } from './sealedReference'

// Every key, nonce and payload below is non-zero: a wipe check over zeros would pass without any wipe.
const KEY = seededBytes(32, 11)
const NONCE = seededBytes(12, 12)
const AAD = seededBytes(9, 13)
const PLAIN = seededBytes(300, 14)

function request(id: number, op: 'seal' | 'open', data: Uint8Array): AeadRequest {
    return { id, op, key: new Uint8Array(KEY), nonce: new Uint8Array(NONCE), data: new Uint8Array(data), aad: new Uint8Array(AAD) }
}

async function sealedPlain(): Promise<Uint8Array> {
    return await nobleAead().seal(new Uint8Array(KEY), NONCE, PLAIN, AAD)
}

function allZero(bytes: Uint8Array): boolean {
    return bytes.every((byte) => byte === 0)
}

describe('handleAeadMessage', () => {
    test('a seal and an open give noble\'s bytes under the request id, and the key and data are zeroed', async () => {
        const expectedSealed = await sealedPlain()

        const sealRequest = request(1, 'seal', PLAIN)
        const sealReply = await handleAeadMessage(sealRequest)
        expect(sealReply).toEqual({ id: 1, out: new Uint8Array(expectedSealed) })
        expect(allZero(sealRequest.key)).toBe(true)
        expect(allZero(sealRequest.data)).toBe(true)
        expect(sealRequest.data.length).toBe(PLAIN.length)

        const openRequest = request(2, 'open', expectedSealed)
        const openReply = await handleAeadMessage(openRequest)
        expect(openReply).toEqual({ id: 2, out: new Uint8Array(PLAIN) })
        expect(allZero(openRequest.key)).toBe(true)
        expect(allZero(openRequest.data)).toBe(true)
    })

    test('a tag mismatch is an auth verdict with no output, and the arrays are zeroed', async () => {
        const tampered = new Uint8Array(await sealedPlain())
        tampered[5] ^= 0x40
        const job = request(3, 'open', tampered)
        expect(await handleAeadMessage(job)).toEqual({ id: 3, auth: true })
        expect(allZero(job.key)).toBe(true)
        expect(allZero(job.data)).toBe(true)
    })

    test('an open that noble rejects for another reason replies the fixed text, never the library message', async () => {
        const job = request(4, 'open', seededBytes(15, 15))
        expect(await handleAeadMessage(job)).toEqual({ id: 4, error: AEAD_FAILED })
        expect(allZero(job.key)).toBe(true)
        expect(allZero(job.data)).toBe(true)
    })

    test('a malformed message replies the fixed text under its id and its byte arrays are zeroed', async () => {
        const rows: Array<[string, () => Record<string, unknown>]> = [
            ['an 11-byte nonce', () => ({ ...request(6, 'seal', PLAIN), nonce: seededBytes(11, 16) })],
            ['a 31-byte key', () => ({ ...request(6, 'seal', PLAIN), key: seededBytes(31, 17) })],
            ['an unknown op', () => ({ ...request(6, 'seal', PLAIN), op: 'x' })],
            ['a negative id', () => ({ ...request(6, 'seal', PLAIN), id: -2 })],
            ['a fractional id', () => ({ ...request(6, 'seal', PLAIN), id: 1.5 })],
            ['a plain-array payload', () => ({ ...request(6, 'seal', PLAIN), data: Array.from(PLAIN) })],
        ]
        for (const [name, make] of rows) {
            const message = make()
            const reply = await handleAeadMessage(message)
            const expectedId = message.id
            expect(reply, name).toEqual({ id: typeof expectedId === 'number' ? expectedId : -1, error: AEAD_MALFORMED })
            for (const field of ['key', 'nonce', 'data', 'aad']) {
                const value = message[field]
                if (value instanceof Uint8Array) {
                    expect(allZero(value), `${name}: ${field}`).toBe(true)
                }
            }
        }
        for (const bad of [null, undefined, 7, 'text', [1, 2]]) {
            const reply = await handleAeadMessage(bad)
            expect(reply).toEqual({ id: -1, error: AEAD_MALFORMED })
        }
    })

    test('a message whose getter throws still gets a reply and has the arrays it can reach zeroed', async () => {
        const key = new Uint8Array(KEY)
        const message = {
            key,
            get id(): number {
                throw new Error('hostile getter')
            },
        }
        expect(await handleAeadMessage(message)).toEqual({ id: -1, error: AEAD_MALFORMED })
        expect(allZero(key)).toBe(true)
    })

    test('the output owns a buffer of exactly its bytes, for a seal and an open (a guard on noble\'s output shape)', async () => {
        const expectedSealed = await sealedPlain()
        for (const job of [request(8, 'seal', PLAIN), request(9, 'open', expectedSealed)]) {
            const reply = await handleAeadMessage(job)
            if (!('out' in reply)) {
                throw new Error('expected an output')
            }
            expect(reply.out.byteOffset).toBe(0)
            expect(reply.out.byteLength).toBe(reply.out.buffer.byteLength)
        }
    })
})

interface Post {
    message: AeadReply
    options: StructuredSerializeOptions | undefined
}

/** A scope whose posts clone like a real worker post: the options' transfer list detaches the sent buffers. */
function recordingScope(failFirstPost: boolean): { scope: AeadWorkerScope, posts: Post[] } {
    const posts: Post[] = []
    let first = true
    const scope: AeadWorkerScope = {
        onmessage: null,
        postMessage(message, options) {
            posts.push({ message, options })
            if (failFirstPost && first) {
                first = false
                // A failed post throws before it transfers anything: the output stays attached.
                throw new Error('post refused')
            }
            first = false
            structuredClone(message, options)
        },
    }
    return { scope, posts }
}

async function deliver(scope: AeadWorkerScope, posts: Post[], data: unknown, expectedPosts: number): Promise<void> {
    scope.onmessage?.(new MessageEvent('message', { data }))
    await vi.waitFor(() => expect(posts.length).toBe(expectedPosts))
}

describe('wireAeadWorker', () => {
    test('a seal and an open post their output with that buffer as the only transfer, and the output is detached after', async () => {
        const { scope, posts } = recordingScope(false)
        wireAeadWorker(scope)
        const expectedSealed = await sealedPlain()

        await deliver(scope, posts, request(1, 'seal', PLAIN), 1)
        await deliver(scope, posts, request(2, 'open', expectedSealed), 2)

        for (const { message, options } of posts) {
            if (!('out' in message)) {
                throw new Error('expected an output reply')
            }
            expect(options?.transfer).toEqual([message.out.buffer])
            expect(message.out.byteLength).toBe(0)
        }
    })

    test('an auth reply and an error reply post with no transfer list', async () => {
        const { scope, posts } = recordingScope(false)
        wireAeadWorker(scope)
        const tampered = new Uint8Array(await sealedPlain())
        tampered[0] ^= 0x01

        await deliver(scope, posts, request(3, 'open', tampered), 1)
        await deliver(scope, posts, request(4, 'open', seededBytes(15, 15)), 2)

        expect(posts[0].message).toEqual({ id: 3, auth: true })
        expect(posts[0].options).toBeUndefined()
        expect(posts[1].message).toEqual({ id: 4, error: AEAD_FAILED })
        expect(posts[1].options).toBeUndefined()
    })

    test('a failed post zeroes the output the worker still holds and sends a fixed error instead', async () => {
        const { scope, posts } = recordingScope(true)
        wireAeadWorker(scope)

        await deliver(scope, posts, request(5, 'seal', PLAIN), 2)

        const refused = posts[0].message
        if (!('out' in refused)) {
            throw new Error('expected an output reply')
        }
        expect(refused.out.length).toBe(PLAIN.length + 16)
        expect(allZero(refused.out)).toBe(true)
        expect(posts[1].message).toEqual({ id: 5, error: AEAD_NOT_SENT })
    })
})
