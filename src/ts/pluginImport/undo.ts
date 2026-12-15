import { language } from '../../lang'
import { alertNormal, alertToast } from '../alert'
import { markBootWrite } from '../bootWindow'
import { charMetaEntry, clearImportMarker, editCharMeta } from '../characterMeta'
import type { ImportSource } from '../characterMeta'
import { restoreInProgress } from '../drive/restoreInProgress'
import { removeImportedModulePresets } from '../process/modulePresets'
import type { ModulePreset, ModulePresetDefaultSet } from '../process/modulePresets'
import { refreshModules } from '../process/modules'
import { removeImportedPersonaSets } from '../process/personaModuleSets'
import type { PersonaModuleSet } from '../process/personaModuleSets'
import { editPluginAliases } from '../plugins/pluginMeta'
import { isModuleStub } from '../storage/moduleStub'
import { uniqueIdHandles } from '../storage/store2/codec/modules'
import { sameJsonValue } from '../storage/store2/codec/normalize'
import type { ModuleEntry } from '../storage/store2/format'
import { slotIsRecordedStub } from '../storage/store2/moduleStubMatch'
import { getResidency } from '../storage/store2/residencyActive'
import { DBState } from '../stores.svelte'
import { applyFolderOps, folderOpAtTarget, invertFolderOp } from '../studio/assets/folderCodec'
import type { AssetFolderDoc, FolderOp } from '../studio/assets/folderCodec'
import { moduleSlotsWithId } from '../studio/edit/assetSetters'
import type { UndoAction, UndoOutcome } from '../toast/toastHost.svelte'
import type { LiveFullOwner, OwnerRef } from './ownerAccess'
import { ownerPass, productionRunDeps, releaseRunLock, storedFolderDoc, takeRunLock } from './run'
import type { Built, RunDeps } from './run'

/**
 * Undo of one plugin import run. It reverts only what the run wrote and only where the value is still the one the run
 * wrote: a memo or thumbnail edited since stays, a folder entry changed since stays. It never touches `dismissed`.
 */

/** What a run wrote, in the form Undo needs to take it back. */
export interface UndoRecord {
    /** `[chaId, memo as stored]`. */
    memos: [string, string][]
    /** `[chaId, thumbnail path]`. */
    thumbs: [string, string][]
    /** The `done` markers the run set, with the time it set. */
    done: { source: ImportSource, at: number }[]
    /** The folder ops written into each owner, in order. */
    folders: { ref: OwnerRef, name: string, ops: FolderOp[] }[]
    /** `[plugin name, display name as stored]`. Absent on a record that wrote none. */
    aliases?: [string, string][]
    /** The database object the run wrote to; Undo refuses once it is replaced. Absent on a record that writes nothing to it. */
    root?: object
    /** The module presets the module-manager import added, as stored. */
    modulePresets?: ModulePreset[]
    /** The device defaults that import set. */
    presetDefaults?: ModulePresetDefaultSet[]
    /** The persona module sets that import added, as stored. */
    personaSets?: PersonaModuleSet[]
    /**
     * The module rows that import added. `entry` is the acknowledged module entry the commit that stored the row produced;
     * null when no commit confirmed the row, and such a row is never removed. `enabledRemoved` is whether the import took
     * the id out of `enabledModules`.
     */
    moduleRows?: { id: string, name: string, entry: ModuleEntry | null, enabledRemoved: boolean }[]
}

/** Reverts the meta items in one batch. A field changed since the import is left as it is. */
function revertMeta(record: UndoRecord): void {
    editCharMeta(DBState.db, (batch) => {
        for (const [chaId, memo] of record.memos) {
            if (charMetaEntry(DBState.db, chaId)?.memo === memo) {
                batch.setMemo(chaId, '')
            }
        }
        for (const [chaId, path] of record.thumbs) {
            if (charMetaEntry(DBState.db, chaId)?.thumb === path) {
                batch.setThumb(chaId, null)
            }
        }
    })
    for (const { source, at } of record.done) {
        clearImportMarker(DBState.db, source, 'done', at)
    }
    const aliases = record.aliases ?? []
    if (aliases.length > 0) {
        // One new root; an unreadable value is left as it is, like the memos.
        editPluginAliases(DBState.db, (list) => {
            for (const [name, alias] of aliases) {
                const at = list.findIndex((entry) => entry.name === name)
                if (at >= 0 && list[at].alias === alias) {
                    list.splice(at, 1)
                }
            }
        })
    }
}

/**
 * The inverse of an owner's ops, last first, each applied only where the stored value still holds that op's result. Nothing
 * applied means nothing to write.
 */
function revertBuilder(ops: readonly FolderOp[]): (live: LiveFullOwner) => Built<number> {
    return (live) => {
        let running: unknown = storedFolderDoc(live)
        let doc: AssetFolderDoc | null = null
        let applied = 0
        for (let at = ops.length - 1; at >= 0; at--) {
            if (!folderOpAtTarget(running, ops[at])) {
                continue
            }
            const result = applyFolderOps(running, [invertFolderOp(ops[at])])
            if (result.ok === false) {
                continue
            }
            doc = result.doc
            running = result.doc ?? undefined
            applied++
        }
        if (applied === 0) {
            return { value: 0, change: { kind: 'none' } }
        }
        return { value: applied, change: doc === null ? { kind: 'remove' } : { kind: 'set', doc } }
    }
}

/** Whether the recorded row is still exactly what the import stored, judged in one synchronous step by store entry identity. */
function rowUnchanged(row: NonNullable<UndoRecord['moduleRows']>[number], live: ReadonlySet<string>): boolean {
    const residency = getResidency()
    if (row.entry === null || residency === null) {
        return false
    }
    const handle = `${row.id}#0`
    const held = moduleSlotsWithId(DBState.db.modules, row.id)
    if (held.length !== 1 || DBState.db.enabledModules.includes(row.id)) {
        return false
    }
    const current = residency.moduleEntryOf(handle)
    if (current === null || !sameJsonValue(current, row.entry)) {
        return false
    }
    try {
        const slot = held[0].module
        return isModuleStub(slot) ? slotIsRecordedStub(slot, current) : residency.moduleVerdict(slot, handle, live).verdict === 'clean'
    } catch {
        return false
    }
}

/**
 * Takes back what the module-manager import wrote, in one synchronous stretch, and returns the names it kept. Presets and
 * sets leave only while unchanged. A row leaves only while it is the stored row the import recorded; a stale id the import
 * took out of `enabledModules` comes back only for a row this Undo removed.
 */
function revertModuleManager(record: UndoRecord): string[] {
    const kept: string[] = []
    const presets = record.modulePresets ?? []
    const defaults = record.presetDefaults ?? []
    if (presets.length > 0 || defaults.length > 0) {
        kept.push(...removeImportedModulePresets(DBState.db, presets, defaults).kept)
    }
    const sets = record.personaSets ?? []
    if (sets.length > 0) {
        // A persona is named by its display name; one no longer present can only be named by its id.
        kept.push(...removeImportedPersonaSets(DBState.db, sets).kept.map((personaId) => {
            const name = DBState.db.personas?.find((persona) => persona?.id === personaId)?.name
            return typeof name === 'string' && name !== '' ? name : personaId
        }))
    }
    const rows = record.moduleRows ?? []
    if (rows.length === 0) {
        return kept
    }
    const modules = DBState.db.modules
    const live = uniqueIdHandles(modules.map((slot) => ({ id: typeof slot?.id === 'string' ? slot.id : '' })))
    // Every row is judged before any is removed, so one removal cannot change another's verdict.
    const removable = rows.filter((row) => rowUnchanged(row, live))
    for (const row of rows) {
        if (!removable.includes(row)) {
            kept.push(row.name)
        }
    }
    if (removable.length === 0) {
        return kept
    }
    markBootWrite()
    const positions = removable.map((row) => moduleSlotsWithId(modules, row.id)[0].index).sort((left, right) => right - left)
    for (const position of positions) {
        modules.splice(position, 1)
    }
    for (const row of removable) {
        if (row.enabledRemoved && !DBState.db.enabledModules.includes(row.id)) {
            DBState.db.enabledModules.push(row.id)
        }
    }
    refreshModules()
    return kept
}

/** The folder job: the same per-owner loop as the run, with the same exits. Owners it cannot revert are named at the end. */
async function revertFolders(record: UndoRecord, controller: AbortController, deps: RunDeps, keptNames: readonly string[]): Promise<void> {
    const notUndone: string[] = [...keptNames]
    try {
        for (let at = 0; at < record.folders.length; at++) {
            const target = record.folders[at]
            if (controller.signal.aborted) {
                notUndone.push(...record.folders.slice(at).map((entry) => entry.name))
                break
            }
            const result = await ownerPass<number>(target.ref, controller.signal, deps, revertBuilder(target.ops))
            if (result.kind === 'skip') {
                notUndone.push(target.name)
            }
            const stop = result.kind === 'stop' ? result.stop : result.kind === 'skip' ? result.stop : null
            if (stop !== null) {
                notUndone.push(...record.folders.slice(at + 1).map((entry) => entry.name))
                break
            }
        }
    } finally {
        releaseRunLock(controller)
    }
    if (notUndone.length > 0) {
        alertNormal(language.pluginImportNotUndone(notUndone.join(', ')))
    } else {
        alertToast(language.pluginImportUndone)
    }
}

export function undoAction(record: UndoRecord, deps: RunDeps = productionRunDeps()): UndoAction {
    return {
        id: 'plugin-import',
        failedText: language.pluginImportUndoFailed,
        run(): UndoOutcome {
            // The lock is taken first and synchronously: a run in progress is never reverted underneath.
            const controller = takeRunLock()
            if (controller === null) {
                return { ok: false, text: language.pluginImportUndoFailed }
            }
            // A restore replaces the database under the record, and a replaced database holds none of what it names.
            if (restoreInProgress() || (record.root !== undefined && DBState.db !== record.root)) {
                releaseRunLock(controller)
                return { ok: false, text: language.pluginImportUndoFailed }
            }
            let kept: string[]
            try {
                revertMeta(record)
                kept = revertModuleManager(record)
                deps.commit.requestSaveNow()
            } catch (error) {
                releaseRunLock(controller)
                throw error
            }
            if (record.folders.length === 0) {
                releaseRunLock(controller)
                return kept.length === 0 ? { ok: true, text: language.pluginImportUndone } : { ok: true, text: language.pluginImportNotUndone(kept.join(', ')) }
            }
            // The toast gives `run` a short time, so the revert of the folders, which waits for commits, runs on.
            void revertFolders(record, controller, deps, kept).catch(() => {
                alertNormal(language.pluginImportUndoFailed)
            })
            return { ok: true, text: language.pluginImportUndoStarted }
        },
    }
}
