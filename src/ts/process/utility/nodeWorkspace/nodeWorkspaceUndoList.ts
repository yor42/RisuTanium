import type { FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'
import { isSchedRunId } from '../schedules/schedTools'
import { nodeWorkspaceCanon, nodeWorkspaceScopeKey } from './nodeWorkspaceAddress'

/**
 * The pure parts of an assistant's Undo list. This file imports no engine module (`FolderUndoItem` is a type), so a page that
 * never opens the list does not load the folder undo engine.
 */

/** The journal workspace id and the folder root of an assistant's Node workspace; null when `assistantId` is not a lowercase UUID. */
export function nodeWorkspaceUndoAddress(assistantId: string): { ws: string, canon: string } | null {
    const ws = nodeWorkspaceScopeKey(assistantId)
    const canon = nodeWorkspaceCanon(assistantId)
    return ws === null || canon === null ? null : { ws, canon }
}

export type UndoListRow =
    | { kind: 'single', item: FolderUndoItem }
    /** `replyable` is a display hint (some item can be undone); the controller's pre-check decides on press. */
    | { kind: 'group', run: string, items: FolderUndoItem[], replyable: boolean }

/** A change a scheduled run made. An Undo's own entry is never one, whatever its run id. */
export function isScheduledItem(item: FolderUndoItem): boolean {
    return !item.isUndo && item.run !== null && isSchedRunId(item.run)
}

/**
 * Rows of the listing in its own (newest first) order. An Undo's own entries and entries without a run are always single rows:
 * an Undo carries a run of its own, and offering "Undo this reply" on it would re-apply the Undo. The other items are grouped by
 * `run`, adjacent or not; a group sits where its newest item is and keeps the listing order inside. A run with one listed item is a
 * single row, because a reply button and the step's own Undo would name the same change, unless the run is in `olderGone` (older
 * changes are known gone) and the item can be undone: then the reply button asks first about the lost changes (MC-16314).
 */
export function groupUndoByRun(items: readonly FolderUndoItem[], olderGone: ReadonlySet<string> = new Set()): UndoListRow[] {
    const counts = new Map<string, number>()
    for (const item of items) {
        if (!item.isUndo && item.run !== null) {
            counts.set(item.run, (counts.get(item.run) ?? 0) + 1)
        }
    }
    const rows: UndoListRow[] = []
    const emitted = new Set<string>()
    for (const item of items) {
        const run = item.run
        if (item.isUndo || run === null || ((counts.get(run) ?? 0) < 2 && !(olderGone.has(run) && item.undoable === 'yes'))) {
            rows.push({ kind: 'single', item })
            continue
        }
        if (emitted.has(run)) {
            continue
        }
        emitted.add(run)
        const members = items.filter((other) => !other.isUndo && other.run === run)
        rows.push({ kind: 'group', run, items: members, replyable: members.some((member) => member.undoable === 'yes') })
    }
    return rows
}
