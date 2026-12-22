/**
 * The payload key of a sealed `.rtb` on its way from the page's unlock to the native restore job (#2506). The bytes live in an
 * ECMAScript `#private` field and are reachable only through `take()`, which returns them once; every other exit calls `wipe()`.
 * Nothing here is enumerable, serializable or printable as key material: only the four geometry numbers are public, and they
 * are not secret. A wipe reaches this live store and nothing else (no copy the runtime made earlier).
 */

/** The size of the AES-256 payload key. */
export const NATIVE_KEY_BYTES = 32

const realAllocate = (): Uint8Array => new Uint8Array(new ArrayBuffer(NATIVE_KEY_BYTES))
let allocate: () => Uint8Array = realAllocate

/** Replaces the allocation of the key's storage so a test holds the exact bytes the handoff uses; null restores it. For tests. */
export function overrideNativeKeyAllocationForTests(replacement: (() => Uint8Array) | null): void {
    allocate = replacement ?? realAllocate
}

export interface NativeKeyGeometry {
    /** The size of the sealed file as stored. */
    readonly outerSize: number
    readonly headerLen: number
    readonly chunkSize: number
    /** The size of the decrypted payload. */
    readonly plainSize: number
}

export class NativeKeyHandoff {
    #bytes: Uint8Array | null
    readonly outerSize: number
    readonly headerLen: number
    readonly chunkSize: number
    readonly plainSize: number

    /** Copies `key` into storage the handoff owns; the caller keeps and clears its own bytes. */
    constructor(key: Uint8Array, geometry: NativeKeyGeometry) {
        if (key.length !== NATIVE_KEY_BYTES) {
            throw new RangeError('the payload key is not 32 bytes')
        }
        const storage = allocate()
        storage.set(key)
        this.#bytes = storage
        this.outerSize = geometry.outerSize
        this.headerLen = geometry.headerLen
        this.chunkSize = geometry.chunkSize
        this.plainSize = geometry.plainSize
    }

    /** Hands the storage to the caller, once; the caller zero-fills it after use. Null when already taken or wiped. */
    take(): Uint8Array | null {
        const bytes = this.#bytes
        this.#bytes = null
        return bytes
    }

    /** Zero-fills the storage and drops it. Idempotent. */
    wipe(): void {
        this.#bytes?.fill(0)
        this.#bytes = null
    }
}
