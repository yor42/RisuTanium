import { getPageStorageMode } from '../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../storage/tauriByteTransport'
import { nodeDevGateOn } from './schedules/nodeDevGate'

/**
 * Whether this page may use Utility: the desktop or Android app, or a Node server page with the development override on, on a
 * page whose profile is a writable store2 tree. Hosted web and read-only pages are refused, because a task preset is saved only
 * by store2.
 */
export function utilityAvailable(): boolean {
    return (isDesktopTransport() || isAndroidTransport() || (onNodeServer() && nodeDevGateOn())) && getPageStorageMode().kind === 'store2'
}

/**
 * The same flag `platform.ts` exports as `isNodeServer`, read here instead of imported: importing `platform.ts` evaluates its
 * `window` reads at load, which throws in a context without a window, and this module is loaded by modules that must load there.
 */
function onNodeServer(): boolean {
    return !!(globalThis as typeof globalThis & { __NODE__?: boolean }).__NODE__
}
