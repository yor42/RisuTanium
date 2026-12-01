import type { MarkerHeads } from './adapter'
import { deletedDaysAgo, listedMarkers, pointsOf } from './core'
import type { IndexRow, PointKind } from './layout'
import type { RestorePointResult } from './restorePoint'
import type { RestoreFromTrashResult } from './trashRestore'

/**
 * The pure view model of the restore-points sheet and the Recently deleted section: what to list, in which order,
 * and which text key answers each outcome. No DOM and no language module: components resolve a key with `language`.
 */

export type PresetKeepLabelKey =
    | 'presetPointKindFirstChange'
    | 'presetPointKindQuiet'
    | 'presetPointKindManual'
    | 'presetPointKindBeforeRestore'
    | 'presetPointKindBeforeImport'
    | 'presetPointKindOther'

export type PresetKeepNoticeKey =
    | 'presetRestored'
    | 'presetRestorePointSaved'
    | 'presetRestoreFailed'
    | 'presetRestorePointSaveFailed'
    | 'presetRestorePointGone'
    | 'presetKeepUnavailable'
    | 'presetKeepUnreadable'
    | 'presetTrashInList'
    | 'presetTrashGone'
    | 'presetTrashRestoreFailed'
    | 'presetKeepDeleteFailed'
    | 'studioRefusalPresetGone'

/** A confirm that was answered no. */
export type Cancelled = { ok: false; reason: 'cancelled' }

export type RestorePointOutcome = RestorePointResult | Cancelled
export type ManualOutcome =
    | { ok: true }
    | { ok: false; reason: 'notLoaded' | 'gone' | 'unavailable' | 'unreadable' | 'failed' }
export type TrashRestoreOutcome = RestoreFromTrashResult
export type DeleteOutcome =
    | { ok: true }
    | { ok: false; reason: 'unavailable' | 'notLoaded' | 'unreadable' | 'failed' | 'cancelled' }
export type ListFailure = { ok: false; reason: 'unavailable' | 'notLoaded' | 'unreadable' | 'failed' }

export const KIND_LABEL = {
    firstChange: 'presetPointKindFirstChange',
    quiet: 'presetPointKindQuiet',
    manual: 'presetPointKindManual',
    beforeRestore: 'presetPointKindBeforeRestore',
    beforeImport: 'presetPointKindBeforeImport',
} as const satisfies Record<PointKind, PresetKeepLabelKey>

/** The label of a point kind; a kind this build does not know reads as a generic restore point. */
export function kindLabelKey(kind: string): PresetKeepLabelKey {
    return Object.hasOwn(KIND_LABEL, kind) ? KIND_LABEL[kind as PointKind] : 'presetPointKindOther'
}

export interface PointItem {
    n: number
    at: number
    kind: string
    labelKey: PresetKeepLabelKey
}

/** The points of one preset, newest `n` first. */
export function pointItems(rows: readonly IndexRow[], pid: string): PointItem[] {
    return pointsOf(rows, pid).map((row) => ({ n: row.n, at: row.at, kind: row.kind, labelKey: kindLabelKey(row.kind) }))
}

/** The ids of the deleted presets that are not live, in index order. */
export function listedPids(rows: readonly IndexRow[], liveIds: ReadonlySet<string>): string[] {
    return listedMarkers(rows, liveIds).map((row) => row.pid)
}

export interface TrashItem {
    pid: string
    /** The stored name; null when the marker holds none (shown as an unnamed preset). */
    name: string | null
    /** The marker value is one this build cannot read: it is listed but cannot be restored. */
    unreadable: boolean
    deletedAt: number
    daysAgo: number
}

/** The deleted presets that are not live, newest `deletedAt` first; the later index wins a tie. */
export function trashItems(rows: readonly IndexRow[], liveIds: ReadonlySet<string>, heads: MarkerHeads, now: number): TrashItem[] {
    return listedMarkers(rows, liveIds)
        .map((row, at) => ({ row, at }))
        .sort((a, b) => b.row.deletedAt - a.row.deletedAt || b.at - a.at)
        .map(({ row }) => ({
            pid: row.pid,
            name: heads.names.get(row.pid) ?? null,
            unreadable: heads.unreadable.has(row.pid),
            deletedAt: row.deletedAt,
            daysAgo: deletedDaysAgo(now, row.deletedAt),
        }))
}

type Notice = PresetKeepNoticeKey | null

const RESTORE_POINT_NOTICE = {
    notLoaded: 'presetKeepUnavailable',
    unavailable: 'presetKeepUnavailable',
    gone: 'studioRefusalPresetGone',
    pointGone: 'presetRestorePointGone',
    failed: 'presetRestoreFailed',
    cancelled: null,
} as const satisfies Record<Extract<RestorePointOutcome, { ok: false }>['reason'], Notice>

const TRASH_RESTORE_NOTICE = {
    notLoaded: 'presetKeepUnavailable',
    unavailable: 'presetKeepUnavailable',
    inList: 'presetTrashInList',
    gone: 'presetTrashGone',
    unreadable: 'presetKeepUnreadable',
    failed: 'presetTrashRestoreFailed',
} as const satisfies Record<Extract<TrashRestoreOutcome, { ok: false }>['reason'], Notice>

const MANUAL_NOTICE = {
    notLoaded: 'presetKeepUnavailable',
    unavailable: 'presetKeepUnavailable',
    gone: 'studioRefusalPresetGone',
    unreadable: 'presetKeepUnreadable',
    failed: 'presetRestorePointSaveFailed',
} as const satisfies Record<Extract<ManualOutcome, { ok: false }>['reason'], Notice>

const LIST_NOTICE = {
    unavailable: 'presetKeepUnavailable',
    notLoaded: 'presetKeepUnavailable',
    failed: 'presetKeepUnavailable',
    unreadable: 'presetKeepUnreadable',
} as const satisfies Record<ListFailure['reason'], Notice>

const DELETE_NOTICE = {
    unavailable: 'presetKeepUnavailable',
    notLoaded: 'presetKeepUnavailable',
    unreadable: 'presetKeepUnreadable',
    failed: 'presetKeepDeleteFailed',
    cancelled: null,
} as const satisfies Record<Extract<DeleteOutcome, { ok: false }>['reason'], Notice>

export function restorePointNotice(result: RestorePointOutcome): Notice {
    return result.ok === false ? RESTORE_POINT_NOTICE[result.reason] : 'presetRestored'
}

export function trashRestoreNotice(result: TrashRestoreOutcome): Notice {
    return result.ok === false ? TRASH_RESTORE_NOTICE[result.reason] : 'presetRestored'
}

export function manualNotice(result: ManualOutcome): Notice {
    return result.ok === false ? MANUAL_NOTICE[result.reason] : 'presetRestorePointSaved'
}

export function listNotice(result: ListFailure): PresetKeepNoticeKey {
    return LIST_NOTICE[result.reason]
}

/** A confirmed delete says nothing; a failure or a refusal does. */
export function deleteNotice(result: DeleteOutcome): Notice {
    return result.ok === false ? DELETE_NOTICE[result.reason] : null
}
