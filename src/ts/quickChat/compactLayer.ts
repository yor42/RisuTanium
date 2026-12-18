/**
 * Whether the Quick Chat compact layer is on screen. A leaf with no app imports, so a key handler can read it
 * without pulling in the controller; only the controller writes it.
 */
let shown = false

export function compactLayerShown(): boolean {
    return shown
}

export function setCompactLayerShown(value: boolean): void {
    shown = value
}
