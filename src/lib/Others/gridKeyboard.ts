import { describePosition, keyboardMove, type MoveDirection, type PositionInfo } from '../SideBars/railKeyboard'
import { buildItems, type RailEntry } from '../SideBars/railLayout'
import { refKey, type ItemRef, type MemberRef, type OrderEntry } from '../SideBars/sidebarOrder'
import type { GridEntry } from './charListOrder'
import type { CharRow } from './charListRows'

/**
 * The Grid's keys, decided from its tiles without the DOM: the plain keys that move focus between tiles
 * (`gridFocusTarget`), and Alt+Left and Alt+Right on a focused tile in edit mode, decided from the tiles and the saved
 * order alone (no DOM). The Grid's tiles become the rail's layout items, so the one-place move is
 * exactly the sidebar's `keyboardMove` and writes what `moveToGap` writes for the same gap. Rail items
 * are keyed by `refKey` of the order entry, never by the tile key: `keyboardMove` finds its source by
 * `refKey`, so a tile-keyed item would never be found. A tile without an order entry is not an item and
 * cannot move.
 */

/** Alt+ArrowRight moves a tile toward the end of the order, Alt+ArrowLeft toward the start. */
export function directionOfKey(key: string): MoveDirection | null {
    if (key === 'ArrowRight') {
        return 'down'
    }
    if (key === 'ArrowLeft') {
        return 'up'
    }
    return null
}

/**
 * The tile that `key` moves focus to from the tile `from`: the same tile at an end of the grid, null for a key
 * that does not move focus or a tile that is not listed. Left and Right follow the reading order across rows; Home
 * and End go to the first and last tile. Up and Down go one row and PageUp and PageDown `pageRows` rows, stopping at
 * the first and last row, to the tile nearest in x: rows are centred, so a tile's x is its distance from the
 * middle of its row, not its index. Of two tiles equally near, the earlier one is taken.
 */
export function gridFocusTarget(rows: readonly CharRow[], from: string, key: string, pageRows: number): string | null {
    const rowIndex = rows.findIndex((row) => row.cards.includes(from))
    if (rowIndex < 0) {
        return null
    }
    const cards = rows[rowIndex].cards
    const column = cards.indexOf(from)
    const inRow = (index: number): string => {
        const target = rows[Math.max(0, Math.min(index, rows.length - 1))].cards
        if (target === cards) {
            return from
        }
        const nearest = Math.ceil(column - (cards.length - 1) / 2 + (target.length - 1) / 2 - 0.5)
        return target[Math.max(0, Math.min(nearest, target.length - 1))]
    }
    switch (key) {
        case 'ArrowLeft':
            return cards[column - 1] ?? rows[rowIndex - 1]?.cards.at(-1) ?? from
        case 'ArrowRight':
            return cards[column + 1] ?? rows[rowIndex + 1]?.cards[0] ?? from
        case 'ArrowUp':
            return inRow(rowIndex - 1)
        case 'ArrowDown':
            return inRow(rowIndex + 1)
        case 'PageUp':
            return inRow(rowIndex - pageRows)
        case 'PageDown':
            return inRow(rowIndex + pageRows)
        case 'Home':
            return rows[0].cards[0]
        case 'End':
            return rows[rows.length - 1].cards.at(-1) ?? from
        default:
            return null
    }
}

/**
 * The rail entries of the tiles shown: every tile with an order entry, a folder tile carrying the
 * member tiles that follow it. A closed folder shows no member tiles, and the layout adds gaps for the
 * members of an open folder only.
 */
export function gridRailEntries(entries: readonly GridEntry[]): RailEntry[] {
    const result: RailEntry[] = []
    let members: { ref: MemberRef, key: string }[] | null = null
    let ownerKey: string | null = null
    for (const entry of entries) {
        const ref = entry.ref
        if (ref === null) {
            continue
        }
        if (ref.kind === 'member') {
            if (members !== null && ownerKey === refKey(ref.folder)) {
                members.push({ ref, key: refKey(ref) })
            }
            continue
        }
        const mine: { ref: MemberRef, key: string }[] = []
        members = ref.kind === 'folder' ? mine : null
        ownerKey = ref.kind === 'folder' ? refKey(ref) : null
        result.push({ ref, key: refKey(ref), open: entry.kind === 'folder' && entry.open, members: mine })
    }
    return result
}

/** The tile that stands for `ref` now, or null. */
export function tileKeyOfRef(entries: readonly GridEntry[], ref: ItemRef): string | null {
    const wanted = refKey(ref)
    return entries.find((entry) => entry.ref !== null && refKey(entry.ref) === wanted)?.key ?? null
}

export type GridKeyMove =
    /** The tile is unknown or has no order entry: handled, nothing happens. */
    | { kind: 'ignore' }
    /** No gap is left in that direction. */
    | { kind: 'edge', dir: MoveDirection }
    /** The move would remove the folder of a sole visible member; `folderName` is the folder tile's name. */
    | { kind: 'refuse-sole', folderName: string }
    /** The source passed an identical duplicate: nothing is written, focus goes to `ref`. */
    | { kind: 'focus', ref: ItemRef, info: PositionInfo | null }
    /** The new order and the moved entry's ref in it. */
    | { kind: 'move', order: OrderEntry[], ref: ItemRef, info: PositionInfo | null }

/**
 * What one place in `dir` does to the tile `tileKey`. `isVisible` says which chaIds have a tile (the
 * live characters); a folder whose last visible member would leave is refused, as in the rail.
 */
export function gridKeyMove(entries: readonly GridEntry[], order: readonly OrderEntry[], tileKey: string, dir: MoveDirection, isVisible: (id: string) => boolean): GridKeyMove {
    const source = entries.find((entry) => entry.key === tileKey)?.ref ?? null
    if (source === null) {
        return { kind: 'ignore' }
    }
    const items = buildItems(gridRailEntries(entries))
    const result = keyboardMove(order, items, source, dir, isVisible)
    if (result === null) {
        return { kind: 'edge', dir }
    }
    if (result.kind === 'refuse-sole') {
        const wanted = refKey(result.folder)
        const owner = entries.find((entry): entry is Extract<GridEntry, { kind: 'folder' }> => entry.kind === 'folder' && entry.key === wanted)
        return { kind: 'refuse-sole', folderName: owner?.name ?? '' }
    }
    if (result.kind === 'focus') {
        return { kind: 'focus', ref: result.ref, info: describePosition(order, items, result.ref, isVisible) }
    }
    return { kind: 'move', order: result.order, ref: result.ref, info: describePosition(result.order, items, result.ref, isVisible) }
}
