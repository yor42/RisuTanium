import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'

/**
 * Key schedule of the sync folder (#410), derivation only: `K_x = HKDF-SHA256(FK, salt =
 * folderId, info = "RTS v1 " || label)`. Slots, unlock and the key holder belong to a later
 * stage. The caller owns the derived arrays and wipes them with `wipeSyncKeys`.
 */

const ENCODER = new TextEncoder()

export type KeyLabel = 'id' | 'enc' | 'commit'

export interface SyncKeys {
    readonly id: Uint8Array
    readonly enc: Uint8Array
    readonly commit: Uint8Array
}

export function deriveKey(fk: Uint8Array, folderId: string, label: KeyLabel): Uint8Array {
    return hkdf(sha256, fk, ENCODER.encode(folderId), ENCODER.encode(`RTS v1 ${label}`), 32)
}

export function deriveSyncKeys(fk: Uint8Array, folderId: string): SyncKeys {
    return { id: deriveKey(fk, folderId, 'id'), enc: deriveKey(fk, folderId, 'enc'), commit: deriveKey(fk, folderId, 'commit') }
}

export function wipeSyncKeys(keys: SyncKeys): void {
    keys.id.fill(0)
    keys.enc.fill(0)
    keys.commit.fill(0)
}
