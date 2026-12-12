/**
 * SHA-256 for asset keys. An asset is named after the hash of its bytes
 * (`assets/<64 lowercase hex>.<ext>`), on every platform and for every size.
 *
 * `Sha256` (`sha256Core.ts`) is an incremental implementation owned instead of a library one:
 * it carries the message length as a full 64-bit big-endian bit count, so a
 * message of 512 MiB or more (2^32 bits) hashes the same as `crypto.subtle` and
 * `node:crypto`, and it works on a plain-HTTP page where `crypto.subtle` does not
 * exist. `sha256Hex` uses the browser's implementation when there is one.
 */

import { sharedSha256Client } from './sha256Client'

export { HASH_PIECE_BYTES, Sha256 } from './sha256Core'

/**
 * An asset whose size can reach this is saved piece by piece on the desktop and Android app (`saveAssetFromPieces`);
 * a smaller one is read whole and saved by `saveAsset`. The importers decide by the same bound the save does.
 */
export const ASSET_PIECE_SAVE_MIN_BYTES = 16 * 1024 * 1024

function hexOf(digest: ArrayBuffer): string {
    let hex = ''
    for (const byte of new Uint8Array(digest)) {
        hex += byte.toString(16).padStart(2, '0')
    }
    return hex
}

/**
 * The SHA-256 of `bytes` as 64 lowercase hex digits. The browser's `crypto.subtle`
 * does the work when the page has it; otherwise (a plain-HTTP origin) the SHA-256
 * worker hashes a buffer of 64 KiB up to 64 MiB, and the owned core hashes every
 * other buffer, and every buffer the worker cannot answer, on the calling thread
 * in pieces of `HASH_PIECE_BYTES`, yielding to the event loop between them, so a
 * large buffer does not freeze the page in one stretch.
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const subtle = globalThis.crypto?.subtle
    if (subtle !== undefined) {
        return hexOf(await subtle.digest('SHA-256', bytes as BufferSource))
    }
    return sharedSha256Client().hash(bytes)
}
