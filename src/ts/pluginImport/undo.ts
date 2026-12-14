import { language } from '../../lang'
import { alertNormal, alertToast } from '../alert'
import { charMetaEntry, clearImportMarker, editCharMeta } from '../characterMeta'
import type { ImportSource } from '../characterMeta'
import { editPluginAliases } from '../plugins/pluginMeta'
import { DBState } from '../stores.svelte'
import { applyFolderOps, folderOpAtTarget, invertFolderOp } from '../studio/assets/folderCodec'
import type { AssetFolderDoc, FolderOp } from '../studio/assets/folderCodec'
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

/** The folder job: the same per-owner loop as the run, with the same exits. Owners it cannot revert are named at the end. */
async function revertFolders(record: UndoRecord, controller: AbortController, deps: RunDeps): Promise<void> {
    const notUndone: string[] = []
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
            try {
                revertMeta(record)
                deps.commit.requestSaveNow()
            } catch (error) {
                releaseRunLock(controller)
                throw error
            }
            if (record.folders.length === 0) {
                releaseRunLock(controller)
                return { ok: true, text: language.pluginImportUndone }
            }
            // The toast gives `run` a short time, so the revert of the folders, which waits for commits, runs on.
            void revertFolders(record, controller, deps).catch(() => {
                alertNormal(language.pluginImportUndoFailed)
            })
            return { ok: true, text: language.pluginImportUndoStarted }
        },
    }
}
