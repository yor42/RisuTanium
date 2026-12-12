// @vitest-environment node
/**
 * The SHA-256 worker handler against `node:crypto` and the owned core, and the import graph of the worker bundles.
 * Synthetic data; the handler runs in the test thread, so nothing here proves browser worker behaviour.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'
import { HASH_PIECE_BYTES, Sha256 } from './sha256Core'
import { handleSha256Message, SHA256_MALFORMED, wireSha256Worker, type Sha256Reply } from './sha256Worker'

function reference(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

/** A deterministic byte stream: the same seed gives the same bytes. */
function randomBytes(length: number, seed: number): Uint8Array {
    const out = new Uint8Array(length)
    let state = seed >>> 0 || 1
    for (let i = 0; i < length; i++) {
        state ^= state << 13
        state >>>= 0
        state ^= state >>> 17
        state ^= state << 5
        state >>>= 0
        out[i] = state & 0xff
    }
    return out
}

function ownedHex(bytes: Uint8Array): string {
    return new Sha256().update(bytes).digestHex()
}

const SIZES = [0, 1, 55, 56, 63, 64, 65, 64 * 1024 - 1, 64 * 1024, 2 * HASH_PIECE_BYTES + 123, 9 * 1024 * 1024]

describe('handleSha256Message', () => {
    test.each(SIZES)('guard: a job of %i bytes gets the node:crypto and owned-core digest under its id', (length) => {
        const bytes = randomBytes(length, length + 3)

        const reply = handleSha256Message({ id: 7, bytes })

        expect(reply).toEqual({ id: 7, hex: reference(bytes) })
        expect((reply as { hex: string }).hex).toBe(ownedHex(bytes))
    })

    test('guard: the empty message and "abc" give the published values', () => {
        expect(handleSha256Message({ id: 0, bytes: new Uint8Array(0) }))
            .toEqual({ id: 0, hex: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' })
        expect(handleSha256Message({ id: 1, bytes: new TextEncoder().encode('abc') }))
            .toEqual({ id: 1, hex: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' })
    })

    test('new behaviour: a malformed message gets the fixed error and its id when it has one, and nothing throws', () => {
        const hostile = { get id(): number { throw new Error('boom') }, bytes: new Uint8Array(1) }
        const cases: [unknown, number][] = [
            [null, -1],
            [undefined, -1],
            ['text', -1],
            [{ id: 3 }, 3],
            [{ id: 4, bytes: 'not bytes' }, 4],
            [{ id: 5, bytes: [1, 2, 3] }, 5],
            [{ id: -1, bytes: new Uint8Array(1) }, -1],
            [{ id: 1.5, bytes: new Uint8Array(1) }, 1.5],
            [{ bytes: new Uint8Array(1) }, -1],
            [hostile, -1],
        ]

        for (const [message, id] of cases) {
            const reply: Sha256Reply = handleSha256Message(message)

            expect(reply).toEqual({ id, error: SHA256_MALFORMED })
        }
    })
})

describe('wireSha256Worker', () => {
    test('new behaviour: each message is answered once with its reply, and a failed reply post is retried as an error reply', () => {
        const sent: Sha256Reply[] = []
        let failNext = false
        const scope = {
            onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
            postMessage(message: Sha256Reply): void {
                if (failNext) {
                    failNext = false
                    throw new Error('clone failed')
                }
                sent.push(message)
            },
        }
        wireSha256Worker(scope)

        scope.onmessage?.(new MessageEvent('message', { data: { id: 2, bytes: new TextEncoder().encode('abc') } }))
        failNext = true
        scope.onmessage?.(new MessageEvent('message', { data: { id: 3, bytes: new Uint8Array(0) } }))

        expect(sent).toEqual([
            { id: 2, hex: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
            { id: 3, error: 'the SHA-256 reply could not be sent' },
        ])
    })

    test('new behaviour: a reply that cannot be sent twice is raised as an uncaught error', () => {
        vi.useFakeTimers()
        try {
            const scope = {
                onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
                postMessage(): void {
                    throw new Error('closed')
                },
            }
            wireSha256Worker(scope)

            scope.onmessage?.(new MessageEvent('message', { data: { id: 1, bytes: new Uint8Array(0) } }))

            expect(() => vi.runAllTimers()).toThrow('closed')
        } finally {
            vi.useRealTimers()
        }
    })
})

function importsOf(file: string): string[] {
    const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8')
    const imports = [...source.matchAll(/^\s*import\s+(?:[^'"\n]*?\sfrom\s+)?'([^']+)'/gm)]
    const reExports = [...source.matchAll(/^\s*export\b[^'"\n]*?\sfrom\s+'([^']+)'/gm)]
    return [...imports, ...reExports].map((match) => match[1])
}

describe('worker bundle imports', () => {
    test('guard: the core is a leaf, the SHA-256 worker imports only the core, and the Studio hash worker does not reach assetHash', () => {
        expect(importsOf('./sha256Core.ts')).toEqual([])
        expect(importsOf('./sha256Worker.ts')).toEqual(['./sha256Core'])
        const studio = importsOf('./studio/assets/assetHash.worker.ts')
        expect(studio).toContain('../../sha256Core')
        expect(studio.some((path) => /assetHash$/.test(path))).toBe(false)
    })
})
