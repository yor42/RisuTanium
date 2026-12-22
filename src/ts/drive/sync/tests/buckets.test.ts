// @vitest-environment node
/**
 * The buckets of the sync folder (#410 S3a): which bucket a key falls in, the canonical sorted body, the empty buckets and
 * the name-derived oid of a hash-named asset. Labels: "guard" has no pre-fix base and is falsified by the scratch mutant
 * named beside it.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { describe, expect, test } from 'vitest'
import {
    ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT, KIND_ASSET, KIND_BUCKET, assetBucketOf, assetOidFromName, bucketOids, buildBuckets,
    inlayBucketOf, parseBucketBody, type BucketItem,
} from '../buckets'
import { id32ToText, oidOf } from '../objectIds'

const K_ID = new Uint8Array(32).map((_, i) => 50 + i)
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

function item(key: string, seed: number, size = 10): BucketItem {
    return { key, oid: new Uint8Array(32).fill(seed), size }
}

describe('which bucket a key falls in (guard; mutant: the inlay mask dropped, or the asset index taken from the last byte)', () => {
    test('assets use the first SHA-256 byte, inlays its low six bits', () => {
        for (const key of ['a', 'assets/x.png', 'ключ', '𝒳']) {
            const digest = sha256(new TextEncoder().encode(key))
            expect(assetBucketOf(key)).toBe(digest[0])
            expect(inlayBucketOf(key)).toBe(digest[0] & 63)
            expect(inlayBucketOf(key)).toBeLessThan(INLAY_BUCKET_COUNT)
        }
    })

    test('every bucket exists, empty ones included, and their oids differ from a non-empty one', () => {
        const none = buildBuckets(K_ID, 'assets', [])
        expect(none).toHaveLength(ASSET_BUCKET_COUNT)
        expect(buildBuckets(K_ID, 'inlays', [])).toHaveLength(INLAY_BUCKET_COUNT)
        expect(text(none[7].body)).toBe('[]')
        expect(none[7].oid).toEqual(oidOf(K_ID, KIND_BUCKET, new TextEncoder().encode('[]')))
        const one = buildBuckets(K_ID, 'assets', [item('k', 3)])
        const at = assetBucketOf('k')
        expect(hexOf(one[at].oid)).not.toBe(hexOf(none[at].oid))
        expect(one.filter((bucket, i) => i !== at).map(bucket => hexOf(bucket.oid))).toEqual(none.filter((_, i) => i !== at).map(bucket => hexOf(bucket.oid)))
    })
})

describe('the bucket body (guard; mutant: keys sorted as UTF-16 code units)', () => {
    test('rows are [key, oid text, size] sorted by the UTF-8 bytes of the key, not by UTF-16 units', () => {
        // U+FF5E is a single UTF-16 unit above the surrogate pair of U+1D4B3 but sorts below it as UTF-8.
        const highs = new Map<number, string>()
        const astrals = new Map<number, string>()
        let pair: [string, string] | null = null
        for (let i = 0; i < 5000 && pair === null; i++) {
            const high = `\uff5e${i}`
            const astral = `\u{1d4b3}${i}`
            highs.set(assetBucketOf(high), high)
            astrals.set(assetBucketOf(astral), astral)
            const inHigh = highs.get(assetBucketOf(astral))
            const inAstral = astrals.get(assetBucketOf(high))
            if (inHigh !== undefined) {
                pair = [inHigh, astral]
            } else if (inAstral !== undefined) {
                pair = [high, inAstral]
            }
        }
        expect(pair).not.toBeNull()
        const [high, astral] = pair as [string, string]
        expect(astral < high).toBe(true)
        const bucket = buildBuckets(K_ID, 'assets', [item(astral, 1), item(high, 2)])[assetBucketOf(high)]
        const rows = JSON.parse(text(bucket.body)) as [string, string, number][]
        expect(rows.map(row => row[0])).toEqual([high, astral])
    })
    test('the body does not depend on the order the items arrive in, and a repeated key is refused', () => {
        const items = ['x', 'y', 'z', 'w'].map((key, i) => item(key, i + 9, i))
        const one = buildBuckets(K_ID, 'assets', items)
        const two = buildBuckets(K_ID, 'assets', [...items].reverse())
        expect(bucketOids(one).map(hexOf)).toEqual(bucketOids(two).map(hexOf))
        expect(() => buildBuckets(K_ID, 'assets', [item('x', 1), item('x', 2)])).toThrow(RangeError)
    })

    test('a change of one item changes exactly its bucket', () => {
        const base = [item('p', 1), item('q', 2)]
        const changed = [item('p', 1), { ...item('q', 2), size: 11 }]
        const a = buildBuckets(K_ID, 'assets', base)
        const b = buildBuckets(K_ID, 'assets', changed)
        const differing = a.filter((bucket, i) => hexOf(bucket.oid) !== hexOf(b[i].oid)).map(bucket => bucket.index)
        expect(differing).toEqual([assetBucketOf('q')])
    })

    test('parseBucketBody returns the items of its own bucket and refuses anything else', () => {
        const items = [item('one', 1, 5), item('two', 2, 6), item('three', 3, 7)]
        for (const bucket of buildBuckets(K_ID, 'assets', items)) {
            const parsed = parseBucketBody('assets', bucket.index, bucket.body)
            expect(parsed).not.toBeNull()
            for (const row of parsed as BucketItem[]) {
                expect(id32ToText(row.oid)).toBe(id32ToText(items.find(found => found.key === row.key)?.oid as Uint8Array))
            }
        }
        const at = assetBucketOf('one')
        const body = buildBuckets(K_ID, 'assets', items)[at].body
        expect(parseBucketBody('assets', (at + 1) % 256, body)).toBeNull()
        expect(parseBucketBody('assets', at, new TextEncoder().encode(` ${text(body)}`))).toBeNull()
        expect(parseBucketBody('assets', at, new TextEncoder().encode('{}'))).toBeNull()
        expect(parseBucketBody('assets', at, new Uint8Array([0xff]))).toBeNull()
    })
})

describe('the name-derived oid of a hash-named asset (guard; mutant: the oid of the bytes is used)', () => {
    const bytes = new TextEncoder().encode('asset bytes')
    const name = hexOf(sha256(bytes))

    test('equals the oid of the bytes when they are what the name says', () => {
        expect(hexOf(assetOidFromName(K_ID, `assets/${name}.png`) as Uint8Array)).toBe(hexOf(oidOf(K_ID, KIND_ASSET, bytes)))
        expect(hexOf(assetOidFromName(K_ID, `${name}.png`) as Uint8Array)).toBe(hexOf(oidOf(K_ID, KIND_ASSET, bytes)))
    })

    test('stays the same for corrupted bytes, which hash to another oid', () => {
        const corrupted = new TextEncoder().encode('asset bytez')
        expect(hexOf(oidOf(K_ID, KIND_ASSET, corrupted))).not.toBe(hexOf(assetOidFromName(K_ID, `assets/${name}.png`) as Uint8Array))
    })

    test('a literal name has none', () => {
        expect(assetOidFromName(K_ID, 'assets/picture.png')).toBeNull()
        expect(assetOidFromName(K_ID, `assets/${name.slice(1)}.png`)).toBeNull()
        expect(assetOidFromName(K_ID, `assets/${name}`)).toBeNull()
    })
})
