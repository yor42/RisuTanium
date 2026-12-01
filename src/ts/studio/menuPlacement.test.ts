import { describe, expect, test } from 'vitest'
import { MENU_MARGIN, menuStyle, placeRowMenu, type MenuPlacement, type MenuViewport } from './menuPlacement'

const ITEM = 44

function view(width: number, height: number, visibleTop = 0, visibleBottom = height): MenuViewport {
    return { width, height, visibleTop, visibleBottom }
}

const PHONES = [view(411, 773), view(360, 740)]

// The menu's vertical span in layout coordinates, as `fixed` positions it from the layout viewport edges.
function extent(placement: MenuPlacement, viewport: MenuViewport, itemCount: number): { top: number; bottom: number } {
    const height = Math.min(itemCount * ITEM + 2, placement.maxHeight)
    const top = placement.top !== undefined ? placement.top : viewport.height - (placement.bottom ?? 0) - height
    return { top, bottom: top + height }
}

function expectInsideVisible(placement: MenuPlacement, viewport: MenuViewport, itemCount: number): void {
    const box = extent(placement, viewport, itemCount)
    expect(box.top).toBeGreaterThanOrEqual(viewport.visibleTop)
    expect(box.bottom).toBeLessThanOrEqual(viewport.visibleBottom)
}

describe('placeRowMenu', () => {
    for (const viewport of PHONES) {
        test(`${viewport.width}x${viewport.height}: a lower row's 7-item menu opens upward inside the viewport`, () => {
            const anchor = { top: 656, bottom: 700, right: viewport.width - 8 }
            const placement = placeRowMenu(anchor, viewport, 7)
            expect(placement.top).toBeUndefined()
            expect(placement.bottom).toBe(viewport.height - anchor.top)
            expectInsideVisible(placement, viewport, 7)
        })

        test(`${viewport.width}x${viewport.height}: a short anchor opens downward`, () => {
            const anchor = { top: 100, bottom: 144, right: viewport.width - 8 }
            const placement = placeRowMenu(anchor, viewport, 7)
            expect(placement.bottom).toBeUndefined()
            expect(placement.top).toBe(144)
            expectInsideVisible(placement, viewport, 7)
        })
    }

    test('with the soft keyboard open the visible band, not the layout height, bounds the menu', () => {
        const viewport = view(411, 773, 0, 473)
        const up = placeRowMenu({ top: 356, bottom: 400, right: 400 }, viewport, 7)
        expect(up.bottom).toBe(773 - 356)
        expectInsideVisible(up, viewport, 7)
        const down = placeRowMenu({ top: 20, bottom: 64, right: 400 }, viewport, 7)
        expect(down.top).toBe(64)
        expectInsideVisible(down, viewport, 7)
        const squeezed = placeRowMenu({ top: 150, bottom: 194, right: 400 }, viewport, 7)
        expectInsideVisible(squeezed, viewport, 7)
    })

    test('a scrolled visual viewport keeps the menu below its top edge', () => {
        const viewport = view(411, 773, 200, 673)
        const up = placeRowMenu({ top: 556, bottom: 600, right: 400 }, viewport, 7)
        expect(up.bottom).toBe(773 - 556)
        expectInsideVisible(up, viewport, 7)
        const down = placeRowMenu({ top: 210, bottom: 254, right: 400 }, viewport, 7)
        expect(down.top).toBe(254)
        expectInsideVisible(down, viewport, 7)
        const tight = placeRowMenu({ top: 330, bottom: 374, right: 400 }, viewport, 7)
        expectInsideVisible(tight, viewport, 7)
    })

    test('a viewport too short on both sides takes the larger side and scrolls inside it', () => {
        const viewport = view(360, 300)
        const below = placeRowMenu({ top: 40, bottom: 84, right: 350 }, viewport, 7)
        expect(below.top).toBe(84)
        expect(below.maxHeight).toBe(300 - 84 - MENU_MARGIN)
        const above = placeRowMenu({ top: 200, bottom: 244, right: 350 }, viewport, 7)
        expect(above.bottom).toBe(100)
        expect(above.maxHeight).toBe(200 - MENU_MARGIN)
        for (const placement of [below, above]) expectInsideVisible(placement, viewport, 7)
    })

    test('the right offset never goes negative', () => {
        expect(placeRowMenu({ top: 10, bottom: 54, right: 500 }, view(411, 773), 3).right).toBe(0)
        expect(placeRowMenu({ top: 10, bottom: 54, right: 400 }, view(411, 773), 3).right).toBe(11)
    })

    test('menuStyle writes the one vertical edge, the right offset and the max height', () => {
        expect(menuStyle({ right: 11, top: 54, maxHeight: 700 })).toBe('top: 54px; right: 11px; max-height: 700px')
        expect(menuStyle({ right: 0, bottom: 117, maxHeight: 648 })).toBe('bottom: 117px; right: 0px; max-height: 648px')
    })
})
