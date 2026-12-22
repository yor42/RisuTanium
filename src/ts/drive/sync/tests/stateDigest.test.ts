// @vitest-environment node
/**
 * The state digest of the sync folder (#410 S3a): the layout, the side order, the sentinel and the part every input plays.
 * Labels: "guard" has no pre-fix base and is falsified by the scratch mutant named beside it (M30: the state omits the
 * side oids).
 */
import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { describe, expect, test } from 'vitest'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT } from '../buckets'
import { id32ToText } from '../objectIds'
import { stateDigest, stateText, type StateInput } from '../stateDigest'
import { unreadableSideOid } from '../syncSides'

const K_ID = new Uint8Array(32).map((_, i) => 3 * i + 1)
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const filled = (seed: number): Uint8Array => new Uint8Array(32).fill(seed)

function input(sides: [string, Uint8Array][] = []): StateInput {
    return {
        manifestOid: filled(1),
        assetBuckets: Array.from({ length: ASSET_BUCKET_COUNT }, (_, i) => filled(2 + (i % 5))),
        inlayBuckets: Array.from({ length: INLAY_BUCKET_COUNT }, (_, i) => filled(10 + (i % 3))),
        sides: new Map(sides),
    }
}

describe('the digest layout (guard; mutant: the domain byte dropped, or the id length written big-endian)', () => {
    test('equals HMAC(K_id, 0x04 || manifest || assets || inlays || sorted (u16le len, id, oid))', () => {
        const state = input([['side.zz', filled(30)], ['side.aa', filled(31)]])
        const parts: number[] = [4, ...state.manifestOid]
        for (const oid of [...state.assetBuckets, ...state.inlayBuckets]) {
            parts.push(...oid)
        }
        for (const [id, oid] of [['side.aa', filled(31)], ['side.zz', filled(30)]] as const) {
            parts.push(id.length, 0, ...new TextEncoder().encode(id), ...oid)
        }
        expect(hexOf(stateDigest(K_ID, state))).toBe(hexOf(hmac(sha256, K_ID, Uint8Array.from(parts))))
    })

    test('the text form is the 52-character oid text', () => {
        const digest = stateDigest(K_ID, input())
        expect(stateText(digest)).toBe(id32ToText(digest))
        expect(stateText(digest)).toHaveLength(52)
    })

    test('a wrong bucket count or a short oid is refused', () => {
        expect(() => stateDigest(K_ID, { ...input(), assetBuckets: [] })).toThrow(RangeError)
        expect(() => stateDigest(K_ID, { ...input(), inlayBuckets: input().inlayBuckets.slice(1) })).toThrow(RangeError)
        expect(() => stateDigest(K_ID, { ...input(), manifestOid: new Uint8Array(31) })).toThrow(RangeError)
        expect(() => stateDigest(K_ID, input([['side.iris', new Uint8Array(5)]]))).toThrow(RangeError)
    })
})

describe('what the digest covers (guard)', () => {
    test('a side-only change changes the state (M30)', () => {
        const a = stateDigest(K_ID, input([['side.iris', filled(40)]]))
        const b = stateDigest(K_ID, input([['side.iris', filled(41)]]))
        expect(hexOf(a)).not.toBe(hexOf(b))
    })

    test('the side order is by UTF-8 bytes of the id, whatever the insertion order', () => {
        const forward = input([['side.a', filled(1)], ['side.b', filled(2)], ['side.é', filled(3)]])
        const backward = input([['side.é', filled(3)], ['side.b', filled(2)], ['side.a', filled(1)]])
        expect(hexOf(stateDigest(K_ID, forward))).toBe(hexOf(stateDigest(K_ID, backward)))
    })

    test('an omitted side contributes nothing; the sentinel is a different state from both a value and an absence', () => {
        const absent = stateDigest(K_ID, input())
        const sentinel = stateDigest(K_ID, input([['side.iris', unreadableSideOid()]]))
        const valued = stateDigest(K_ID, input([['side.iris', filled(5)]]))
        expect(new Set([hexOf(absent), hexOf(sentinel), hexOf(valued)]).size).toBe(3)
        expect(Array.from(unreadableSideOid())).toEqual(new Array(32).fill(0))
    })

    test('the manifest, any asset bucket, any inlay bucket and the key each change the state', () => {
        const base = hexOf(stateDigest(K_ID, input()))
        expect(hexOf(stateDigest(K_ID, { ...input(), manifestOid: filled(77) }))).not.toBe(base)
        const assets: Uint8Array[] = input().assetBuckets.map(oid => oid.slice())
        assets[255] = filled(99)
        expect(hexOf(stateDigest(K_ID, { ...input(), assetBuckets: assets }))).not.toBe(base)
        const inlays: Uint8Array[] = input().inlayBuckets.map(oid => oid.slice())
        inlays[0] = filled(98)
        expect(hexOf(stateDigest(K_ID, { ...input(), inlayBuckets: inlays }))).not.toBe(base)
        expect(hexOf(stateDigest(new Uint8Array(32).fill(1), input()))).not.toBe(base)
    })
})
