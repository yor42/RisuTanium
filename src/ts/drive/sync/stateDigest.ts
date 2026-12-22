import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT } from './buckets'
import { DOMAIN_STATE, ID32_LEN, id32ToText } from './objectIds'

/**
 * The state digest of the sync folder (#410 S3): `HMAC-SHA256(K_id, 0x04 || manifestOid || 256 asset bucket oids || 64
 * inlay bucket oids || for each synced side, ids sorted by UTF-8 bytes: u16le idLen || utf8 id || oid-or-sentinel)`.
 * A side that is omitted contributes no entry at all; the sentinel stands only for a side that is permanently unreadable.
 * The root's `state` and the device's `base.state` are this digest in its 52-character text form.
 */

export interface StateInput {
    manifestOid: Uint8Array
    /** The 256 asset bucket oids in index order. */
    assetBuckets: readonly Uint8Array[]
    /** The 64 inlay bucket oids in index order. */
    inlayBuckets: readonly Uint8Array[]
    /** Side id to its oid, or to the sentinel. */
    sides: ReadonlyMap<string, Uint8Array>
}

const ENCODER = new TextEncoder()

function compareBytes(a: Uint8Array, b: Uint8Array): number {
    const common = Math.min(a.length, b.length)
    for (let i = 0; i < common; i++) {
        if (a[i] !== b[i]) {
            return a[i] - b[i]
        }
    }
    return a.length - b.length
}

function checked(oid: Uint8Array, what: string): Uint8Array {
    if (oid.length !== ID32_LEN) {
        throw new RangeError(`${what} is 32 bytes`)
    }
    return oid
}

export function stateDigest(kId: Uint8Array, input: StateInput): Uint8Array {
    if (input.assetBuckets.length !== ASSET_BUCKET_COUNT || input.inlayBuckets.length !== INLAY_BUCKET_COUNT) {
        throw new RangeError('A state covers every asset and inlay bucket')
    }
    const sides = [...input.sides].map(([id, oid]) => ({ id: ENCODER.encode(id), oid: checked(oid, 'A side oid') }))
    sides.sort((a, b) => compareBytes(a.id, b.id))
    let total = 1 + ID32_LEN * (1 + ASSET_BUCKET_COUNT + INLAY_BUCKET_COUNT)
    for (const side of sides) {
        if (side.id.length > 0xffff) {
            throw new RangeError('A side id is at most 65535 bytes')
        }
        total += 2 + side.id.length + ID32_LEN
    }
    const message = new Uint8Array(total)
    let at = 0
    message[at++] = DOMAIN_STATE
    for (const oid of [input.manifestOid, ...input.assetBuckets, ...input.inlayBuckets]) {
        message.set(checked(oid, 'An oid'), at)
        at += ID32_LEN
    }
    const view = new DataView(message.buffer)
    for (const side of sides) {
        view.setUint16(at, side.id.length, true)
        at += 2
        message.set(side.id, at)
        at += side.id.length
        message.set(side.oid, at)
        at += ID32_LEN
    }
    return hmac(sha256, kId, message)
}

/** The text form the root's `state` and the base record carry. */
export function stateText(digest: Uint8Array): string {
    return id32ToText(digest)
}
