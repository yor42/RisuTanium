/**
 * Loads a Sidebar panel chunk that is off the eager graph. A chunk that cannot load (offline, rotated after a deploy)
 * runs `close` to put the sidebar back on a panel that needs no chunk, reports the error and rethrows, so the chat and
 * the rest of the sidebar stay usable instead of an empty panel.
 */
export async function loadSidebarPanel<C>(load: () => Promise<{ default: C }>, close: () => void): Promise<C> {
    try {
        return (await load()).default
    } catch (error) {
        close()
        const { alertError } = await import('../../ts/alert')
        alertError(error instanceof Error ? error : String(error))
        throw error
    }
}
