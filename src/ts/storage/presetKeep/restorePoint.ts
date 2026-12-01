import { DBState } from '../../stores.svelte'
import { flushStudioFields } from '../../studio/fieldFlush'
import { withdrawOpenPresetId } from '../../studio/edit/openPresetForm.svelte'
import { savedPresetFor, setPreset, type botPreset } from '../database.svelte'
import { rebaselineActivePreset, releaseVisitFirstChange, takeVisitFirstChange } from '../presetSlotSync.svelte'
import { cancelQuiet, clearStudio } from './autoState'
import { liveIdSet, type CaptureEntry } from './core'
import { keepStoreWithin, resolveKeepTarget } from './deleteFlow'
import { PRESET_FIELD_CLASS, type PresetFieldClass } from './fieldClass'
import { pointEntry } from './overwriteHook'

export type RestorePointResult =
    | { ok: true }
    | { ok: false; reason: 'notLoaded' | 'gone' | 'unavailable' | 'pointGone' | 'failed' }

/** A key a restore writes: every key but identity and credentials; a key this build does not know counts as a setting. */
export function restorable(key: string): boolean {
    const kind = (PRESET_FIELD_CLASS as Readonly<Record<string, PresetFieldClass | undefined>>)[key]
    return kind !== 'meta' && kind !== 'secret'
}

/**
 * Puts the preset's content back to the stored point `n`. Only the id and the point's values cross an await; the target,
 * its active state and its content are resolved again after each one.
 *
 * Order: the point is read first; then, in one synchronous block, held Studio text is flushed, the pre-restore state
 * (and, for the active preset, the visit's first-change point) is snapshotted and the strict capture is started; the slot
 * is written only after that capture committed. A failed capture writes nothing and frees the visit's first-change flag.
 * Text typed while the capture is pending is dropped by the form gate, and an edit made then is overwritten without a
 * point.
 */
export async function restorePresetPoint(pid: string, n: number): Promise<RestorePointResult> {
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
    let point: Awaited<ReturnType<typeof store.readPoint>>
    try {
        point = await store.readPoint(pid, n)
    } catch {
        return { ok: false, reason: 'failed' }
    }
    if (point === null) {
        return { ok: false, reason: 'pointGone' }
    }

    // One synchronous block after the last wait: held Studio text lands in the slot before it is snapshotted.
    flushStudioFields('leave')
    const db = DBState.db
    const target = resolveKeepTarget(db, pid)
    if (target === null) {
        return { ok: false, reason: 'gone' }
    }
    const take = target.active ? takeVisitFirstChange(pid) : null
    const before = target.active ? savedPresetFor(db, target.slot) : target.slot
    const liveIds = liveIdSet(db.botPresets) ?? new Set<string>()
    const now = Date.now()
    const entries: CaptureEntry[] = []
    if (take !== null) {
        entries.push({ ...pointEntry('firstChange', take.copy), skipIfSame: true })
    }
    entries.push(pointEntry('beforeRestore', before))
    let kept = false
    try {
        const result = await store.capture(entries, { now, liveIds, protect: [{ pid, n }], strict: true })
        kept = result.ok
    } catch {
        kept = false
    }
    if (!kept) {
        if (take !== null) {
            releaseVisitFirstChange(take.token)
        }
        return { ok: false, reason: 'failed' }
    }

    // One synchronous block: the slot write, the form gate and the working copy move together.
    const live = DBState.db
    const resolved = resolveKeepTarget(live, pid)
    if (resolved === null) {
        return { ok: false, reason: 'gone' }
    }
    withdrawOpenPresetId(pid)
    const slot: botPreset = resolved.slot
    for (const [key, value] of Object.entries(point.slot)) {
        if (restorable(key)) {
            Reflect.set(slot, key, value)
        }
    }
    for (const key of Object.keys(slot)) {
        if (restorable(key) && !Object.hasOwn(point.slot, key)) {
            Reflect.deleteProperty(slot, key)
        }
    }
    if (resolved.active) {
        setPreset(live, slot)
        rebaselineActivePreset()
    }
    // The strict beforeRestore point already holds the state a pending quiet point would keep.
    cancelQuiet(pid)
    clearStudio(pid)
    return { ok: true }
}
