import { hmac } from '@noble/hashes/hmac.js'
import { sha256 } from '@noble/hashes/sha2.js'

/**
 * Object ids of the sync folder (#410), the page's mirror of `ids.rs`: an object id is
 * `HMAC-SHA256(K_id, domain || ...)`, and its text form is 52 lowercase base32hex
 * characters. The domain byte keeps an object id, a root id and an index id from ever
 * sharing a MAC input; 0x04 is the state digest's domain.
 */

export const ID32_LEN = 32
export const OID_TEXT_LEN = 52
export const ID26_LEN = 26

export const DOMAIN_OID = 0x01
export const DOMAIN_ROOT = 0x02
export const DOMAIN_INDEX = 0x03
export const DOMAIN_STATE = 0x04

const ALPHABET = '0123456789abcdefghijklmnopqrstuv'
const ENCODER = new TextEncoder()

/** Whether `text` is a 26-character id: folderId, slotId, packId or snapId. */
export function isId26(text: string): boolean {
    return text.length === ID26_LEN && /^[0-9a-v]+$/.test(text)
}

/** The canonical 52-character text of 32 bytes. */
export function id32ToText(bytes: Uint8Array): string {
    if (bytes.length !== ID32_LEN) {
        throw new RangeError('an id32 is 32 bytes')
    }
    let out = ''
    let acc = 0
    let bits = 0
    for (const byte of bytes) {
        acc = ((acc << 8) | byte) & 0xffff
        bits += 8
        while (bits >= 5) {
            bits -= 5
            out += ALPHABET[(acc >> bits) & 31]
        }
    }
    if (bits > 0) {
        out += ALPHABET[(acc << (5 - bits)) & 31]
    }
    return out
}

/** Canonical text only: 52 lowercase base32hex characters whose 4 trailing bits are zero. */
export function id32FromText(text: string): Uint8Array | null {
    if (text.length !== OID_TEXT_LEN) {
        return null
    }
    const out = new Uint8Array(ID32_LEN)
    let acc = 0
    let bits = 0
    let at = 0
    for (let i = 0; i < text.length; i++) {
        const value = ALPHABET.indexOf(text[i])
        if (value < 0) {
            return null
        }
        acc = ((acc << 5) | value) & 0xffff
        bits += 5
        if (bits >= 8) {
            bits -= 8
            if (at === ID32_LEN) {
                return null
            }
            out[at++] = (acc >> bits) & 0xff
        }
    }
    if (at !== ID32_LEN || (acc & ((1 << bits) - 1)) !== 0) {
        return null
    }
    return out
}

function concat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

/** An object's oid: `HMAC(K_id, 0x01 || kind || SHA-256(plain))`. */
export function oidOf(kId: Uint8Array, kind: number, plain: Uint8Array): Uint8Array {
    return hmac(sha256, kId, concat(Uint8Array.of(DOMAIN_OID, kind), sha256(plain)))
}

function namedId(kId: Uint8Array, domain: number, id: string): Uint8Array {
    return hmac(sha256, kId, concat(Uint8Array.of(domain), ENCODER.encode(id)))
}

/** A root's `id32`: `HMAC(K_id, 0x02 || snapId)`. A root renamed to another snapId fails it. */
export function rootId32(kId: Uint8Array, snapId: string): Uint8Array {
    return namedId(kId, DOMAIN_ROOT, snapId)
}

/** An index's `id32`: `HMAC(K_id, 0x03 || packId)`. */
export function indexId32(kId: Uint8Array, packId: string): Uint8Array {
    return namedId(kId, DOMAIN_INDEX, packId)
}
