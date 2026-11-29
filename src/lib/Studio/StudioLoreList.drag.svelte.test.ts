// @vitest-environment jsdom
/**
 * The lorebook list's drag by its handle, through the real pane, history service and window host.
 *
 * Invariants:
 * - A drop is one `loreMove` step addressed by the row as it was when the drag started, wherever the target row is mounted or
 *   not; the line, the highlight and the commit come from one resolution, and only a drop the builder would write is shown.
 * - Cancel, Escape, a list change during the drag, a tap and a release over a place the builder refuses write nothing.
 * - Only entries, folders and links have a handle; the handle is out of the tab order and hidden from the accessibility tree.
 *
 * MOCKED as in StudioLoreList.svelte.test.ts. Geometry: one mutable `segmentTop` feeds both the window seam and the element
 * rect reads; rows are 44 px with no gap unless a test reports other heights through a stubbed `ResizeObserver`. jsdom has no
 * layout, touch arbitration or native pointer capture, so those belong to the device row.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0 }))
vi.mock('src/ts/alert', () => ({ alertMd: vi.fn() }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/characters', () => ({ updateLorebooks: (book: unknown) => book }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [] } as unknown })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
    }
})

import { language } from 'src/lang'
import { golden, clone } from '../../ts/studio/history/tests/objService.test-helpers'
import { readExpandedFolders } from '../../ts/studio/loreFolderExpansion'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import { controls } from '../a11yNames.test-helpers'
import {
    STUDIO_KEY,
    choose,
    click,
    doneCount,
    focusedPart,
    focusedRowKey,
    folderRow,
    inRow,
    lore,
    marks,
    mountPane,
    openMenuOf,
    outsideRemove,
    part,
    parts,
    row,
    rowOf,
    service,
    settle,
    setupRig,
    startCharacter,
    teardownRig,
    A,
} from './StudioLorePane.rig.test-helpers'

type Entry = Record<string, unknown>

const ROW = 44
const rowsOf = (n: number): Entry[] => Array.from({ length: n }, (_, index) => row(index))

let segmentTop = 100
let windowFrames: (() => void)[] = []
let rafFrames = new Map<number, FrameRequestCallback>()
let nextFrame = 1

// Runs the queued window frames and animation frames once each.
function pump(rounds = 1): void {
    for (let round = 0; round < rounds; round++) {
        const pending = windowFrames
        windowFrames = []
        for (const frame of pending) frame()
        const queued = [...rafFrames.values()]
        rafFrames.clear()
        for (const callback of queued) callback(0)
        flushSync()
    }
}

async function mountList(list: unknown[], options: Parameters<typeof startCharacter>[1] = {}): Promise<void> {
    await startCharacter(list, options)
    await mountPane()
    pump(2)
    await settle()
}

const comments = (): unknown[] => lore().map((entry) => entry.comment)
const handle = (key: string): HTMLElement | null => inRow(key, 'studio-lore-drag-handle')
const dropLine = (): HTMLElement | null => part('studio-lore-drop-line')
const announce = (): string => part('studio-lore-announce')?.textContent ?? ''
const intoRows = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-drop-into]'))
const lineTop = (): number => Number.parseFloat(dropLine()?.style.top ?? 'NaN')

function ptr(type: string, clientY: number, pointerType = 'mouse'): PointerEvent {
    return new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, pointerType, clientY, bubbles: true, cancelable: true })
}
function down(element: HTMLElement | null, clientY: number, pointerType = 'mouse'): void {
    if (element === null) throw new Error('no handle to press')
    element.dispatchEvent(ptr('pointerdown', clientY, pointerType))
    flushSync()
}
function move(clientY: number, pointerType = 'mouse'): void {
    document.body.dispatchEvent(ptr('pointermove', clientY, pointerType))
    flushSync()
}
async function up(clientY: number, pointerType = 'mouse'): Promise<void> {
    document.body.dispatchEvent(ptr('pointerup', clientY, pointerType))
    flushSync()
    await settle()
}

// The client y whose segment-local y is `local`.
const at = (local: number): number => segmentTop + local

// Reports row heights the way the browser does: the border box of each observed row.
class FakeResizeObserver {
    static instances: FakeResizeObserver[] = []
    private readonly nodes = new Set<Element>()
    constructor(private readonly callback: (records: { target: Element; borderBoxSize: { blockSize: number }[] }[]) => void) {
        FakeResizeObserver.instances.push(this)
    }
    observe(node: Element): void { this.nodes.add(node) }
    unobserve(node: Element): void { this.nodes.delete(node) }
    disconnect(): void { this.nodes.clear() }
    report(heightOf: (windowKey: string) => number | null): void {
        const records = [...this.nodes].flatMap((target) => {
            const height = heightOf(target.getAttribute('data-window-key') ?? '')
            return height === null ? [] : [{ target, borderBoxSize: [{ blockSize: height }] }]
        })
        this.callback(records)
    }
}
const observer = (): FakeResizeObserver => {
    const found = FakeResizeObserver.instances.at(-1)
    if (found === undefined) throw new Error('no observer')
    return found
}

beforeEach(() => {
    setupRig()
    segmentTop = 100
    windowFrames = []
    rafFrames = new Map()
    nextFrame = 1
    FakeResizeObserver.instances = []
    document.body.style.overflowY = 'auto'
    const rectOf = (element: Element): { top: number; height: number } => {
        if (element === document.body) return { top: 0, height: 600 }
        if (element.getAttribute('data-part') === 'studio-lore-rows') return { top: segmentTop, height: 0 }
        return { top: 0, height: ROW }
    }
    setWindowGeometryForTests({
        rectOf,
        viewport: () => 600,
        scrollBy: () => {},
        schedule: (callback) => {
            windowFrames.push(callback)
            return () => { windowFrames = windowFrames.filter((frame) => frame !== callback) }
        },
    })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const { top, height } = rectOf(this)
        return { top, bottom: top + height, left: 0, right: 280, width: 280, height, x: 0, y: top, toJSON: () => ({}) }
    })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { rafFrames.set(nextFrame, callback); return nextFrame++ })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { rafFrames.delete(id) })
})

afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.style.overflowY = ''
    await teardownRig()
})

describe('L1, L2, L11: a drop onto a row that is not mounted', () => {
    test.each(['mouse', 'touch'])('%s: row 0 lands above row 200 of 300 as one undoable step, with focus and an announcement', async (pointerType) => {
        await mountList(rowsOf(300))
        expect(handle('@0')).not.toBeNull()
        down(handle('@0'), at(20), pointerType)
        // The segment scrolls under a pointer whose window has not caught up: the target row is not mounted.
        segmentTop = 300 - 8810
        move(300, pointerType)
        expect(rowOf('@200')).toBeNull()
        expect(dropLine()).not.toBeNull()
        await up(300, pointerType)
        expect(lore()[199].comment).toBe('Row 0')
        expect(lore()[200].comment).toBe('Row 200')
        expect(lore()[0].comment).toBe('Row 1')
        expect(doneCount()).toBe(1)
        expect(announce()).toBe(language.studioLoreMoved(200, 300))
        expect(focusedPart()).toBe('studio-lore-row-menu')
        expect(document.activeElement?.closest('[data-window-key]')?.getAttribute('data-window-key')).toBe('@199')
        expect(dropLine()).toBeNull()
        expect(service.undo(A)).toEqual({ ok: true })
        expect(comments().slice(0, 3)).toEqual(['Row 0', 'Row 1', 'Row 2'])
        expect(lore()[200].comment).toBe('Row 200')
    })

    test('L1b: a release above the scroller lands at the first visible row', async () => {
        await mountList(rowsOf(300))
        down(handle('@0'), at(20))
        segmentTop = -4000
        move(-50)
        await up(-50)
        expect(lore()[90].comment).toBe('Row 0')
        expect(lore()[91].comment).toBe('Row 91')
    })

    test('L11: the drag survives the dragged row leaving the window and still lands as one step', async () => {
        await mountList(rowsOf(300))
        down(handle('@0'), at(20))
        segmentTop = -4000
        document.body.dispatchEvent(new Event('scroll'))
        pump(2)
        await settle()
        expect(rowOf('@0')).toBeNull()
        move(210)
        await up(210)
        expect(lore()[95].comment).toBe('Row 0')
        expect(doneCount()).toBe(1)
    })
})

describe('L3, L3b: a drop on a collapsed folder', () => {
    const world = (name: string): Entry[] => [folderRow('K', name), { ...row(1), folder: 'K' }, { ...row(2), folder: 'K' }, row(3), row(4)]

    test('the folder is highlighted with no line; the row becomes its last child, the folder opens, the menu has focus and the position is announced', async () => {
        const rows = world('F')
        await mountList(rows)
        const mover = lore()[3]
        // x has no id key, so only the landing can say where it went.
        expect('id' in mover).toBe(false)
        expect(rowOf('@3')).not.toBeNull()
        down(handle('@3'), at(ROW + 20))
        move(at(ROW / 2))
        expect(intoRows().map((element) => element.dataset.rowKey)).toEqual(['f:K'])
        expect(dropLine()).toBeNull()
        await up(at(ROW / 2))
        expect(lore()[3].folder).toBe('K')
        expect(comments()).toEqual(['F', 'Row 1', 'Row 2', 'Row 3', 'Row 4'])
        expect(doneCount()).toBe(1)
        expect(readExpandedFolders(STUDIO_KEY).has('K')).toBe(true)
        expect(focusedPart()).toBe('studio-lore-row-menu')
        expect(focusedRowKey()).toBe('@3')
        expect(announce()).toBe(language.studioLoreMovedInFolder(3, 3, 'F'))
        expect(intoRows()).toHaveLength(0)
    })

    test('L3b: a folder with no name is announced under the unnamed-folder text', async () => {
        await mountList(world(''))
        down(handle('@3'), at(ROW + 20))
        move(at(ROW / 2))
        await up(at(ROW / 2))
        expect(lore()[3].folder).toBe('K')
        expect(announce()).toBe(language.studioLoreMovedInFolder(3, 3, language.sidebarUi.unnamedFolder))
    })
})

describe('L4: a folder block', () => {
    // Visible: a, F, c1, c2, z; F's rows are the block.
    const world = (): Entry[] => [row(0), folderRow('K', 'F'), { ...row(2), folder: 'K' }, { ...row(3), folder: 'K' }, row(4)]

    async function mountExpanded(): Promise<void> {
        await mountList(world())
        await click(inRow('f:K', 'studio-lore-row-chevron'))
        pump(2)
        await settle()
    }

    test('the block rows are dimmed; over the block, over the gap just above it and at its own place nothing shows and a release writes nothing', async () => {
        await mountExpanded()
        down(handle('f:K'), at(ROW + 20))
        const dimmed = parts('studio-lore-row').filter((element) => element.dataset.dragging === 'true').map((element) => element.dataset.rowKey)
        expect(dimmed).toEqual(['f:K', '@2', '@3'])
        // Over F's child.
        move(at(2 * ROW + 22))
        expect(dropLine()).toBeNull()
        expect(intoRows()).toHaveLength(0)
        // The lower half of the row above the block is the gap just above the block's first row.
        move(at(30))
        expect(dropLine()).toBeNull()
        // The upper half of z is where the block already is.
        move(at(4 * ROW + 5))
        expect(dropLine()).toBeNull()
        await up(at(4 * ROW + 5))
        expect(doneCount()).toBe(0)
        expect(comments()).toEqual(['Row 0', 'F', 'Row 2', 'Row 3', 'Row 4'])
    })

    test('dropped below the last row the block moves with its subtree in one step', async () => {
        await mountExpanded()
        down(handle('f:K'), at(ROW + 20))
        move(at(4 * ROW + 35))
        expect(lineTop()).toBe(5 * ROW - 1)
        await up(at(4 * ROW + 35))
        expect(comments()).toEqual(['Row 0', 'Row 4', 'F', 'Row 2', 'Row 3'])
        expect(lore()[3].folder).toBe('K')
        expect(lore()[4].folder).toBe('K')
        expect(doneCount()).toBe(1)
        expect(service.undo(A)).toEqual({ ok: true })
        expect(comments()).toEqual(['Row 0', 'F', 'Row 2', 'Row 3', 'Row 4'])
    })
})

describe('L4b: the lower half of the row above a block is not a drop out of the folder', () => {
    test('the last child of an expanded folder, pointer on the lower half of the child above it: the next row is its own, so nothing shows and a release writes nothing', async () => {
        await mountList([folderRow('K', 'F'), { ...row(1), folder: 'K' }, { ...row(2), folder: 'K' }, row(3)])
        await click(inRow('f:K', 'studio-lore-row-chevron'))
        pump(2)
        await settle()
        down(handle('@2'), at(2 * ROW + 20))
        move(at(ROW + 30))
        expect(dropLine()).toBeNull()
        expect(intoRows()).toHaveLength(0)
        await up(at(ROW + 30))
        expect(doneCount()).toBe(0)
        expect(comments()).toEqual(['F', 'Row 1', 'Row 2', 'Row 3'])
        expect(lore()[2].folder).toBe('K')
    })
})

describe('L5: the line is drawn at the depth of the row it is above', () => {
    test('a child dropped just below its folder block leaves the folder, with the line at the left edge', async () => {
        await mountList([folderRow('K', 'F'), { ...row(1), folder: 'K' }, { ...row(2), folder: 'K' }, row(3)])
        await click(inRow('f:K', 'studio-lore-row-chevron'))
        pump(2)
        await settle()
        down(handle('@1'), at(ROW + 20))
        // The lower half of the second child: the next visible row is the top-level z.
        move(at(2 * ROW + 30))
        expect(lineTop()).toBe(3 * ROW - 1)
        expect(dropLine()?.getAttribute('style')).toContain('inset-inline-start: 0px')
        await up(at(2 * ROW + 30))
        expect(comments()).toEqual(['F', 'Row 2', 'Row 1', 'Row 3'])
        expect(Object.hasOwn(lore()[2], 'folder')).toBe(false)
        expect(lore()[1].folder).toBe('K')
        expect(doneCount()).toBe(1)
        expect(announce()).toBe(language.studioLoreMoved(2, 3))
    })

    test('a line inside a folder is indented by the depth of the row it is above', async () => {
        await mountList([folderRow('K', 'F'), { ...row(1), folder: 'K' }, { ...row(2), folder: 'K' }, row(3)])
        await click(inRow('f:K', 'studio-lore-row-chevron'))
        pump(2)
        await settle()
        down(handle('@3'), at(3 * ROW + 20))
        move(at(ROW + 5))
        expect(dropLine()?.getAttribute('style')).toContain('inset-inline-start: 16px')
        await up(at(ROW + 5))
        expect(lore()[1].folder).toBe('K')
    })
})

describe('L6, L6b: measured heights', () => {
    test('L6: the drop follows the measured height of a folder row, not the fallback height', async () => {
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
        await mountList([folderRow('K0', 'F0'), folderRow('K1', 'F1'), folderRow('K2', 'F2'), ...rowsOf(20)])
        observer().report((key) => (key.startsWith('f:') ? 88 : null))
        pump(2)
        await settle()
        down(handle('@3'), at(3 * 88 + 20))
        // 100 is inside F1 (88 to 176) under the measured heights, but inside the middle of F2 under the fallback heights.
        move(at(100))
        expect(intoRows()).toHaveLength(0)
        expect(lineTop()).toBe(88 - 1)
        await up(at(100))
        expect(comments().slice(0, 4)).toEqual(['F0', 'Row 0', 'F1', 'F2'])
        expect(doneCount()).toBe(1)
    })

    test('L6b: a height reported mid-drag moves the line of the same candidate', async () => {
        vi.stubGlobal('ResizeObserver', FakeResizeObserver)
        await mountList(rowsOf(6))
        down(handle('@0'), at(20))
        move(at(5 * ROW + 5))
        expect(lineTop()).toBe(5 * ROW - 1)
        observer().report((key) => (key === '@2' ? 88 : null))
        move(at(5 * ROW + 5 + ROW))
        expect(lineTop()).toBe(5 * ROW + ROW - 1)
        await up(at(5 * ROW + 5 + ROW))
        expect(comments()).toEqual(['Row 1', 'Row 2', 'Row 3', 'Row 4', 'Row 0', 'Row 5'])
    })
})

describe('L7, L7b: a change to the list during the drag ends it silently', () => {
    test('L7: a row removed by an outside write removes the line and the release writes nothing', async () => {
        await mountList(rowsOf(6))
        down(handle('@3'), at(3 * ROW + 20))
        move(at(20))
        expect(dropLine()).not.toBeNull()
        outsideRemove(0)
        expect(dropLine()).toBeNull()
        move(at(20))
        await up(at(20))
        expect(doneCount()).toBe(0)
        expect(comments()).toEqual(['Row 1', 'Row 2', 'Row 3', 'Row 4', 'Row 5'])
    })

    test('L7b: an in-place folder edit of another row removes the line and the release writes nothing', async () => {
        await mountList([folderRow('K', 'F'), ...rowsOf(5)])
        down(handle('@1'), at(ROW + 20))
        move(at(3 * ROW + 5))
        expect(dropLine()).not.toBeNull()
        lore()[3].folder = 'K'
        flushSync()
        expect(dropLine()).toBeNull()
        await up(at(3 * ROW + 5))
        expect(doneCount()).toBe(0)
        expect(lore()[3].folder).toBe('K')
        expect(comments()).toEqual(['F', 'Row 0', 'Row 1', 'Row 2', 'Row 3', 'Row 4'])
    })
})

describe('L7c: a change that keeps the visible row count still ends the drag', () => {
    test('an in-place folder edit under an expanded folder removes the line and the release writes nothing', async () => {
        await mountList([folderRow('K', 'F'), ...rowsOf(5)])
        await click(inRow('f:K', 'studio-lore-row-chevron'))
        pump(2)
        await settle()
        down(handle('@1'), at(ROW + 20))
        move(at(3 * ROW + 5))
        expect(dropLine()).not.toBeNull()
        // F is expanded, so the edited row stays visible and the row count is unchanged.
        lore()[3].folder = 'K'
        flushSync()
        expect(dropLine()).toBeNull()
        await up(at(3 * ROW + 5))
        expect(doneCount()).toBe(0)
        expect(lore()[3].folder).toBe('K')
        expect(comments()).toEqual(['F', 'Row 0', 'Row 1', 'Row 2', 'Row 3', 'Row 4'])
    })
})

describe('L8: a tap, a cancel and Escape write nothing', () => {
    test('a tap on the handle writes nothing, shows no refusal and moves no focus', async () => {
        await mountList(rowsOf(5))
        const before = document.activeElement
        down(handle('@0'), at(20))
        await up(at(20))
        expect(doneCount()).toBe(0)
        expect(part('studio-lore-refusal')).toBeNull()
        expect(document.activeElement).toBe(before)
        expect(announce()).toBe('')
    })

    test('pointercancel ends the drag without a step', async () => {
        await mountList(rowsOf(5))
        down(handle('@0'), at(20))
        move(at(3 * ROW + 5))
        expect(dropLine()).not.toBeNull()
        document.body.dispatchEvent(ptr('pointercancel', at(3 * ROW + 5)))
        flushSync()
        expect(dropLine()).toBeNull()
        await up(at(3 * ROW + 5))
        expect(comments()).toEqual(['Row 0', 'Row 1', 'Row 2', 'Row 3', 'Row 4'])
        expect(doneCount()).toBe(0)
    })

    test('Escape ends the drag, writes nothing and reaches no listener beyond the window', async () => {
        await mountList(rowsOf(5))
        const seen = vi.fn()
        document.addEventListener('keydown', seen)
        try {
            down(handle('@0'), at(20))
            move(at(3 * ROW + 5))
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
            flushSync()
            expect(seen).not.toHaveBeenCalled()
            expect(dropLine()).toBeNull()
            await up(at(3 * ROW + 5))
            expect(doneCount()).toBe(0)
            expect(comments()).toEqual(['Row 0', 'Row 1', 'Row 2', 'Row 3', 'Row 4'])
        } finally {
            document.removeEventListener('keydown', seen)
        }
    })
})

describe('L9: handles by row kind', () => {
    test('entries, folders and links have one; rows that are not entries and a keyless folder have none', async () => {
        await mountList([row(0), folderRow('K', 'F'), { ...row(2), mode: 'child' }, null, 'x', { ...folderRow('K9', 'G'), key: undefined }])
        const kinds = parts('studio-lore-row').map((element) => [element.dataset.kind, element.querySelector('[data-part="studio-lore-drag-handle"]') !== null])
        expect(kinds).toEqual([['entry', true], ['folder', true], ['link', true], ['nonEntry', false], ['nonEntry', false], ['nonEntry', false]])
    })

    test('the golden mixed list offers a handle only on its two entries', async () => {
        await mountList(clone(golden.mixedRows.globalLore))
        expect(parts('studio-lore-drag-handle')).toHaveLength(2)
    })
})

describe('L10: shared ids and duplicate folder keys', () => {
    test('the dragged object moves, and the position is announced from the landing', async () => {
        await mountList([{ ...row(0), id: 'X' }, row(1), { ...row(2), id: 'X' }])
        down(handle('@2'), at(2 * ROW + 20))
        move(at(ROW + 5))
        await up(at(ROW + 5))
        expect(comments()).toEqual(['Row 0', 'Row 2', 'Row 1'])
        expect(doneCount()).toBe(1)
        expect(announce()).toBe(language.studioLoreMoved(2, 3))
    })

    test('the second folder with a key is never highlighted and offers no drop into it', async () => {
        await mountList([row(0), folderRow('K', 'F1'), folderRow('K', 'F2')])
        down(handle('@0'), at(20))
        move(at(2 * ROW + ROW / 2))
        expect(intoRows()).toHaveLength(0)
        expect(dropLine()).toBeNull()
        await up(at(2 * ROW + ROW / 2))
        expect(doneCount()).toBe(0)
        down(handle('@0'), at(20))
        move(at(ROW + ROW / 2))
        expect(intoRows().map((element) => element.dataset.rowKey)).toEqual(['@1'])
        document.body.dispatchEvent(ptr('pointercancel', at(ROW + ROW / 2)))
        flushSync()
    })
})

describe('L12: the handle is not a control', () => {
    test('every handle is out of the tab order, hidden from the accessibility tree and unnamed', async () => {
        await mountList(rowsOf(5))
        const handles = parts('studio-lore-drag-handle')
        expect(handles).toHaveLength(5)
        for (const button of handles) {
            expect(button.tabIndex).toBe(-1)
            expect(button.getAttribute('aria-hidden')).toBe('true')
            expect(button.hasAttribute('aria-label')).toBe(false)
        }
        const root = part('studio-lore-list')
        if (root === null) throw new Error('no list root')
        const found = controls(root)
        for (const button of handles) expect(found).not.toContain(button)
    })
})

describe('L14: dirty marking', () => {
    test('a drop marks the save as many times as the menu Move down', async () => {
        await mountList(rowsOf(5))
        marks.count = 0
        await openMenuOf('@0')
        await choose('studio-lore-move-down')
        const menuMarks = marks.count
        expect(menuMarks).toBeGreaterThan(0)
        expect(comments()).toEqual(['Row 1', 'Row 0', 'Row 2', 'Row 3', 'Row 4'])
        marks.count = 0
        down(handle('@1'), at(ROW + 20))
        move(at(3 * ROW + 5))
        await up(at(3 * ROW + 5))
        expect(comments()).toEqual(['Row 1', 'Row 2', 'Row 0', 'Row 3', 'Row 4'])
        expect(marks.count).toBe(menuMarks)
    })
})

describe('D1: the cost of resolving a drop over 2000 rows', () => {
    test('diagnostic: 200 pointer moves over a long list with folders end with the drag cancelled and no write', async () => {
        const rows: Entry[] = []
        for (let index = 0; index < 2000; index++) rows.push(index % 50 === 0 ? folderRow(`K${index}`, `F${index}`) : row(index))
        await mountList(rows)
        down(handle('@1'), at(20))
        const started = performance.now()
        for (let step = 0; step < 200; step++) move(at(40 + step * 7))
        const elapsed = performance.now() - started
        console.info(`D1: 200 moves over 2000 rows took ${elapsed.toFixed(1)} ms`)
        document.body.dispatchEvent(ptr('pointercancel', at(40)))
        flushSync()
        expect(doneCount()).toBe(0)
    })
})
