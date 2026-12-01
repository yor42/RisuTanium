import { PRESET_WORKING_FIELDS } from '../../drive/rtb/settingsFields'
import { planSettingsMerge, type DeviceLists, type SettingsRead } from '../../drive/rtb/settingsPayload'
import type { JsonObject } from '../blockFrame'
import { savedPresetFor, type botPreset, type Database } from '../database.svelte'
import { PRESET_LOCK_FIELDS, lockedGroups, type LockHost } from '../presetLocks'
import { plainObject, sameJsonValue, toPlainJson } from '../store2/codec/normalize'
import { liveIdSet, type CaptureEntry } from './core'
import { keepStoreWithin } from './deleteFlow'
import { pointEntry } from './overwriteHook'
import { restorable } from './restorePoint'

export type ImportKeepResult = 'ok' | 'failed'

/** The preset without its identity and credentials, as plain JSON: what a merge may change. */
function contentOf(preset: botPreset): JsonObject {
    const plain = plainObject(preset, 'preset')
    const content: JsonObject = {}
    for (const [key, value] of Object.entries(plain)) {
        if (restorable(key)) {
            content[key] = value
        }
    }
    return content
}

/** Whether the file's working field `field` differs from the device's, a field that cannot be read counting as different. */
function fieldDiffers(read: SettingsRead, db: Database, field: typeof PRESET_WORKING_FIELDS[number]): boolean {
    try {
        return !sameJsonValue(read.fields[field], toPlainJson(db[field]))
    } catch {
        return true
    }
}

/** The lock state after the file is applied: the device's lock fields overlaid with the ones the file carries. */
function lockHostAfter(read: SettingsRead, db: Database): LockHost {
    const host: Record<string, unknown> = {}
    for (const field of PRESET_LOCK_FIELDS) {
        host[field] = field in read.fields ? read.fields[field] : db[field]
    }
    return host as LockHost
}

/**
 * The device presets a settings merge would change, as before-import entries in list order: the pre-import state of each.
 *
 * (i) A same-id preset the merge replaces with different content (secrets and identity left out). The active entry is
 * judged by the state the merge's own first step saves into it.
 * (ii) The preset that stays active when the file's top-level working fields reach its slot through the next save pass:
 * the file carries a working field that differs from the device's and lies outside every group locked now or after
 * the import. It may capture more than the merge changes, never less. The file's own selection of another preset leaves
 * the active slot unwritten, and a file with no preset list leaves (i) empty.
 */
export function changedPresets(lists: () => DeviceLists, read: SettingsRead, db: () => Database): CaptureEntry[] {
    const device = lists()
    const list: botPreset[] = Array.isArray(device.botPresets) ? [...device.botPresets] : []
    const live = db()
    const active = device.botPresetsId
    const activeNamesSlot =
        Number.isInteger(active) && active >= 0 && active < list.length && typeof list[active]?.id === 'string'
    if (activeNamesSlot) {
        // The merge saves the working settings into the active slot first, so the file's lists replace that state.
        list[active] = savedPresetFor(live, list[active])
    }
    const plan = planSettingsMerge({ ...device, botPresets: list }, read)
    const found = new Map<number, CaptureEntry>()
    if (plan.botPresets !== undefined) {
        for (let index = 0; index < list.length; index++) {
            const before = list[index]
            const merged = plan.botPresets[index]
            if (typeof before?.id !== 'string' || merged === before) {
                continue
            }
            if (!sameJsonValue(contentOf(before), contentOf(merged))) {
                found.set(index, pointEntry('beforeImport', before))
            }
        }
    }
    if (activeNamesSlot && !found.has(active) && (plan.selectedIndex === undefined || plan.selectedIndex === active)) {
        const lockedKeys = new Set<string>([
            ...lockedGroups(live).flatMap((group) => group.dbKeys),
            ...lockedGroups(lockHostAfter(read, live)).flatMap((group) => group.dbKeys),
        ])
        const reaches = PRESET_WORKING_FIELDS.some(
            (field) => field in read.fields && !lockedKeys.has(field) && fieldDiffers(read, live, field),
        )
        if (reaches) {
            found.set(active, pointEntry('beforeImport', list[active]))
        }
    }
    return [...found.entries()].sort(([a], [b]) => a - b).map(([, entry]) => entry)
}

/**
 * Keeps the changed presets as before-import points, in one strict batch, before the merge writes anything. 'ok' when
 * nothing changes (no wait, no store call) or the batch committed; 'failed' when the store is unavailable, the batch is
 * refused or rejected, or the set cannot be computed. The set is computed again after the wait, so a preset that changed
 * or went away meanwhile is judged as it is then. Only the first 100 entries of a larger set are kept (the store's cap).
 */
export async function keepBeforeImport(read: SettingsRead, lists: () => DeviceLists, db: () => Database): Promise<ImportKeepResult> {
    try {
        if (changedPresets(lists, read, db).length === 0) {
            return 'ok'
        }
        const store = await keepStoreWithin()
        if (!store) {
            return 'failed'
        }
        const entries = changedPresets(lists, read, db)
        if (entries.length === 0) {
            return 'ok'
        }
        const result = await store.capture(entries, {
            now: Date.now(),
            liveIds: liveIdSet(db().botPresets) ?? new Set<string>(),
            protect: [],
            strict: true,
        })
        return result.ok ? 'ok' : 'failed'
    } catch {
        return 'failed'
    }
}
