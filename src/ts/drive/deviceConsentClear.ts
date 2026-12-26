import { language } from 'src/lang'
import { alertNormalWait, waitUnreadNotice } from '../alert'
import { clearWorkspaceStdioApprovalsForRestore } from '../process/mcp/stdioApproval'
import { clearToolGrantsForRestore, type KeptSealedClear } from '../process/mcp/toolGrants'
import { clearFolderConsentForRestore } from '../process/mcp/folder/folderConsent'
import { clearGrantHistoryForRestore } from '../process/mcp/folder/folderGrantHistory'
import { clearScriptApprovalsForRestore } from '../process/mcp/scriptApprovals'
import { clearReadGrantsForRestore } from '../process/mcp/appdata/appDataReadGrants'

/**
 * The device-local consent a `.bin` import clears (D-06): the six stores a `.rtb` restore also clears. A `.bin` carries none
 * of them, so an import that replaces the profile must not leave approvals made for the profile it replaces. The clear runs
 * after every question the import asks and before its commit; this file never touches a restore point (D-19).
 *
 * Each store's seal is settled once the commit's end is known, by `settleDeviceConsent`:
 * - a page import that lands keeps every seal until the reload; a boot install releases the cleared stores and keeps a failed
 *   one sealed for the page's life; boot reclassify, blocked and exit keep every seal;
 * - a refused or cancelled import releases every seal, since the page goes on and the stores are what they are;
 * - an end that cannot be told (unconfirmed, a throw) keeps every seal.
 */

export type ConsentStore = 'tool-approvals' | 'program-approvals' | 'folder-links' | 'grant-history' | 'script-approvals' | 'read-permissions'

export type StoreClear =
    | { store: ConsentStore, state: 'cleared', release: () => void, removed: boolean, kept: string | null }
    | { store: ConsentStore, state: 'failed', detail: string, release: () => void }

export type ImportConsentClear = {
    stores: readonly StoreClear[]
    /** Set by the first `settleDeviceConsent`; a later settle neither releases a seal nor returns a notice. */
    settled: boolean
}

export type ImportClearStep = { store: ConsentStore, clear: () => Promise<KeptSealedClear> }

/** The `.rtb` order: tool grants, workspace stdio, folder links, grant history, script approvals, read permissions. Each keeps its seal on failure. */
export const DEFAULT_IMPORT_CLEARS: readonly ImportClearStep[] = [
    { store: 'tool-approvals', clear: () => clearToolGrantsForRestore({ onFailure: 'keep-sealed' }) },
    { store: 'program-approvals', clear: () => clearWorkspaceStdioApprovalsForRestore({ onFailure: 'keep-sealed' }) },
    { store: 'folder-links', clear: () => clearFolderConsentForRestore({ onFailure: 'keep-sealed' }) },
    { store: 'grant-history', clear: () => clearGrantHistoryForRestore({ onFailure: 'keep-sealed' }) },
    { store: 'script-approvals', clear: () => clearScriptApprovalsForRestore({ onFailure: 'keep-sealed' }) },
    { store: 'read-permissions', clear: () => clearReadGrantsForRestore({ onFailure: 'keep-sealed' }) },
]

/**
 * Runs the clears one after the other, each awaited before the next starts, so every write has landed before the import's
 * commit. A failed store never skips a later one (MC-223). Never rejects.
 */
export async function clearDeviceConsentForImport(clears: readonly ImportClearStep[] = DEFAULT_IMPORT_CLEARS): Promise<ImportConsentClear> {
    const stores: StoreClear[] = []
    for (const step of clears) {
        try {
            const result = await step.clear()
            stores.push(result.ok === false
                ? { store: step.store, state: 'failed', detail: result.detail, release: result.release }
                : { store: step.store, state: 'cleared', release: result.release, removed: result.removed, kept: result.kept ?? null })
        } catch (error) {
            console.error('Import: Failed to clear the device consent:', error)
            stores.push({ store: step.store, state: 'failed', detail: error instanceof Error ? error.message : String(error), release: () => {} })
        }
    }
    return { stores, settled: false }
}

export type ImportConsentOutcome =
    | 'page-landed'
    | 'page-unconfirmed'
    | 'page-refused'
    | 'page-threw'
    | 'boot-installed'
    | 'boot-cancelled'
    | 'boot-kept'
    | 'boot-threw'

function nameOf(store: ConsentStore): string {
    switch (store) {
        case 'tool-approvals':
            return language.binImportConsent.toolApprovals
        case 'program-approvals':
            return language.binImportConsent.programApprovals
        case 'folder-links':
            return language.binImportConsent.folderLinks
        case 'grant-history':
            return language.binImportConsent.grantHistory
        case 'script-approvals':
            return language.binImportConsent.scriptApprovals
        case 'read-permissions':
            return language.binImportConsent.readPermissions
    }
}

function listOf(stores: readonly StoreClear[]): string {
    return stores.map((entry) => `- ${nameOf(entry.store)}`).join('\n')
}

/**
 * Applies the seal table once: which seals lift and which notices the person owes, in the order to show them. The caller shows
 * the notices after it has handled the end itself. A second call for the same clear changes nothing.
 */
export function settleDeviceConsent(clear: ImportConsentClear, outcome: ImportConsentOutcome): { notices: string[] } {
    if (clear.settled) {
        return { notices: [] }
    }
    clear.settled = true
    const failedAll = clear.stores.filter((entry) => entry.state === 'failed')
    // The history store has no seal and is not an approval, so the shared "off until restart" wrappers do not describe it.
    const failed = failedAll.filter((entry) => entry.store !== 'grant-history')
    const historyFailed = failedAll.some((entry) => entry.store === 'grant-history')
    const removed = clear.stores.filter((entry) => entry.state === 'cleared' && entry.removed)
    const stdioKept = clear.stores.find((entry): entry is Extract<StoreClear, { state: 'cleared' }> =>
        entry.store === 'program-approvals' && entry.state === 'cleared' && entry.kept !== null)
    const notices: string[] = []
    const failedNotice = (text: (items: string) => string) => {
        if (failed.length > 0) {
            notices.push(text(listOf(failed)))
        }
    }
    const historyNotice = () => {
        if (historyFailed) {
            notices.push(language.binImportConsent.historyNotCleared)
        }
    }
    const stdioNotice = () => {
        if (stdioKept !== undefined && stdioKept.kept !== null) {
            notices.push(language.alerts.mcpStdioApprovalsNotCleared(stdioKept.kept))
        }
    }
    const releaseAll = () => {
        for (const entry of clear.stores) {
            entry.release()
        }
    }
    const removedNotice = () => {
        if (removed.length > 0) {
            notices.push(language.binImportConsent.clearedNotImported(listOf(removed)))
        }
    }
    switch (outcome) {
        case 'page-landed':
            failedNotice(language.binImportConsent.notClearedPage)
            historyNotice()
            stdioNotice()
            break
        case 'page-unconfirmed':
            failedNotice(language.binImportConsent.notClearedBoot)
            historyNotice()
            break
        case 'page-refused':
            releaseAll()
            removedNotice()
            break
        case 'page-threw':
        case 'boot-threw':
            notices.push(language.binImportConsent.offUntilRestart)
            break
        case 'boot-installed':
            for (const entry of clear.stores) {
                if (entry.state === 'cleared') {
                    entry.release()
                }
            }
            failedNotice(language.binImportConsent.notClearedBoot)
            historyNotice()
            stdioNotice()
            break
        case 'boot-cancelled':
            releaseAll()
            removedNotice()
            break
        case 'boot-kept':
            break
    }
    return { notices }
}

/**
 * Shows each notice and waits for it to be read. It waits on `waitUnreadNotice` first, which returns at once when no notice is
 * on screen and never blocks on a `wait` alert, so a message the import has just shown is closed before the next one appears.
 */
export async function showConsentNotices(notices: readonly string[]): Promise<void> {
    if (notices.length === 0) {
        return
    }
    await waitUnreadNotice()
    for (const notice of notices) {
        await alertNormalWait(notice)
    }
}
