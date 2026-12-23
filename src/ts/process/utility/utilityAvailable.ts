import { isNodeServer } from '../../platform'
import { getPageStorageMode } from '../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../storage/tauriByteTransport'
import { nodeDevGateOn } from './schedules/nodeDevGate'

/**
 * Whether this page may use Utility: the desktop or Android app, or a Node server page with the development override on, on a
 * page whose profile is a writable store2 tree. Hosted web and read-only pages are refused, because a task preset is saved only
 * by store2.
 */
export function utilityAvailable(): boolean {
    return (isDesktopTransport() || isAndroidTransport() || (isNodeServer && nodeDevGateOn())) && getPageStorageMode().kind === 'store2'
}
