import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { encodeCanonicalJson } from '../../storage/store2/format/canonicalJson'
import { DOMAIN_OID, id32FromText, id32ToText, oidOf } from './objectIds'

/**
 * The buckets of the sync folder (#410 S3): the asset and inlay listings of a snapshot, split into 256 and 64 sealed
 * tree objects so one changed asset rewrites one small bucket and the root names every bucket by oid. A bucket body is
 * canonical JSON `[[key, oid, size], ...]` sorted by the UTF-8 bytes of the key, the oid in its 52-character text form.
 * An empty bucket is still an object (`[]`), so the root always carries every slot.
 *
 * The bucket of a key is a function of the key alone: SHA-256 of its UTF-8 bytes, first byte (assets) or first byte
 * masked to 6 bits (inlays). Two devices holding the same items build the same buckets.
 */

/** The kind byte of an asset object in the pack envelope. */
export const KIND_ASSET = 3
/** The kind byte of a bucket object. */
export const KIND_BUCKET = 6

export const ASSET_BUCKET_COUNT = 256
export const INLAY_BUCKET_COUNT = 64

export type BucketSet = 'assets' | 'inlays'

/** One listed item: the key it is stored under, the oid of its sealed bytes and its size in bytes. */
export interface BucketItem {
    key: string
    oid: Uint8Array
    size: number
}

export interface Bucket {
    index: number
    /** The canonical bytes sealed as the bucket object. */
    body: Uint8Array
    oid: Uint8Array
}

const ENCODER = new TextEncoder()
const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const HASH_NAMED = /^(?:assets\/)?([0-9a-fA-F]{64})\.[A-Za-z0-9]+$/

export function assetBucketOf(key: string): number {
    return sha256(ENCODER.encode(key))[0]
}

export function inlayBucketOf(id: string): number {
    return sha256(ENCODER.encode(id))[0] & (INLAY_BUCKET_COUNT - 1)
}

export function bucketCount(set: BucketSet): number {
    return set === 'assets' ? ASSET_BUCKET_COUNT : INLAY_BUCKET_COUNT
}

function bucketOf(set: BucketSet, key: string): number {
    return set === 'assets' ? assetBucketOf(key) : inlayBucketOf(key)
}

/**
 * The oid a hash-named asset has by its name alone: the name is the SHA-256 of the bytes, so the oid never needs a read.
 * It equals `oidOf(kId, KIND_ASSET, bytes)` when the bytes are what the name says, and it stays the same when they are
 * not, which keeps a corrupted asset from changing the local state every run. Null for a key that is not hash-named.
 */
export function assetOidFromName(kId: Uint8Array, key: string): Uint8Array | null {
    const found = HASH_NAMED.exec(key)
    if (found === null) {
        return null
    }
    const input = new Uint8Array(2 + 32)
    input[0] = DOMAIN_OID
    input[1] = KIND_ASSET
    for (let i = 0; i < 32; i++) {
        input[2 + i] = parseInt(found[1].slice(2 * i, 2 * i + 2), 16)
    }
    return hmac(sha256, kId, input)
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
    const common = Math.min(a.length, b.length)
    for (let i = 0; i < common; i++) {
        if (a[i] !== b[i]) {
            return a[i] - b[i]
        }
    }
    return a.length - b.length
}

function rowsOf(items: readonly BucketItem[]): unknown[] {
    return items.map(item => [item.key, id32ToText(item.oid), item.size])
}

/** Every bucket of the set, in index order. Throws on a repeated key. */
export function buildBuckets(kId: Uint8Array, set: BucketSet, items: readonly BucketItem[]): Bucket[] {
    const grouped: { key: Uint8Array, item: BucketItem }[][] = Array.from({ length: bucketCount(set) }, () => [])
    for (const item of items) {
        if (item.oid.length !== 32) {
            throw new RangeError('A bucket oid is 32 bytes')
        }
        if (!Number.isSafeInteger(item.size) || item.size < 0) {
            throw new RangeError('A bucket size is a non-negative integer')
        }
        grouped[bucketOf(set, item.key)].push({ key: ENCODER.encode(item.key), item })
    }
    return grouped.map((row, index) => {
        row.sort((a, b) => compareBytes(a.key, b.key))
        for (let i = 1; i < row.length; i++) {
            if (compareBytes(row[i - 1].key, row[i].key) === 0) {
                throw new RangeError(`The key ${row[i].item.key} is listed twice`)
            }
        }
        const body = encodeCanonicalJson(rowsOf(row.map(entry => entry.item)))
        return { index, body, oid: oidOf(kId, KIND_BUCKET, body) }
    })
}

/** The oids of the buckets in index order: the root's `assets` or `inlays` array. */
export function bucketOids(buckets: readonly Bucket[]): Uint8Array[] {
    return buckets.map(bucket => bucket.oid)
}

/**
 * A bucket body read back, or null when it is not exactly what `buildBuckets` writes for bucket `index` of `set`: the
 * canonical bytes, strictly ascending keys, canonical oid text and every key in its own bucket.
 */
export function parseBucketBody(set: BucketSet, index: number, bytes: Uint8Array): BucketItem[] | null {
    let parsed: unknown
    try {
        parsed = JSON.parse(DECODER.decode(bytes))
    } catch {
        return null
    }
    if (!Array.isArray(parsed)) {
        return null
    }
    const items: BucketItem[] = []
    let previous: Uint8Array | null = null
    for (const row of parsed as unknown[]) {
        if (!Array.isArray(row) || row.length !== 3) {
            return null
        }
        const [key, oidText, size] = row as unknown[]
        if (typeof key !== 'string' || typeof oidText !== 'string' || typeof size !== 'number') {
            return null
        }
        const oid = id32FromText(oidText)
        const keyBytes = ENCODER.encode(key)
        if (oid === null || !Number.isSafeInteger(size) || size < 0 || bucketOf(set, key) !== index) {
            return null
        }
        if (previous !== null && compareBytes(previous, keyBytes) >= 0) {
            return null
        }
        previous = keyBytes
        items.push({ key, oid, size })
    }
    return compareBytes(encodeCanonicalJson(rowsOf(items)), bytes) === 0 ? items : null
}
