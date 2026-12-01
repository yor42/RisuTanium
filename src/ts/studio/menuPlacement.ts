// Placement of a Studio row menu that is `fixed` beside its trigger button. A menu taller than the room below its row
// opens upward, and where neither side holds it the larger side is used and the menu scrolls, so every item stays
// reachable on a short viewport.

export interface MenuAnchor {
    top: number
    bottom: number
    right: number
}

// `height` is the layout viewport, the frame that `fixed` offsets and `getBoundingClientRect` use. The visible band is
// the part of it the soft keyboard leaves showing; `visibleTop` and `visibleBottom` are in the same layout coordinates.
export interface MenuViewport {
    width: number
    height: number
    visibleTop: number
    visibleBottom: number
}

export interface MenuPlacement {
    right: number
    // Exactly one of `top` and `bottom` is set: the offset from that layout viewport edge to the menu's near edge.
    top?: number
    bottom?: number
    maxHeight: number
}

// Menu items are `min-h-11`; the two extra pixels are the menu's border.
export const MENU_ITEM_HEIGHT = 44
export const MENU_MARGIN = 8

export function readViewport(): MenuViewport {
    const height = window.innerHeight
    const visual = window.visualViewport
    if (!visual) return { width: window.innerWidth, height, visibleTop: 0, visibleBottom: height }
    return { width: window.innerWidth, height, visibleTop: visual.offsetTop, visibleBottom: Math.min(height, visual.offsetTop + visual.height) }
}

export function placeRowMenu(anchor: MenuAnchor, viewport: MenuViewport = readViewport(), itemCount: number): MenuPlacement {
    const right = Math.max(0, viewport.width - anchor.right)
    const height = itemCount * MENU_ITEM_HEIGHT + 2
    const below = Math.max(0, viewport.visibleBottom - anchor.bottom - MENU_MARGIN)
    const above = Math.max(0, anchor.top - viewport.visibleTop - MENU_MARGIN)
    if (height <= below) return { right, top: anchor.bottom, maxHeight: below }
    if (height <= above) return { right, bottom: viewport.height - anchor.top, maxHeight: above }
    if (below >= above) return { right, top: anchor.bottom, maxHeight: below }
    return { right, bottom: viewport.height - anchor.top, maxHeight: above }
}

export function menuStyle(placement: MenuPlacement): string {
    const edge = placement.top !== undefined ? `top: ${placement.top}px` : `bottom: ${placement.bottom ?? 0}px`
    return `${edge}; right: ${placement.right}px; max-height: ${placement.maxHeight}px`
}
