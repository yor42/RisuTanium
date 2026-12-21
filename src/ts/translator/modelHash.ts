import { sha256Hex as assetSha256Hex } from '../assetHash'

/** Why a downloaded or cached model file was refused. */
export class ModelIntegrityError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'ModelIntegrityError'
    }
}

const HEX_SHA256 = /^[0-9a-f]{64}$/i

/** The sha256 of the bytes as lowercase hex; works on a plain-HTTP page without SubtleCrypto through the shared hasher. */
export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
    return await assetSha256Hex(new Uint8Array(buffer))
}

/**
 * Accepts the bytes only when their sha256 equals the registry's hash (hex, case-insensitive).
 * A missing or malformed expected hash refuses the file instead of skipping the check.
 */
export async function assertSha256(buffer: ArrayBuffer, expectedHex: string | undefined, label: string): Promise<void> {
    if (typeof expectedHex !== 'string' || !HEX_SHA256.test(expectedHex)) {
        throw new ModelIntegrityError(`Refusing model file without a valid sha256 hash: ${label}`)
    }
    if ((await sha256Hex(buffer)) !== expectedHex.toLowerCase()) {
        throw new ModelIntegrityError(`Model file failed its sha256 check: ${label}`)
    }
}
