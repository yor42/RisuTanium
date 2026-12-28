/**
 * "Push is on in this browser": the device id on the server and the public key it subscribed with, in `localStorage`. It
 * imports nothing and touches no service worker API, so a page without the mark takes the same path as one without push.
 */

const MARK_KEY = 'risu-push'

export type PushMark = { id: string, key: string }

export function readPushMark(): PushMark | null {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(MARK_KEY) ?? 'null')
        if (typeof stored === 'object' && stored !== null && 'v' in stored && stored.v === 1
            && 'id' in stored && typeof stored.id === 'string' && 'key' in stored && typeof stored.key === 'string') {
            return { id: stored.id, key: stored.key }
        }
    } catch {
        // An unreadable mark is no mark.
    }
    return null
}

export function pushOnHere(): boolean {
    return readPushMark() !== null
}

/** Throws when the browser does not keep it. */
export function writePushMark(mark: PushMark): void {
    localStorage.setItem(MARK_KEY, JSON.stringify({ v: 1, id: mark.id, key: mark.key }))
}

export function clearPushMark(): void {
    try {
        localStorage.removeItem(MARK_KEY)
    } catch (error) {
        console.error('Push: The mark could not be removed:', error)
    }
}
