import { alertError, alertWait } from '../alert'
import { language } from 'src/lang'
import { Store2StalePageError } from '../storage/store2/backend/errors'
import type { Store2Backend, Store2Read } from '../storage/store2/backend/types'
import { IMPORT_REPLACES_BASE, type CommitRequest, type CommitResult, type Committer } from '../storage/store2/commit'
import { isKnownUnitType } from '../storage/store2/format'
import { baseManifestOf, type BaseManifest } from '../storage/store2/legacy/importTree'
import { omittedTailsOf, planRestore, RtbRestoreError, type RestorePlanInput, type RestoreRequest } from '../storage/store2/rtb/restoreBuild'
import { applySideAction, defaultSideBackends, type SideBackends, type SideRestoreResult } from './rtb/sideStores'
import { decodeBlock } from './rtb/unitBlocks'
import { RtbCouldNotReadError } from './rtb/rangeSource'
import { readEntry, readEntryOffMain, type PassInflater } from './rtb/zip64Reader'
import { liveBlockInflater } from './rtbBlockClient'
import { copyRtbEntries, landedFactsOf, withCopiedKept, type CopyEnd, type RtbCopyCause, type RtbCopyDeps, type RtbCopyPlan, type RtbInstallFacts } from './rtbRestoreCopy'
import { checkAuthoritativeBase, isRtbBusyAbort, rtbGuardedCommitter, type RestoreHold } from './rtbRestoreHold'
import { stageConnectionKeys } from './rtbRestoreFinish'
import { clearToolGrantsForRestore, type ToolGrantsClear } from '../process/mcp/toolGrants'
import { clearWorkspaceStdioApprovalsForRestore, type WorkspaceStdioClear } from '../process/mcp/stdioApproval'
import { clearFolderConsentForRestore } from '../process/mcp/folder/folderConsent'
import { clearGrantHistoryForRestore } from '../process/mcp/folder/folderGrantHistory'
import { clearScriptApprovalsForRestore } from '../process/mcp/scriptApprovals'
import { clearReadGrantsForRestore } from '../process/mcp/appdata/appDataReadGrants'
import { auditRestore } from '../process/mcp/toolAudit'
import { disarmSchedulesForRestore } from '../process/utility/schedules/scheduleRestoreClear'
import type { RestorePlan } from './rtbRestorePlan'
import type { Store2ImportRefusal } from './storeImport'

/**
 * The install stage of a `.rtb` restore (CHORE-128 S12a-2): after the copy, the file's units are re-read and checked
 * against what the verification saw (I0), the commit key is read again and the guards re-asked (I1, I2), the restore is
 * planned (I3), the saved tool approvals are cleared (MC-3415), the connection keys are staged, the plugin grants are cleared
 * (MC-2252), and the profile is committed (I4).
 *
 * `installRtbRestore` never rejects. Every throw outside a decided stop becomes an end: `unconfirmed` once the commit was called, because the
 * commit may have landed and the write lock must then stay closed; otherwise `stopped` with `write-failed`. The hold is
 * released on every end but `landed` (the finish stage releases that one), and the release runs before the end's message,
 * each in a `try` of its own, so neither can keep the other from running.
 *
 * Invariants:
 * - Once `commit()` was called, no path reaches `release(false)` except a busy abort thrown by the flip's guard and a
 *   result the committer reported as not written.
 * - The commit goes through `rtbGuardedCommitter(...).commit`, or `.commitHeld` on a Node page that holds its marker,
 *   never `commitStreamed`, so the busy check at the flip runs.
 * - A held marker is cleared on every end but `landed` (whose final write cleared it), before the hold is released, and
 *   a clear that throws never keeps the release from running.
 * - `side.connection-keys` is staged before the commit can land, after the guard and the plan. Staging before the commit
 *   only adds records, keyed by the file's envelopes, and never removes one. Every other side section, and the
 *   connection-keys `absent`/`newer` clear, runs after the commit landed; the finish never applies a connection-keys `restore`.
 * - The plugin grants are cleared after the guard, the plan and the staging, immediately before the commit, and not before.
 * - The armed reminders and scheduled runs are disarmed after the plan, before every other clear and the commit. A disarm
 *   that fails stops the restore with nothing replaced and nothing else cleared. Its seal is released on every `stopped` end
 *   and stays on after `landed` or `unconfirmed` until the page reloads.
 * - The saved tool approvals are cleared after the plan and the disarm, and before anything is staged or cleared. A clear that fails stops the
 *   restore with nothing replaced, before the plugin grants and the commit. The workspace stdio approvals, then the folder
 *   links, then the undo and log history of the assistant folder grants, then the script approvals and then the remembered
 *   read permissions are cleared right after, with the same stop. The history clear has no seal of its own; the folder clear before it already sealed the grants, so a write
 *   already past its last barrier check may still complete, and the history clear then removes its entry.
 *   Each seal is released on every `stopped` end and stays on after
 *   `landed` or `unconfirmed` until the page reloads.
 * - Every stop after the copy began names what the copy left on this device, unless its message already says so.
 */

export type RtbInstallCause =
    | RtbCopyCause
    | Store2ImportRefusal
    | 'base-moved'
    | 'declined'
    | 'damaged'
    | 'unconfirmed'
    | 'grants-unwritable'
    | 'stdio-approvals-unwritable'
    | 'folder-consent-unwritable'
    | 'grant-history-unwritable'
    | 'script-approvals-unwritable'
    | 'read-grants-unwritable'
    | 'schedule-arms-unwritable'

export type RtbInstallEnd =
    /** The commit landed; the hold is still held and the finish stage releases it. `staged` is the connection-keys staging done before the commit, null when that action is not a `restore`. `stdioApprovalsKept` names the approvals file that could not be read and was left untouched. */
    | { kind: 'landed', flushed: boolean | undefined, facts: RtbInstallFacts, staged: SideRestoreResult | null, stdioApprovalsKept?: string }
    /** The commit may or may not have landed; the hold is released with the write lock kept closed. */
    | { kind: 'unconfirmed', cause: RtbInstallCause, facts: RtbInstallFacts }
    /** Nothing was committed; the hold is released. */
    | { kind: 'stopped', outcome: 'nothing-replaced' | 'failed', cause: RtbInstallCause, facts: RtbInstallFacts }

/** The part of the plan this stage reads. */
export type RtbInstallPlan = RtbCopyPlan & Pick<RestorePlan, 'store2' | 'manifest' | 'target' | 'base' | 'side' | 'held'>

/** The calls the install makes outside the file; tests replace them to observe order and to keep the page out of it. */
export interface RtbInstallDeps {
    copy(plan: RtbInstallPlan, hold: RestoreHold): Promise<CopyEnd>
    /** Passed to the copy by the default `copy`. */
    copyDeps?: Partial<RtbCopyDeps>
    /** Replaces the installing wait, for a run that reports on the task card; the start-up restore passes none. */
    installing?(): void
    baseManifest(backend: Store2Backend, read: Store2Read): Promise<BaseManifest>
    planRestore(input: RestorePlanInput): RestoreRequest
    /** The facts of a landed end, built after the commit returned. */
    facts(copied: RtbInstallFacts): RtbInstallFacts
    sideBackends: SideBackends
    /** Disarms the reminders and scheduled runs and seals the arms, before every other clear; never rejects. */
    clearSchedules(): Promise<ToolGrantsClear>
    /** Clears the saved tool approvals and seals them (MC-3415); never rejects. */
    clearToolGrants(): Promise<ToolGrantsClear>
    /** Clears the saved workspace stdio approvals and seals them, right after the grants clear; never rejects. */
    clearStdioApprovals(): Promise<WorkspaceStdioClear>
    /** Clears the folder links of every workspace and seals them, right after the stdio clear; never rejects. Native calls only on the desktop. */
    clearFolderConsent(): Promise<ToolGrantsClear>
    /** Clears the undo and log history of assistant folder grants, right after the folder clear; no seal; never rejects. */
    clearGrantHistory(): Promise<ToolGrantsClear>
    /** Clears the script approvals and seals them, right after the grant history clear; never rejects. */
    clearScriptApprovals(): Promise<ToolGrantsClear>
    /** Clears the remembered read permissions and seals them, right after the script approvals clear; never rejects. */
    clearReadGrants(): Promise<ToolGrantsClear>
    /** Appends the restore's entry to the tool approval log, awaited; a failure is logged and never changes the end. */
    auditRestore(kind: 'restore' | 'restore-stopped'): Promise<boolean>
    error(text: string): void
    wait(text: string): void
}

function realInstallDeps(): Omit<RtbInstallDeps, 'copy'> {
    return {
        baseManifest: baseManifestOf,
        planRestore,
        facts: landedFactsOf,
        sideBackends: defaultSideBackends,
        clearSchedules: disarmSchedulesForRestore,
        clearToolGrants: clearToolGrantsForRestore,
        clearStdioApprovals: clearWorkspaceStdioApprovalsForRestore,
        clearFolderConsent: clearFolderConsentForRestore,
        clearGrantHistory: clearGrantHistoryForRestore,
        clearScriptApprovals: clearScriptApprovalsForRestore,
        clearReadGrants: clearReadGrantsForRestore,
        auditRestore,
        error: alertError,
        wait: alertWait,
    }
}

const PLUGIN_PERMISSIONS = 'side.plugin-permissions'

function emptyFacts(): RtbInstallFacts {
    return { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
}

/** The units of the file's blocks as the verification saw them, or the reason they are not. */
export async function rereadUnits(plan: Pick<RestorePlan, 'source' | 'index' | 'store2'>, makeInflater?: () => PassInflater): Promise<{ kind: 'ok', frames: Map<string, Uint8Array> } | { kind: 'changed', detail: string }> {
    const inflater = makeInflater?.() ?? null
    try {
        return await rereadBlocks(plan, inflater)
    } finally {
        // The worker ends with the re-read, whichever way it ends.
        inflater?.terminate()
    }
}

async function rereadBlocks(plan: Pick<RestorePlan, 'source' | 'index' | 'store2'>, inflater: PassInflater | null): Promise<{ kind: 'ok', frames: Map<string, Uint8Array> } | { kind: 'changed', detail: string }> {
    const frames = new Map<string, Uint8Array>()
    const seenTails = new Set<string>()
    for (const block of plan.store2.blocks) {
        const entry = plan.index.entry(block)
        const bytes = new Uint8Array(entry.uncompressedSize)
        let at = 0
        let overflowed = false
        const sink = (chunk: Uint8Array): void => {
            if (at + chunk.length > bytes.length) {
                overflowed = true
                return
            }
            bytes.set(chunk, at)
            at += chunk.length
        }
        try {
            const read = inflater === null
                ? await readEntry(plan.source, plan.index, block, sink)
                : await readEntryOffMain(plan.source, plan.index, block, inflater, () => {
                    at = 0
                    overflowed = false
                    return sink
                })
            if (read.ok === false || overflowed) {
                return { kind: 'changed', detail: `${entry.name} no longer reads as it did` }
            }
        } catch (error) {
            if (error instanceof RtbCouldNotReadError) {
                return { kind: 'changed', detail: error.message }
            }
            throw error
        }
        const decoded = decodeBlock(bytes, seenTails)
        if (decoded.kind === 'damaged') {
            return { kind: 'changed', detail: `${entry.name}: ${decoded.reason}` }
        }
        for (const unit of decoded.units) {
            const seen = plan.store2.tails.get(unit.tail)
            if (seen === undefined) {
                // A unit of a type this build does not know was never kept by the verification, and the plan never reaches it.
                if (isKnownUnitType(unit.type)) {
                    return { kind: 'changed', detail: `the unit ${unit.tail} was not there when the file was checked` }
                }
                continue
            }
            const crc = new DataView(unit.frame.buffer, unit.frame.byteOffset, unit.frame.byteLength).getUint32(unit.frame.length - 4, true)
            if (seen.type !== unit.type || seen.length !== unit.frame.length || seen.crc !== crc) {
                return { kind: 'changed', detail: `the unit ${unit.tail} differs from the one the file check saw` }
            }
            frames.set(unit.tail, unit.frame)
        }
    }
    for (const tail of plan.store2.tails.keys()) {
        if (!frames.has(tail)) {
            return { kind: 'changed', detail: `the unit ${tail} is no longer in the file` }
        }
    }
    return { kind: 'ok', frames }
}

/** Clears the plugin grants (MC-2252). A failure is handled here and named by the finish stage's own application of the same action. */
export async function clearPluginGrants(plan: Pick<RestorePlan, 'side'>, backends: SideBackends): Promise<void> {
    const item = plan.side.find((candidate) => candidate.action.id === PLUGIN_PERMISSIONS)
    try {
        const result = await applySideAction(item?.action ?? { kind: 'clear', id: PLUGIN_PERMISSIONS, status: 'absent' }, null, backends)
        if (result.status === 'write-failed') {
            console.error(result.message)
        }
    } catch (error) {
        console.error(error)
    }
}

interface Decided {
    end: RtbInstallEnd | null
    /** The error shown for a `stopped` end; null when the stage that stopped has already shown its own. */
    message: string | null
}

export async function installRtbRestore(plan: RtbInstallPlan, hold: RestoreHold, options: Partial<RtbInstallDeps> = {}): Promise<RtbInstallEnd> {
    const deps: RtbInstallDeps = { ...realInstallDeps(), copy: (copyPlan, copyHold) => copyRtbEntries(copyPlan, copyHold, options.copyDeps), ...options }
    let commitStarted = false
    let facts = emptyFacts()
    let staged: SideRestoreResult | null = null
    let scheduleSeal: (() => void) | null = null
    let grantsSeal: (() => void) | null = null
    let stdioSeal: (() => void) | null = null
    let folderSeal: (() => void) | null = null
    let historySeal: (() => void) | null = null
    let scriptSeal: (() => void) | null = null
    let readSeal: (() => void) | null = null
    let stdioKept: string | null = null
    const decided: Decided = { end: null, message: null }
    const stop = (outcome: 'nothing-replaced' | 'failed', cause: RtbInstallCause, text: string | null): RtbInstallEnd => {
        decided.message = text
        decided.end = { kind: 'stopped', outcome, cause, facts }
        return decided.end
    }
    const keptStop = (outcome: 'nothing-replaced' | 'failed', cause: RtbInstallCause, text: string): RtbInstallEnd => stop(outcome, cause, withCopiedKept(text))
    const unconfirmed = (): RtbInstallEnd => {
        decided.message = null
        decided.end = { kind: 'unconfirmed', cause: 'unconfirmed', facts }
        return decided.end
    }
    const fallback = (): RtbInstallEnd => commitStarted ? unconfirmed() : stop('failed', 'write-failed', language.restoreWriteFailed)
    const mapResult = (result: CommitResult): RtbInstallEnd => {
        switch (result.status) {
            case 'committed':
                decided.message = null
                decided.end = { kind: 'landed', flushed: result.flushed, facts: deps.facts(facts), staged, ...(stdioKept !== null ? { stdioApprovalsKept: stdioKept } : {}) }
                return decided.end
            case 'conflict':
            case 'unknown':
                return unconfirmed()
            case 'failed':
                console.error(result.cause)
                return result.cause instanceof Store2StalePageError
                    ? keptStop('failed', 'stale-page', language.restoreNotHappenedNotice)
                    : keptStop('failed', 'write-failed', language.internalBackupWriteFailed)
            case 'abandoned':
                console.error(result.cause ?? result.reason)
                return keptStop('failed', 'abandoned', language.store2ImportAbandoned)
            case 'refused':
                if (result.reason === 'marker-present') {
                    // The question about a foreign marker is asked before the restore writes anything; at the commit the copy has
                    // already written its assets, so a marker found here stays a refusal.
                    return keptStop('nothing-replaced', 'marker-standing', language.store2RestoreBulkMarker)
                }
                return result.reason === 'too-new'
                    ? keptStop('nothing-replaced', 'too-new', language.store2ImportTooNew)
                    : keptStop('nothing-replaced', 'library-refused', language.store2ImportRefused)
        }
    }
    try {
        const copied = await deps.copy(plan, hold)
        facts = copied.facts
        if (copied.kind === 'stopped') {
            // CopyEnd carries no text, so a stop whose own alert failed falls back to the generic write-failed text.
            return stop(copied.outcome, copied.cause, copied.shown ? null : language.restoreWriteFailed)
        }

        // I0: the units are read again and must be the ones the file check saw.
        const units = await rereadUnits(plan, liveBlockInflater)
        if (units.kind === 'changed') {
            console.error(units.detail)
            return stop('nothing-replaced', 'could-not-read', language.backupFileChangedWhileReading)
        }

        // I1: the authoritative read of the commit key and the manifest it names.
        let read: Store2Read
        try {
            read = await plan.target.committer.readCommit()
        } catch (error) {
            console.error(error)
            return keptStop('nothing-replaced', 'commit-read-failed', language.store2ImportReadFailed)
        }
        const authoritative = checkAuthoritativeBase(plan.base, read)
        if (authoritative.kind === 'base-unreadable') {
            return keptStop('nothing-replaced', 'base-unreadable', language.store2ImportRefused)
        }
        if (authoritative.kind === 'base-moved') {
            return keptStop('nothing-replaced', 'base-moved', language.restoreNotHappenedNotice)
        }
        const base = await deps.baseManifest(plan.target.backend, read)
        if (base.status === 'failed') {
            console.error(base.cause)
            return keptStop('nothing-replaced', 'read-failed', language.store2ImportReadFailed)
        }
        if (base.status !== 'ok') {
            return keptStop('nothing-replaced', 'base-unreadable', language.store2ImportRefused)
        }

        // I2: edits marked since the guard of the preparation are asked about again.
        if (!await hold.guard.check()) {
            return stop('nothing-replaced', 'declined', language.rtbRestoreCopiedKept)
        }

        // I3: the plan. The page's theme packs and task presets are not kept: the file's are the profile.
        let request: RestoreRequest
        try {
            request = deps.planRestore({
                frames: units.frames,
                root: plan.store2.root,
                omitted: omittedTailsOf(plan.manifest.omitted),
                target: { legacyKeep: base.manifest.fixed.legacyKeep, req: base.manifest.req },
            })
        } catch (error) {
            if (error instanceof RtbRestoreError) {
                console.error(error)
                return keptStop('nothing-replaced', 'damaged', language.rtbRestoreDamaged)
            }
            throw error
        }

        // The armed reminders and scheduled runs are disarmed first: every question and check above is answered, and no other
        // clear has run, so a failure leaves nothing of this restore behind but the copy.
        const schedules = await deps.clearSchedules()
        if (schedules.ok === false) {
            console.error(schedules.detail)
            return keptStop('nothing-replaced', 'schedule-arms-unwritable', language.restoreSchedulesClearFailed(schedules.detail))
        }
        scheduleSeal = schedules.release

        // The saved tool approvals go before anything is staged, so a failed clear leaves nothing of this restore behind but the copy.
        const grants = await deps.clearToolGrants()
        if (grants.ok === false) {
            console.error(grants.detail)
            return keptStop('nothing-replaced', 'grants-unwritable', language.toolGrantsClearFailed(grants.detail))
        }
        grantsSeal = grants.release

        // The workspace stdio approvals go right after the grants and before anything is staged, for the same reason. A write
        // that fails stops the restore like the grants clear: landing would let the old approvals return after the reload.
        const stdio = await deps.clearStdioApprovals()
        if (stdio.ok === false) {
            console.error(stdio.detail)
            return keptStop('nothing-replaced', 'stdio-approvals-unwritable', language.mcpStdioApprovalsClearFailed(stdio.detail))
        }
        stdioSeal = stdio.release
        stdioKept = stdio.kept ?? null

        // The folder links go right after the stdio approvals, for the same reason: a link that survived would be honoured again
        // after the reload. A failed clear stops the restore here, with nothing replaced.
        const folder = await deps.clearFolderConsent()
        if (folder.ok === false) {
            console.error(folder.detail)
            return keptStop('nothing-replaced', 'folder-consent-unwritable', language.restoreFolderClearFailed(folder.detail))
        }
        folderSeal = folder.release

        // The history of the assistant folder grants goes right after the folder links: the folder clear has sealed the grants, so
        // nothing new is recorded, and a surviving entry would let changes made through the old folder access be undone after the
        // restore. A failed clear stops the restore here, with nothing replaced.
        const history = await deps.clearGrantHistory()
        if (history.ok === false) {
            console.error(history.detail)
            return keptStop('nothing-replaced', 'grant-history-unwritable', language.restoreGrantHistoryClearFailed(history.detail))
        }
        historySeal = history.release

        // The script approvals go right after the grant history, for the same reason: an approval that survived would match the
        // restored scripts again after the reload. A failed clear stops the restore here, with nothing replaced.
        const scripts = await deps.clearScriptApprovals()
        if (scripts.ok === false) {
            console.error(scripts.detail)
            return keptStop('nothing-replaced', 'script-approvals-unwritable', language.restoreScriptsClearFailed(scripts.detail))
        }
        scriptSeal = scripts.release

        // The remembered read permissions go last, for the same reason: an entry that survived would match the restored
        // assistants again after the reload. A failed clear stops the restore here, with nothing replaced.
        const reads = await deps.clearReadGrants()
        if (reads.ok === false) {
            console.error(reads.detail)
            return keptStop('nothing-replaced', 'read-grants-unwritable', language.restoreReadGrantsClearFailed(reads.detail))
        }
        readSeal = reads.release

        // The installing wait shows first so the staging time reads as part of the load.
        if (deps.installing !== undefined) {
            deps.installing()
        } else {
            deps.wait(language.rtbRestoreInstalling)
        }
        // The connection keys are staged after every question and before the commit can land; the finish never applies them.
        staged = await stageConnectionKeys(plan, { applySide: applySideAction, sideBackends: deps.sideBackends })
        await clearPluginGrants(plan, deps.sideBackends)

        // I4: the commit.
        const guarded: Committer = rtbGuardedCommitter(plan.target.committer, hold.busy)
        commitStarted = true
        let result: CommitResult
        try {
            const commitRequest: CommitRequest = { newUnits: request.newUnits, build: request.build, label: 'import', force: true, carry: IMPORT_REPLACES_BASE }
            result = plan.held != null && guarded.commitHeld !== undefined
                ? await guarded.commitHeld(plan.held, read, commitRequest)
                : await guarded.commit(read, commitRequest)
        } catch (error) {
            console.error(error)
            if (isRtbBusyAbort(error)) {
                return keptStop('nothing-replaced', 'busy', language.backupLoadWorkInProgress)
            }
            return unconfirmed()
        }
        return mapResult(result)
    } catch (error) {
        // A throw that escaped every decided outcome: after the commit was called the write may have landed, so it is unconfirmed.
        console.error(error)
        return decided.end ?? fallback()
    } finally {
        const end = decided.end ?? fallback()
        if (end.kind !== 'landed' && plan.held != null) {
            try {
                const cleared = await plan.target.committer.clearHeld?.(plan.held)
                if (cleared !== undefined && cleared !== null && cleared.status !== 'cleared' && cleared.status !== 'nothing') {
                    console.error('The restore marker may still stand.', cleared)
                }
            } catch (error) {
                console.error(error)
            }
        }
        try {
            if (end.kind === 'stopped') {
                scheduleSeal?.()
                grantsSeal?.()
                stdioSeal?.()
                folderSeal?.()
                historySeal?.()
                scriptSeal?.()
                readSeal?.()
                await hold.release(false)
            } else if (end.kind === 'unconfirmed') {
                await hold.release(true)
            }
        } catch (error) {
            console.error(error)
        }
        try {
            if (end.kind === 'unconfirmed') {
                deps.wait(language.store2ImportUnconfirmed)
            } else if (end.kind === 'stopped' && decided.message !== null) {
                deps.error(decided.message)
            }
        } catch (error) {
            console.error(error)
        }
        // The approval log keeps its entries across a restore and gains one. `landed` and `unconfirmed` both log `restore`: an
        // unconfirmed commit may have landed, and the saved approvals were cleared either way. A stop after the approvals
        // clear succeeded (`grantsSeal` is set) logs `restore-stopped`; a stop before it logs nothing. In its own try, after
        // the hold release and the message, so it can neither delay them nor change the end.
        try {
            if (end.kind === 'stopped') {
                if (grantsSeal !== null) {
                    await deps.auditRestore('restore-stopped')
                }
            } else {
                await deps.auditRestore('restore')
            }
        } catch (error) {
            console.error(error)
        }
    }
}
