// The change log writer for the per-character meta (`characterMeta.ts`): one row `[time, kind]` per user-visible event on a
// character or group. It only calls the T2 writer, so every write goes through the reactive `DBState.db`, never a snapshot copy.
//
// - A row records that an event happened, never its content: no name, text or id beyond the entry's own `chaId`.
// - An unreadable meta or a missing slot is skipped silently: an event-driven append has no notice path.
// - Nothing here may break the event it describes: a failed append is logged to the console and swallowed.
// - There is no timer and no count; the log is bounded by the writer's `LOG_MAX`.

import { DBState } from './stores.svelte'
import { editCharMeta, type CharMetaEntry } from './characterMeta'
import { parseOwnerKey } from './studio/history/ownerPhase'

export const LOG_KINDS = ['import', 'new', 'dup', 'update', 'avatar', 'trash', 'restore'] as const
export type LogKind = typeof LOG_KINDS[number]

export interface LogRowView { time: number, kind: LogKind | 'other', count?: number }

/**
 * Appends one row per id in a single meta edit. It never calls `markBootWrite`: the sites that can run inside the boot window
 * (import, duplicate, card update) already mark, and a trash or restore event needs no mark of its own.
 */
function appendRows(chaIds: readonly string[], kind: LogKind): void {
    try {
        if (chaIds.length === 0) {
            return
        }
        editCharMeta(DBState.db, (batch) => {
            for (const chaId of chaIds) {
                batch.appendLog(chaId, kind)
            }
        })
    } catch (error) {
        console.error(error)
    }
}

export function logChange(chaId: string, kind: LogKind): void {
    appendRows([chaId], kind)
}

export function logChanges(chaIds: readonly string[], kind: LogKind): void {
    appendRows(chaIds, kind)
}

/** A Studio portrait change: only a character owner has an avatar row; chat, module and session owners add none. */
export function logOwnerAvatar(owner: string): void {
    const parsed = parseOwnerKey(owner)
    if (parsed !== null && parsed.kind === 'character') {
        logChange(parsed.chaId, 'avatar')
    }
}

function isKnownKind(kind: string): kind is LogKind {
    return (LOG_KINDS as readonly string[]).includes(kind)
}

/** The rows for display, newest first (ties: the later-appended row first). Unknown kinds show as 'other'; malformed rows are skipped. */
export function logRows(entry: Readonly<CharMetaEntry> | undefined): LogRowView[] {
    const log: unknown = entry?.log
    if (!Array.isArray(log)) {
        return []
    }
    const rows: { at: number, view: LogRowView }[] = []
    log.forEach((row: unknown, at: number) => {
        if (!Array.isArray(row) || (row.length !== 2 && row.length !== 3)) {
            return
        }
        const [time, kind, count] = row as unknown[]
        if (typeof time !== 'number' || !Number.isFinite(time) || typeof kind !== 'string') {
            return
        }
        const view: LogRowView = { time, kind: isKnownKind(kind) ? kind : 'other' }
        if (row.length === 3) {
            if (typeof count !== 'number' || !Number.isFinite(count)) {
                return
            }
            view.count = count
        }
        rows.push({ at, view })
    })
    rows.sort((a, b) => (b.view.time - a.view.time) || (b.at - a.at))
    return rows.map((row) => row.view)
}
