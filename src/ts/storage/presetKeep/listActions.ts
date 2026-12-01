import { language } from '../../../lang'
import { fillLang } from '../../../lang/fill'
import { alertConfirm } from '../../alert'
import { recordCaughtError } from '../../caughtErrors'
import { DBState } from '../../stores.svelte'
import { flushStudioFields } from '../../studio/fieldFlush'
import { savedPresetFor } from '../database.svelte'
import { releaseVisitFirstChange, takeVisitFirstChange } from '../presetSlotSync.svelte'
import type { MarkerHeads, PresetKeepStore } from './adapter'
import { liveIdSet, type CaptureEntry } from './core'
import { keepStoreWithin, resolveKeepTarget } from './deleteFlow'
import type { IndexRow } from './layout'
import { pointEntry } from './overwriteHook'
import { restorePresetPoint } from './restorePoint'
import { restoreFromTrash } from './trashRestore'
import {
    listedPids,
    pointItems,
    type DeleteOutcome,
    type ListFailure,
    type ManualOutcome,
    type PointItem,
    type RestorePointOutcome,
    type TrashItem,
    type TrashRestoreOutcome,
} from './view'

/**
 * The glue between the restore-points sheet, the Recently deleted section and the keep store. Every function carries only
 * ids (and a point number) across an await and resolves the preset again after each one; a throw answers `failed`.
 * A delete runs only after its confirm was answered yes, and its target list is computed after that answer.
 */

export type PointListResult = { ok: true; items: PointItem[] } | ListFailure
export type TrashListResult = { ok: true; rows: IndexRow[]; heads: MarkerHeads } | ListFailure

export async function readPointList(pid: string): Promise<PointListResult> {
    try {
        const store = await keepStoreWithin()
        if (!store) {
            return { ok: false, reason: 'unavailable' }
        }
        const index = await store.readIndex()
        if (!index.ok) {
            return { ok: false, reason: 'unreadable' }
        }
        return { ok: true, items: pointItems(index.rows, pid) }
    } catch {
        return { ok: false, reason: 'failed' }
    }
}

/**
 * The deleted presets: the index rows and the names the markers hold. `purge` first removes the markers past the
 * retention, and only once the preset list is loaded (an unloaded list would make every id look absent).
 */
export async function openTrashList(opts: { purge: boolean }): Promise<TrashListResult> {
    try {
        const store = await keepStoreWithin()
        if (!store) {
            return { ok: false, reason: 'unavailable' }
        }
        const live = liveIdSet(DBState.db.botPresets)
        if (live === null) {
            return { ok: false, reason: 'notLoaded' }
        }
        if (opts.purge) {
            try {
                await store.purge({ now: Date.now(), liveIds: live })
            } catch (error) {
                recordCaughtError('presetKeep.listPurge', error)
            }
        }
        const index = await store.readIndex()
        if (!index.ok) {
            return { ok: false, reason: 'unreadable' }
        }
        const heads = await store.readMarkerNames(listedPids(index.rows, liveIdSet(DBState.db.botPresets) ?? live))
        return { ok: true, rows: index.rows, heads }
    } catch {
        return { ok: false, reason: 'failed' }
    }
}

/**
 * Stores a manual point of the preset as it is now, always (no equality skip). The held Studio text is flushed, the pre-edit
 * point of the visit is taken and the strict capture is started in one synchronous block; a failed capture frees the flag.
 */
export async function saveManualPoint(pid: string): Promise<ManualOutcome> {
    if (liveIdSet(DBState.db.botPresets) === null) {
        return { ok: false, reason: 'notLoaded' }
    }
    if (resolveKeepTarget(DBState.db, pid) === null) {
        return { ok: false, reason: 'gone' }
    }
    const store = await keepStoreWithin()
    if (!store) {
        return { ok: false, reason: 'unavailable' }
    }
    let take: ReturnType<typeof takeVisitFirstChange> = null
    let pending: ReturnType<typeof store.capture>
    try {
        flushStudioFields('leave')
        const db = DBState.db
        const target = resolveKeepTarget(db, pid)
        if (target === null) {
            return { ok: false, reason: 'gone' }
        }
        take = target.active ? takeVisitFirstChange(pid) : null
        const slot = target.active ? savedPresetFor(db, target.slot) : target.slot
        const entries: CaptureEntry[] = []
        if (take !== null) {
            entries.push({ ...pointEntry('firstChange', take.copy), skipIfSame: true })
        }
        entries.push(pointEntry('manual', slot))
        pending = store.capture(entries, { now: Date.now(), liveIds: liveIdSet(db.botPresets) ?? new Set<string>(), protect: [], strict: true })
    } catch {
        if (take !== null) {
            releaseVisitFirstChange(take.token)
        }
        return { ok: false, reason: 'failed' }
    }
    let outcome: ManualOutcome
    try {
        const result = await pending
        outcome = result.ok ? { ok: true } : { ok: false, reason: 'unreadable' }
    } catch {
        outcome = { ok: false, reason: 'failed' }
    }
    if (!outcome.ok && take !== null) {
        releaseVisitFirstChange(take.token)
    }
    return outcome
}

function nameOrUnnamed(name: string | undefined | null): string {
    return typeof name === 'string' && name !== '' ? name : language.unnamedPreset
}

/** Asks, then restores the point; the name asked about is the preset's live name. */
export async function confirmRestorePoint(pid: string, n: number, timeText: string): Promise<RestorePointOutcome> {
    const target = resolveKeepTarget(DBState.db, pid)
    if (target === null) {
        return { ok: false, reason: 'gone' }
    }
    const question = fillLang(language.presetRestorePointConfirm, { name: nameOrUnnamed(target.slot.name), time: timeText })
    if (!(await alertConfirm(question))) {
        return { ok: false, reason: 'cancelled' }
    }
    return restorePresetPoint(pid, n)
}

/** Asks, then deletes one point. A point that is already gone counts as deleted. */
export async function confirmDeletePoint(pid: string, n: number): Promise<DeleteOutcome> {
    const store = await keepStoreWithin()
    if (!store) {
        return { ok: false, reason: 'unavailable' }
    }
    if (!(await alertConfirm(language.presetRestorePointDeleteConfirm))) {
        return { ok: false, reason: 'cancelled' }
    }
    try {
        const result = await store.deletePoint({ pid, n })
        return result.ok ? { ok: true } : { ok: false, reason: 'unreadable' }
    } catch {
        return { ok: false, reason: 'failed' }
    }
}

/**
 * Deletes the markers (and points) of `pids` that the list showed and that are still not live, in one store call. The
 * live set and the target ids are computed here, after the confirm, so a preset restored meanwhile is never removed.
 */
async function deleteListed(store: PresetKeepStore, rows: readonly IndexRow[], only: string | null): Promise<DeleteOutcome> {
    const live = liveIdSet(DBState.db.botPresets)
    if (live === null) {
        return { ok: false, reason: 'notLoaded' }
    }
    const pids = listedPids(rows, live).filter((pid) => only === null || pid === only)
    if (pids.length === 0) {
        return { ok: true }
    }
    try {
        const result = await store.deleteMarkers({ pids, liveIds: live })
        return result.ok ? { ok: true } : { ok: false, reason: 'unreadable' }
    } catch {
        return { ok: false, reason: 'failed' }
    }
}

/** Asks, then deletes one deleted preset and its restore points for good. `rows` is the index the list last showed. */
export async function confirmDeleteForever(pid: string, name: string, rows: readonly IndexRow[]): Promise<DeleteOutcome> {
    const store = await keepStoreWithin()
    if (!store) {
        return { ok: false, reason: 'unavailable' }
    }
    if (!(await alertConfirm(fillLang(language.presetDeleteForeverConfirm, { name })))) {
        return { ok: false, reason: 'cancelled' }
    }
    return deleteListed(store, rows, pid)
}

/** Asks, then deletes every deleted preset the list showed. */
export async function confirmEmptyTrash(rows: readonly IndexRow[]): Promise<DeleteOutcome> {
    const store = await keepStoreWithin()
    if (!store) {
        return { ok: false, reason: 'unavailable' }
    }
    const liveNow = liveIdSet(DBState.db.botPresets)
    if (liveNow === null) {
        return { ok: false, reason: 'notLoaded' }
    }
    const count = listedPids(rows, liveNow).length
    if (count === 0) {
        return { ok: true }
    }
    if (!(await alertConfirm(language.presetTrashEmptyConfirm(count)))) {
        return { ok: false, reason: 'cancelled' }
    }
    return deleteListed(store, rows, null)
}

/** Restores a listed deleted preset. A marker value this build cannot read is refused without touching the store. */
export async function restoreListedTrash(item: TrashItem): Promise<TrashRestoreOutcome> {
    if (item.unreadable) {
        return { ok: false, reason: 'unreadable' }
    }
    return restoreFromTrash(item.pid)
}
