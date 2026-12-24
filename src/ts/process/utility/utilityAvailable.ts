import { getPageStorageMode } from '../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../storage/tauriByteTransport'
import type { PageStorageMode } from '../../storage/pageStorageMode'
import { nodeRunnerGateOpen } from './schedules/nodeRunnerGate'

/**
 * Whether Utility is allowed on a page in this storage mode: a writable store2 tree on the desktop or Android app, or on a Node
 * server page whose server has a paired schedule runner (the settled gate). Hosted web and read-only pages are refused, because
 * a task preset is saved only by store2. `utilityVisible` and `utilityAvailable` both delegate here.
 */
export function utilityAllowedIn(mode: PageStorageMode): boolean {
    return mode.kind === 'store2' && (isDesktopTransport() || isAndroidTransport() || (onNodeServer() && nodeRunnerGateOpen()))
}

/** Whether this page may use Utility now. */
export function utilityAvailable(): boolean {
    return utilityAllowedIn(getPageStorageMode())
}

/**
 * The same flag `platform.ts` exports as `isNodeServer`, read here instead of imported: importing `platform.ts` evaluates its
 * `window` reads at load, which throws in a context without a window, and this module is loaded by modules that must load there.
 */
function onNodeServer(): boolean {
    return !!(globalThis as typeof globalThis & { __NODE__?: boolean }).__NODE__
}
