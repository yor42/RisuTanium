/**
 * Whether this device opens the default assistant at startup. The value lives in `localStorage`, outside the
 * database, the save and the backups, so it is a choice of this device only (MC-13120) and a restored profile or a
 * new device starts with it off. Only the exact stored string `on` reads as on; an absent, unknown or unreadable
 * value reads as off and a read never writes, so a value this build cannot read stays as it is. Nothing here throws.
 * No engine import: Settings and the launch read it cheaply.
 */

export const STARTUP_RESUME_KEY = 'risutanium.hybrid.startupResume'

export function readStartupResume(): boolean {
    try {
        return localStorage.getItem(STARTUP_RESUME_KEY) === 'on'
    } catch {
        return false
    }
}

export function writeStartupResume(on: boolean): void {
    try {
        if (on) {
            localStorage.setItem(STARTUP_RESUME_KEY, 'on')
        } else {
            localStorage.removeItem(STARTUP_RESUME_KEY)
        }
    } catch {
        // The current session can continue when device storage is unavailable.
    }
}
