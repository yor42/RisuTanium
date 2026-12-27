/**
 * Whether the desktop main window is hidden in the tray, one fact for the page. A leaf with no app imports, so any
 * module can read it. A minimized window is not in the tray; a page with no tray stays false.
 */
let hidden = $state(false)
const listeners = new Set<(inTray: boolean) => void>()

/** Reactive. */
export function inTray(): boolean {
    return hidden
}

/** A repeated value notifies nobody. */
export function setInTray(value: boolean): void {
    if (hidden === value) return
    hidden = value
    for (const listener of [...listeners]) listener(value)
}

/** Calls the listener on each change; the returned function removes it. */
export function onTrayChange(listener: (inTray: boolean) => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}
