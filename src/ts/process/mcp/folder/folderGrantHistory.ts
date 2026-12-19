import type { KeptSealedClear, KeptSealedOptions, ToolGrantsClear } from '../toolGrants'

/**
 * The restore's clear of the history of assistant folder grants: the undo journal entries of grant writes (with their copies)
 * and the grant decision entries of the approval log. Workspace journal entries and every other audit entry stay.
 *
 * Both halves are always attempted, so one that fails never leaves the other's history behind. An unreadable or newer file
 * fails its half and its bytes are kept (MC-350, MC-13513). There is no seal: the folder clear that runs first seals the
 * grants, so a write or an undo that is still under way finds its barrier down after its entry was appended and removes it
 * itself. `release` is a no-op, kept so the step has the shape of the other clears.
 */
export async function clearGrantHistoryForRestore(): Promise<ToolGrantsClear>
export async function clearGrantHistoryForRestore(options: KeptSealedOptions): Promise<KeptSealedClear>
export async function clearGrantHistoryForRestore(options?: KeptSealedOptions): Promise<ToolGrantsClear | KeptSealedClear> {
    const release = () => {}
    const failures: string[] = []
    let removed = false
    try {
        const { clearGrantFolderUndo } = await import('./folderUndo')
        const journal = await clearGrantFolderUndo()
        if (journal.ok === false) {
            failures.push(journal.detail)
        } else {
            removed = removed || journal.removed
        }
    } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
    }
    try {
        const { clearGrantAudit } = await import('../toolAudit')
        const audit = await clearGrantAudit()
        if (audit.ok === false) {
            failures.push(audit.detail)
        } else {
            removed = removed || audit.removed
        }
    } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
    }
    if (failures.length > 0) {
        const detail = failures.join('; ')
        return options === undefined ? { ok: false, detail } : { ok: false, detail, release }
    }
    return options === undefined ? { ok: true, release } : { ok: true, release, removed }
}
