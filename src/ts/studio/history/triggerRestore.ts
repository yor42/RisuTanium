// The restore rule of the trigger list (MC-4114): what Restore from History does with a deleted trigger item against
// the live list. Pure: it reads the item, the live rows and whether the list is absent, and returns the drafts and ops
// the one obj-restore site plans, or the refusal kind. It never classifies a row's content to accept an item: a `list`
// item restores into any live list, a `v1` or `v2` item only into a live list of the same span.

import { checkTriggerModeKept, isSeamHoldable, liveSpanOf, modeOfRows } from '../scriptMode'
import type { ObjDeletedItem, ObjDraft, ObjInsertOp, ObjItemEntry } from './objectListOps'

export type TriggerRestoreResult =
    | { ok: true; removes: ObjDraft[]; inserts: ObjInsertOp[] }
    | { ok: false; kind: 'unreadable' | 'modeDiffers' | 'modeWouldChange' }

// `rows` is the live list (null when the owner does not hold it as a list) and `absent` says the owner holds no
// property at all. `newId` mints the id of the item the replaced rows become; it is called once, and only when a `list`
// item replaces a non-empty live list.
export function triggerRestoreRule(
    item: ObjDeletedItem,
    rows: readonly unknown[] | null,
    absent: boolean,
    newId: (() => string) | undefined,
): TriggerRestoreResult {
    const span = item.span
    if (rows === null || span === undefined) {
        return { ok: false, kind: 'unreadable' }
    }
    const inserts: ObjInsertOp[] = []
    const insertAt = (index: number, k: number, entry: ObjItemEntry): void => {
        inserts.push({
            op: 'objInsert',
            list: item.list,
            index,
            entry: entry.entry,
            counts: entry.counts,
            deletedId: item.id,
            span,
            ...(absent && k === 0 ? { created: true as const } : {}),
        })
    }
    if (span === 'list') {
        if (!rows.every(isSeamHoldable)) {
            return { ok: false, kind: 'unreadable' }
        }
        const removes: ObjDraft[] = []
        if (rows.length > 0) {
            if (newId === undefined) {
                return { ok: false, kind: 'unreadable' }
            }
            const replaced = newId()
            for (let index = rows.length - 1; index >= 0; index--) {
                removes.push({ op: 'objRemove', list: item.list, index, deletedId: replaced, span: 'list' })
            }
        }
        // The live list is empty once the removes ran, so each row goes back at its old index or the end.
        item.entries.forEach((entry, k) => insertAt(Math.min(entry.index, k), k, entry))
        return { ok: true, removes, inserts }
    }
    if (liveSpanOf(rows) !== span) {
        return { ok: false, kind: 'modeDiffers' }
    }
    item.entries.forEach((entry, k) => insertAt(Math.min(entry.index, rows.length + k), k, entry))
    const after = rows.slice()
    for (const op of inserts) {
        after.splice(op.index, 0, op.entry)
    }
    if (!checkTriggerModeKept(rows, after, modeOfRows(rows))) {
        return { ok: false, kind: 'modeWouldChange' }
    }
    return { ok: true, removes: [], inserts }
}
