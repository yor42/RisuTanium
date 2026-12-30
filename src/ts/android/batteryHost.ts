/**
 * Page side of the host's battery channel (`bridge: 'battery'`). Nothing here rejects: a page without the channel, a host that
 * does not know the channel and a state the host cannot read all answer null, which shows and asks nothing.
 */
import { hostPost, hostRequest } from './hostBridge'

/** How long a request waits for the host before the state counts as unknown. */
export const BATTERY_HOST_TIMEOUT_MS = 5000

/** Whether Android leaves the app out of battery optimization; null when that is not known. */
export async function readBatteryExempt(): Promise<boolean | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: ReturnType<typeof hostRequest> = undefined
    try {
        request = hostRequest('battery', 'state', [])
        if (!request) {
            return null
        }
        const timeout = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), BATTERY_HOST_TIMEOUT_MS)
        })
        const reply = await Promise.race([request.reply, timeout])
        if (reply === null) {
            request.cancel()
            return null
        }
        return reply.ok === true && typeof reply.exempt === 'boolean' ? reply.exempt : null
    } catch {
        request?.cancel()
        return null
    } finally {
        clearTimeout(timer)
    }
}

/** Asks the host to open the app's page in the system settings. False when the host never got the request. */
export function openBatterySettings(): boolean {
    return hostPost('battery', 'openSettings', [])
}
