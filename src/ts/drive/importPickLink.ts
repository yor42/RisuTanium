import type { NativeSource } from './nativeImport'
import { importPickArm, importPickTake } from '../android/hostBridge'
import { isTauri } from '../platform'
import { transportKind } from '../storage/tauriByteTransport'

/**
 * The page side of the host's content-link capture, shared by every file picker the page opens (Settings, Welcome, boot).
 * A leaf on purpose: `backuplocal.ts` arms before its own `click()` and reaches the router only by a dynamic import, so the
 * arm cannot live in the router without a static import cycle.
 */

/**
 * Arms the host's capture of the next chooser launch with a fresh 128-bit token (32 lowercase hex characters) and returns
 * the token. Synchronous: the picker opens in the caller's own turn right after it. Null off Android and where the host
 * cannot capture; the restore then runs the JS route.
 */
export function armImportPickToken(): string | null {
    if (!(isTauri && transportKind() === 'android')) {
        return null
    }
    const draw = new Uint8Array(16)
    globalThis.crypto.getRandomValues(draw)
    const token = Array.from(draw, (byte) => byte.toString(16).padStart(2, '0')).join('')
    return importPickArm(token) ? token : null
}

/** Takes the link the host captured for an armed pick: a link, or null when nothing was captured. */
export async function takePickedLink(token: string): Promise<NativeSource | null> {
    const uri = await importPickTake(token)
    return uri === null ? null : { kind: 'contentUri', uri }
}
