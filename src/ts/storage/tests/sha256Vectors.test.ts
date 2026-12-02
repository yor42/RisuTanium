/**
 * The SHA-256 vectors that the Rust native asset fill reads too (`native_asset.rs`, `sha256Vectors.json`). An asset's
 * key is `assets/<sha256 hex>.<ext>`, so the digest the native fill answers must equal the digest the page route
 * computes over the same bytes, or one file would be stored under two keys. Each vector's expected hex is checked here
 * against node:crypto, the page's own `Sha256` and `crypto.subtle`; the Rust test checks its hasher against the same
 * expected hex and generates the seeded bytes by the same rule.
 */
import { createHash } from 'node:crypto'
import { describe, test, expect } from 'vitest'
import doc from './sha256Vectors.json'
import { Sha256 } from '../../assetHash'

interface Vector {
    name: string
    ascii?: string
    seed?: number
    length?: number
    sha256: string
}

/** The xorshift32 rule the JSON's `rule` field states; the Rust test implements the same rule. */
function seeded(seed: number, length: number): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length)
    let s = seed >>> 0
    for (let i = 0; i < length; i++) {
        if (i % 4 === 0) {
            s = (s ^ (s << 13)) >>> 0
            s = (s ^ (s >>> 17)) >>> 0
            s = (s ^ (s << 5)) >>> 0
        }
        out[i] = (s >>> (8 * (i % 4))) & 0xff
    }
    return out
}

function bytesOf(vector: Vector): Uint8Array<ArrayBuffer> {
    if (vector.ascii !== undefined) {
        return new TextEncoder().encode(vector.ascii)
    }
    return seeded(vector.seed!, vector.length!)
}

function hex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const vectors = (doc as { vectors: Vector[] }).vectors

describe('sha256Vectors.json', () => {
    test('holds the vectors the Rust test expects, with valid digests', () => {
        expect(vectors.map((vector) => vector.name)).toEqual([
            'empty', 'abc', '1 MiB', '4 MiB - 1', '4 MiB', '4 MiB + 1', '3 MiB + 5', '9 MiB',
        ])
        for (const vector of vectors) {
            expect(vector.sha256).toMatch(/^[0-9a-f]{64}$/)
            expect(bytesOf(vector).length).toBe(vector.ascii?.length ?? vector.length)
        }
        // The two text vectors are the FIPS 180-2 examples, so the table does not merely agree with itself.
        expect(vectors[0].sha256).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
        expect(vectors[1].sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    })

    test.each(vectors.map((vector) => [vector.name, vector] as const))('%s: node:crypto, Sha256 and subtle agree', async (_name, vector) => {
        const bytes = bytesOf(vector)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(vector.sha256)
        expect(new Sha256().update(bytes).digestHex()).toBe(vector.sha256)
        expect(hex(await crypto.subtle.digest('SHA-256', bytes))).toBe(vector.sha256)
    })
})
