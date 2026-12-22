import { getPageStorageMode } from '../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../storage/tauriByteTransport'

/**
 * Whether this page may use Utility: the desktop or Android app, on a page whose profile is a writable store2
 * tree. Hosted web, Node and read-only pages are all refused, because a task preset is saved only by store2.
 */
export function utilityAvailable(): boolean {
    return (isDesktopTransport() || isAndroidTransport()) && getPageStorageMode().kind === 'store2'
}
