// The lorebook clipboard of the Studio: what Copy took, held until Paste. Invariant: it holds plain JSON copies and never
// a live row, so an edit of the source after Copy cannot change what Paste writes. Copied rows carry no `folder`: a paste
// lands at the end of the list, outside any folder.
import type { ObjEntry } from '../history/objectListOps'
import { isFolderRow, isLinkRow, isLoreRow, subtreeIndexes } from './loreListModel'
import { plainRow } from './loreListOps'

export interface LoreClipboardSource {
    kind: 'character' | 'module' | 'chat'
    /** The character the rows came from; for a chat, the character that holds the chat. Null for a module. */
    chaId: string | null
    label: string
}

export interface LoreClipboard {
    entries: readonly ObjEntry[]
    source: LoreClipboardSource
}

let holder = $state.raw<LoreClipboard | null>(null)

export function readLoreClipboard(): LoreClipboard | null {
    return holder
}

export function setLoreClipboard(clipboard: LoreClipboard): void {
    holder = clipboard
}

export function clearLoreClipboard(): void {
    holder = null
}

/**
 * Plain copies of the entries at `indexes`, in list order. A folder row stands for the entries inside it at any depth and
 * is not itself copied; child links and elements that are not objects are skipped. Every copy has `folder` removed.
 */
export function copyLoreEntries(rows: readonly unknown[], indexes: readonly number[]): ObjEntry[] {
    const picked = new Set<number>()
    for (const index of indexes) {
        for (const i of subtreeIndexes(rows, index)) picked.add(i)
    }
    const copies: ObjEntry[] = []
    for (const index of [...picked].sort((a, b) => a - b)) {
        const row = rows[index]
        if (!isLoreRow(row) || isFolderRow(row) || row.mode === 'folder' || isLinkRow(row)) continue
        const copy = plainRow(row)
        if (copy === null) continue
        delete copy.folder
        copies.push(copy)
    }
    return copies
}

/** Copy: puts the selected rows on the clipboard and returns how many entries it holds; an empty selection keeps the old clipboard. */
export function copyLoreRows(rows: readonly unknown[], indexes: readonly number[], source: LoreClipboardSource): number {
    const entries = copyLoreEntries(rows, indexes)
    if (entries.length === 0) return 0
    holder = { entries, source }
    return entries.length
}
