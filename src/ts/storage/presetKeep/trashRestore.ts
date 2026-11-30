import { DBState } from '../../stores.svelte'
import { liveIdSet } from './core'
import { keepStoreWithin } from './deleteFlow'

export type RestoreFromTrashResult =
    | { ok: true; id: string }
    | { ok: false; reason: 'notLoaded' | 'inList' | 'unavailable' | 'gone' | 'unreadable' | 'failed' }

/**
 * Puts a deleted preset back at the end of the list. The marker stays in the store (a restore only stamps it), so
 * a failed save of the database cannot lose it. The list is judged after the stamp commits, not before: the
 * early checks only spare a store round trip. The restored preset is not made active and its credential fields
 * are the blanks the marker holds. A folder or hotkey slot that another change took meanwhile is dropped.
 */
export async function restoreFromTrash(pid: string): Promise<RestoreFromTrashResult> {
    const early = liveIdSet(DBState.db.botPresets)
    if (early === null) {
        return { ok: false, reason: 'notLoaded' }
    }
    if (early.has(pid)) {
        return { ok: false, reason: 'inList' }
    }
    const store = await keepStoreWithin()
    if (!store) {
        return { ok: false, reason: 'unavailable' }
    }
    let stamped: Awaited<ReturnType<typeof store.stampRestore>>
    try {
        stamped = await store.stampRestore({ pid, now: Date.now() })
    } catch {
        return { ok: false, reason: 'failed' }
    }
    if (stamped.ok === false) {
        return { ok: false, reason: stamped.reason }
    }
    const db = DBState.db
    const live = liveIdSet(db.botPresets)
    if (live === null) {
        return { ok: false, reason: 'notLoaded' }
    }
    if (live.has(pid)) {
        return { ok: false, reason: 'inList' }
    }
    const restored = stamped.preset
    if (restored.folderId !== undefined && !(db.presetFolders ?? []).some((folder) => folder.id === restored.folderId)) {
        delete restored.folderId
    }
    if (restored.slot !== undefined && db.botPresets.some((preset) => preset?.slot === restored.slot)) {
        delete restored.slot
    }
    const presets = db.botPresets
    presets.push(restored)
    db.botPresets = presets
    return { ok: true, id: pid }
}
