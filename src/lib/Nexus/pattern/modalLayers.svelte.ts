/**
 * Counts the open focus-trapping overlays so the page can hold its timers while any is open, and the toast stack
 * can hold its own while a layer that would hide it is open.
 *
 * Every pattern shell holds a layer through `registerShell`. An overlay that makes the page inert without a
 * shell (the shell-mode sidebar overlay) must hold one itself, in the same effect that makes the page inert and
 * released in that effect's teardown.
 *
 * A layer that paints an opaque full-screen root above the paused toast stack passes `pausesToasts: false`: a
 * paused stack drops beneath such a root, so pausing it there would hide a toast that must stay pressable. The
 * layer still counts as open for `modalLayerOpen`.
 *
 * The counts are plain mirrors: holders run inside other components' effects, and reading a rune there would
 * subscribe those effects, so `open` and `pausing` are only ever written here.
 */

export interface ModalLayerOptions {
    /** Whether the toast stack pauses while this layer is open. Defaults to true. */
    pausesToasts?: boolean
}

let held = 0
let heldPausing = 0
let open = $state(false)
let pausing = $state(false)

/** Counts one open layer. The returned release is idempotent. */
export function holdModalLayer(options: ModalLayerOptions = {}): () => void {
    const pausesToasts = options.pausesToasts !== false
    held += 1
    if (pausesToasts) heldPausing += 1
    open = held > 0
    pausing = heldPausing > 0
    let released = false
    return () => {
        if (released) return
        released = true
        held -= 1
        if (pausesToasts) heldPausing -= 1
        open = held > 0
        pausing = heldPausing > 0
    }
}

/** Whether any layer is open. Reactive. */
export function modalLayerOpen(): boolean {
    return open
}

/** Whether any open layer pauses the toast stack. Reactive. */
export function toastPausingLayerOpen(): boolean {
    return pausing
}

/** The number of open layers; a test seam. */
export function modalLayerCount(): number {
    return held
}
