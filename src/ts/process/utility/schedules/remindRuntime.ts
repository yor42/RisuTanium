import { remindArmHash } from './remindArm'

/**
 * What the reminder commands and the page timer share within one page life: when the life started, the versions it posted, the
 * request for a new scan and a cache of arm hashes. Nothing here touches a store.
 *
 * `lifeStart` is when this page life started the timer module: a reminder due before it was missed while the app was closed. The
 * posted set holds the `remindTag` of every version this page life posted (or tried to record), so a failed record write never
 * becomes a second post.
 */

let lifeStart = Date.now()
const posted = new Set<string>()
const rescanListeners = new Set<() => void>()
/** The arm hash of a stored entry. The writer replaces an entry's object on every change, so the object is the version. */
const hashes = new WeakMap<object, Promise<string | null>>()

/** The IANA zone this page's clock is in now. */
export function localZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
}

export function pageLifeStart(): number {
    return lifeStart
}

export function setPageLifeStart(at: number): void {
    lifeStart = at
}

export function postedKeys(): ReadonlySet<string> {
    return posted
}

export function markPosted(tag: string): void {
    posted.add(tag)
}

/** Registers the timer's scan; returns the way to unregister it. */
export function onRescanRequest(listener: () => void): () => void {
    rescanListeners.add(listener)
    return () => { rescanListeners.delete(listener) }
}

/** Asks the running timer to scan again (a list, switch or arm change). A page with no timer ignores it. */
export function requestRescan(): void {
    for (const listener of [...rescanListeners]) {
        try {
            listener()
        } catch (error) {
            console.error('Reminders: A rescan request failed:', error)
        }
    }
}

export function cachedArmHash(raw: unknown): Promise<string | null> {
    if (typeof raw !== 'object' || raw === null) {
        return Promise.resolve(null)
    }
    let known = hashes.get(raw)
    if (known === undefined) {
        known = remindArmHash(raw)
        hashes.set(raw, known)
    }
    return known
}

export function resetRemindRuntimeForTests(): void {
    lifeStart = Date.now()
    posted.clear()
    rescanListeners.clear()
}
