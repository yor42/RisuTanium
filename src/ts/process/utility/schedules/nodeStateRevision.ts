/**
 * The Node viewer's revision signal for the page's other surfaces. The viewer already polls the state doc's revision every few
 * seconds while the page is visible; each answer it acts on (`changed`) is relayed here, so Settings and the Utility screen
 * re-read their run rows without a timer or a request of their own. A leaf module: it imports nothing.
 */

const listeners = new Set<() => void>()

/** Calls `cb` on every revision the viewer saw; returns the remover. */
export function onNodeStateRevision(cb: () => void): () => void {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
}

/** Relays one `changed` answer. A listener that throws never stops the others. */
export function noteNodeStateRevision(): void {
    for (const cb of [...listeners]) {
        try {
            cb()
        } catch (error) {
            console.error('Schedules: A revision listener failed:', error)
        }
    }
}
