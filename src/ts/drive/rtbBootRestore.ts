import { get } from 'svelte/store'
import { alertError, alertNormalWait, alertStore, alertWait, waitAlert } from '../alert'
import { askRtbPassword } from './rtbSealedOpen'
import { cardRestoreProgress, rtbBootCardDef, type RestoreProgress } from './restoreProgress'
import { language } from 'src/lang'
import { markAppInitiatedReload } from '../reloadGuard'
import { beginBusy, type BusyHandle } from '../process/memory/busyActions'
import { assetDeletionSettled } from '../storage/assetDeleteHold'
import { refuseOnReadOnlyPage } from '../storage/readOnlyPage'
import { alertStore as alertStoreState } from '../stores.svelte'
import type { BootImportEnd, BootImportTarget } from '../storage/store2/legacy/bootImport'
import { omittedTailsOf, planRestore, RtbRestoreError, type RestorePlanInput, type RestoreRequest } from '../storage/store2/rtb/restoreBuild'
import { defaultSideBackends, type SideRestoreResult } from './rtb/sideStores'
import { refuseBackupLoadWhileBusy } from './backupWorkGuard'
import { skippedNoticesOf } from './backuplocal'
import { closeEndedNativeRtbJob } from './nativeRtbRestore'
import { markRestoreEnded } from './restoreMarker'
import { copyRtbEntries, landedFactsOf, withCopiedKept, type CopyEnd, type RtbCopyDeps } from './rtbRestoreCopy'
import { leftOutLines, realSideDeps, restoreSides, stageConnectionKeys } from './rtbRestoreFinish'
import { acquireRestoreHold, type HoldAcquire, type HoldOptions, type RestoreHold } from './rtbRestoreHold'
import { liveBlockInflater } from './rtbBlockClient'
import { clearPluginGrants, rereadUnits } from './rtbRestoreInstall'
import { clearToolGrantsForRestore, type ToolGrantsClear } from '../process/mcp/toolGrants'
import { clearWorkspaceStdioApprovalsForRestore, type WorkspaceStdioClear } from '../process/mcp/stdioApproval'
import { clearFolderConsentForRestore } from '../process/mcp/folder/folderConsent'
import { clearGrantHistoryForRestore } from '../process/mcp/folder/folderGrantHistory'
import { clearScriptApprovalsForRestore } from '../process/mcp/scriptApprovals'
import { clearReadGrantsForRestore } from '../process/mcp/appdata/appDataReadGrants'
import { auditRestore } from '../process/mcp/toolAudit'
import { disarmSchedulesForRestore } from '../process/utility/schedules/scheduleRestoreClear'
import { realVerifyDeps, verifyAndConfirm, type PickedRtb, type RtbVerifyDeps, type RtbVerifyEnd, type VerifiedRtb } from './rtbRestorePlan'

/**
 * The start-up `.rtb` restore (CHORE-128 S14b): the shell that runs a `.rtb` over the boot's installer, for the first-life
 * offers and the recovery screen. It has no page mode, no committer and no restore run. It takes the hold, runs the shared
 * verification and prompts (`verifyAndConfirm`), copies the assets, plans the restore and hands the built tree to the boot
 * target's `installBuiltTree`, which shares the keep list, the snapshot and the entry's installer with the `.bin` import.
 *
 * Invariants:
 * - The hold has one release site for every end that returns: the `finally`, which releases it `false` unless `handedOff`
 *   is set. The first-life reload path is the only caller of `release(true)`; it sets `handedOff` immediately before that
 *   call and never returns. No other branch calls `release`. The page's rule (release `true` once its commit was called: on
 *   a throw, or on a commit result `conflict` or `unknown`) does not apply here: every end that returns hands control to a
 *   caller that may open a profile on this page, and a write lock kept closed would make every save of that page wait forever.
 * - Nothing is written to the profile before every question is answered. The busy re-check is the gate (`beforeFirstWrite`),
 *   the last check before the installer call; it never runs inside `build`, where a throw would leave the marker standing.
 *   The gate then disarms the reminders and scheduled runs, then clears the saved tool approvals (MC-3415), the workspace
 *   stdio approvals, the folder links, the script
 *   approvals and the remembered read permissions, in that order (a failed clear keeps its own text and the gate returns `false`, so nothing is installed and
 *   neither the plugin grants nor the staging ran), then the plugin grants, and stages `side.connection-keys` (add-only), so every staging record is durable
 *   before the profile commit can land; every other side section runs after the install landed, and the finish never applies a
 *   connection-keys `restore`. A staging that fails is named in the notice and does not stop the install.
 *   After the gate returned `true` the installer has been handed control: a throw then ends `reclassify`, and the boot
 *   classifies again. Before it, a throw ends `cancelled`. A gate that returns `true` is not a promise of a profile write: on the
 *   exit entry the installer can still end with no profile write, and the fence may have been written.
 * - `reclassify` is not proof of a throw: it also comes from a first-life marker that ended `conflict`, `abandoned` or
 *   `unknown`, from a marker refused with `store-not-empty`, and from an install that ended `abandoned`.
 * - A first-life install that landed never returns: the side data is restored, the notices are shown, the hold is handed off
 *   and the page reloads once into the restored profile. `markReload` and `reload` must stay the two calls of the recovery
 *   screen's own reload. The recovery exit returns `installed` and its controller reloads.
 * - The shell never rejects.
 * - The run shows its phases on the task card with no Cancel (MC-3634). Every card call is synchronous and guarded, so a card
 *   failure never changes how the restore ends or the order of any other call. The card is gone before the shell's own
 *   error and notice alerts, before the stop alerts of the verification and the copy, and before the first-life installed
 *   text, and `leaveCard` is called again, idempotently, by the `finally`. An early refusal inside a dep (read-only page,
 *   busy, hold refused) raises its alert with the card still open: the host yields to that alert and the `finally` leaves
 *   right after.
 */

/** The boot `.rtb` plan: what was verified and confirmed; no page target and no base. */
export type RtbBootPlan = VerifiedRtb

export interface RtbBootDeps {
    beginBusy(): BusyHandle
    /** A pending asset deletion settles before the listing (CHORE-830). */
    settled(): Promise<void>
    refuseOnReadOnlyPage(): Promise<boolean>
    refuseWhileBusy(own: BusyHandle): boolean
    acquireHold(busy: BusyHandle): Promise<HoldAcquire>
    verify(picked: PickedRtb): Promise<RtbVerifyEnd>
    copy(plan: RtbBootPlan, hold: RestoreHold): Promise<CopyEnd>
    reread(plan: RtbBootPlan): ReturnType<typeof rereadUnits>
    planRestore(input: RestorePlanInput): RestoreRequest
    /** Disarms the reminders and scheduled runs and seals the arms, right after the busy gate and before every other clear; never rejects. */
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
    clearGrants(plan: RtbBootPlan): Promise<void>
    /** Stages the connection keys inside the gate, before the profile commit can land; never rejects. */
    stageKeys(plan: RtbBootPlan): Promise<SideRestoreResult | null>
    /** `staged` is the result `stageKeys` returned: a connection-keys `restore` is not applied again here. */
    applySides(plan: RtbBootPlan, staged: SideRestoreResult | null): Promise<SideRestoreResult[]>
    /** An OK-only notice, resolved when the person dismisses it. */
    notice(text: string): Promise<void>
    error(text: string): void
    /** Resolves when the alert on screen is dismissed. */
    waitAlert(): Promise<void>
    wait(text: string): void
    clearAlert(): void
    markReload(): void
    reload(): void
    /** Opens the restore's task card, with no Cancel (MC-3634). A throw means the restore runs with the legacy wait dialogs. */
    openCard(): RestoreProgress
}

/** The card the run holds, read by the real `verify`, `copy` and `wait`; null before it opens and once it left. */
interface CardBox {
    card: RestoreProgress | null
}

/**
 * The start-up restore's calls on the card: the file check reports the `check` step, the sealed file's password prompt
 * stands the card aside, the copy's bytes move the `copy` step, and a stop's alert comes after the card leaves.
 */
export function bootCardWiring(progress: RestoreProgress): { verifyDeps: Partial<RtbVerifyDeps>, copyDeps: Partial<RtbCopyDeps> } {
    const showError = (text: string): void => {
        progress.leave()
        alertError(text)
    }
    return {
        verifyDeps: {
            wait: () => progress.phase('check', null),
            password: (reason) => progress.aside(() => askRtbPassword(reason)),
            error: showError,
        },
        copyDeps: {
            bytes: (done, total) => progress.bytes('copy', done, total, null),
            error: showError,
        },
    }
}

/**
 * The hold's other-tabs wait on a non-Tauri boot: with the card open it reports the card's `check` step (the boot card has
 * no tabs step) and raises no wait alert over it; without a card the hold keeps its own wait.
 */
export function bootHoldOptions(card: RestoreProgress | null): HoldOptions {
    return card === null ? {} : { checking: () => card.phase('check', null) }
}

function realBootDeps(box: CardBox): RtbBootDeps {
    return {
        beginBusy: () => beginBusy('backupLoad'),
        settled: assetDeletionSettled,
        refuseOnReadOnlyPage,
        refuseWhileBusy: (own) => refuseBackupLoadWhileBusy(own),
        acquireHold: (busy) => acquireRestoreHold(busy, bootHoldOptions(box.card)),
        verify: (picked) => verifyAndConfirm(picked, box.card === null ? realVerifyDeps() : { ...realVerifyDeps(), ...bootCardWiring(box.card).verifyDeps }, { newerBase: null }),
        // An earlier page's finished job is closed by the early reattach follower, which holds the page with a busy entry from
        // the start of the boot. The closer passed here covers a job that follower gave up on (MC-15044). It is passed with or
        // without the card.
        copy: (plan, hold) => copyRtbEntries(plan, hold, { ...(box.card === null ? {} : bootCardWiring(box.card).copyDeps), closeEndedNative: closeEndedNativeRtbJob }),
        reread: (plan) => rereadUnits(plan, liveBlockInflater),
        planRestore,
        clearSchedules: disarmSchedulesForRestore,
        clearToolGrants: clearToolGrantsForRestore,
        clearStdioApprovals: clearWorkspaceStdioApprovalsForRestore,
        clearFolderConsent: clearFolderConsentForRestore,
        clearGrantHistory: clearGrantHistoryForRestore,
        clearScriptApprovals: clearScriptApprovalsForRestore,
        clearReadGrants: clearReadGrantsForRestore,
        auditRestore,
        clearGrants: (plan) => clearPluginGrants(plan, defaultSideBackends),
        stageKeys: (plan) => stageConnectionKeys(plan, realSideDeps()),
        applySides: (plan, staged) => restoreSides(plan, realSideDeps(), staged),
        notice: alertNormalWait,
        error: alertError,
        waitAlert,
        // While the card is open the `load` step is its own wait text; the first-life texts come after it left.
        wait: (text) => {
            if (box.card === null) {
                alertWait(text)
            }
        },
        openCard: () => cardRestoreProgress(rtbBootCardDef(), null),
        // Clears the shell's own wait text only: an error or a notice the person has not read stays.
        clearAlert: () => {
            if (get(alertStoreState).type === 'wait') {
                alertStore.set({ type: 'none', msg: '' })
            }
        },
        markReload: markAppInitiatedReload,
        reload: () => location.reload(),
    }
}

const CANCELLED: BootImportEnd = { kind: 'cancelled' }

/**
 * The start-up restore of a `.rtb` over the boot's installer (first life or the recovery exit). Never rejects.
 * `cancelled`: the profile was not installed and the boot asks again (assets may already be copied).
 * `finished`: the installer's own result, for the dispatch or the recovery screen, as for a `.bin`.
 * A first-life install that landed never settles: the page reloads into the restored profile.
 */
export async function runRtbBootRestore(picked: PickedRtb, target: BootImportTarget, options: Partial<RtbBootDeps> = {}): Promise<BootImportEnd> {
    const box: CardBox = { card: null }
    const deps: RtbBootDeps = { ...realBootDeps(box), ...options }
    const installBuiltTree = target.installBuiltTree
    if (installBuiltTree === undefined) {
        // A test double of the target only: the real boot target always carries the method.
        deps.error(language.backupRestoreFailed)
        return CANCELLED
    }
    // A card failure never changes how the restore ends: every call is guarded, and without a card the run is the legacy one.
    const cardPhase = (step: string): void => {
        try {
            box.card?.phase(step, null)
        } catch (error) {
            console.error(error)
        }
    }
    // The card is gone before any error, notice or wait alert of the shell; idempotent, and the `finally` calls it again.
    const leaveCard = (): void => {
        const card = box.card
        box.card = null
        try {
            card?.leave()
        } catch (error) {
            console.error(error)
        }
    }
    let busy: BusyHandle | null = null
    let hold: RestoreHold | null = null
    let handedOff = false
    // The copy writes assets and inlays; from then on a throw names what may already have been written.
    let copyBegan = false
    // True once the gate returned `true`: the installer has been handed control.
    let gatePassed = false
    // The connection-keys staging result of the gate; null when that action is not a `restore`.
    let staged: SideRestoreResult | null = null
    // The seal of the schedule arms clear.
    let scheduleSeal: (() => void) | null = null
    // The seal of the tool-approvals clear, and the text of a clear that failed.
    let grantsSeal: (() => void) | null = null
    let grantsText: string | null = null
    // The seal of the workspace stdio approvals clear, and the file it left untouched because it could not be read.
    let stdioSeal: (() => void) | null = null
    let stdioKept: string | null = null
    // The seal of the folder links clear.
    let folderSeal: (() => void) | null = null
    // The no-op seal of the grant history clear, kept so every clear releases the same way.
    let historySeal: (() => void) | null = null
    // The seal of the script approvals clear.
    let scriptSeal: (() => void) | null = null
    // The seal of the remembered read permissions clear.
    let readSeal: (() => void) | null = null
    // The approval log's entry of this restore: set once the restore is known to have landed (or may have), and the label a
    // stop after the approvals clear gets when it is still unset. A failure of the entry is logged and never changes an end.
    let auditLabel: 'restore' | 'restore-stopped' | null = null
    let auditWritten = false
    const writeAudit = async (kind: 'restore' | 'restore-stopped'): Promise<void> => {
        if (auditWritten) {
            return
        }
        auditWritten = true
        try {
            await deps.auditRestore(kind)
        } catch (error) {
            console.error(error)
        }
    }
    try {
        // Opened with no await before it and before `beginBusy`: a throwing `beginBusy` leaves no card behind (the `finally` leaves it).
        try {
            box.card = deps.openCard()
        } catch (error) {
            console.error(error)
        }
        const own = deps.beginBusy()
        busy = own
        await deps.settled()
        if (await deps.refuseOnReadOnlyPage()) {
            return CANCELLED
        }
        if (deps.refuseWhileBusy(own)) {
            return CANCELLED
        }
        // The hold is taken before the verification, as on the page: the asset listing and the copy run under it.
        const acquired = await deps.acquireHold(own)
        if (acquired.kind !== 'held') {
            return CANCELLED
        }
        const held = acquired.hold
        hold = held

        cardPhase('check')
        const verdict = await deps.verify(picked)
        if (verdict.kind === 'ended') {
            return CANCELLED
        }
        if (verdict.kind === 'settings') {
            // A settings-only file cannot set up a profile: refused with the hint, nothing is copied, planned or installed.
            leaveCard()
            deps.error(language.rtbRestoreSettingsAtStart)
            return CANCELLED
        }
        const plan = verdict.verified

        copyBegan = true
        cardPhase('copy')
        const copied = await deps.copy(plan, held)
        if (copied.kind === 'stopped') {
            // The copy shows its own text; a stop whose alert failed falls back to the generic write-failed text.
            leaveCard()
            if (!copied.shown) {
                deps.error(language.restoreWriteFailed)
            }
            return CANCELLED
        }

        // I0: the units are read again and must be the ones the verification saw.
        const units = await deps.reread(plan)
        if (units.kind === 'changed') {
            console.error(units.detail)
            leaveCard()
            deps.error(language.backupFileChangedWhileReading)
            return CANCELLED
        }

        // I3: the plan. The target keep is null and `req` empty: the old-file keep is the boot installer's own step.
        let request: RestoreRequest
        try {
            request = deps.planRestore({
                frames: units.frames,
                root: plan.store2.root,
                omitted: omittedTailsOf(plan.manifest.omitted),
                target: { legacyKeep: null, req: [] },
            })
        } catch (error) {
            if (error instanceof RtbRestoreError) {
                console.error(error)
                leaveCard()
                deps.error(withCopiedKept(language.rtbRestoreDamaged))
                return CANCELLED
            }
            throw error
        }

        cardPhase('load')
        deps.wait(language.rtbRestoreInstalling)
        const built = await installBuiltTree.call(target, {
            newUnits: request.newUnits,
            build: request.build,
            // The last check before the installer call: busy, then the plugin grants (MC-2252), then the connection keys,
            // staged so every record is durable before the profile commit can land.
            beforeFirstWrite: async () => {
                if (deps.refuseWhileBusy(own)) {
                    return false
                }
                const schedules = await deps.clearSchedules()
                if (schedules.ok === false) {
                    console.error(schedules.detail)
                    grantsText = language.restoreSchedulesClearFailed(schedules.detail)
                    return false
                }
                scheduleSeal = schedules.release
                const toolGrants = await deps.clearToolGrants()
                if (toolGrants.ok === false) {
                    console.error(toolGrants.detail)
                    grantsText = language.toolGrantsClearFailed(toolGrants.detail)
                    return false
                }
                grantsSeal = toolGrants.release
                const stdio = await deps.clearStdioApprovals()
                if (stdio.ok === false) {
                    console.error(stdio.detail)
                    grantsText = language.mcpStdioApprovalsClearFailed(stdio.detail)
                    return false
                }
                stdioSeal = stdio.release
                stdioKept = stdio.kept ?? null
                const folder = await deps.clearFolderConsent()
                if (folder.ok === false) {
                    console.error(folder.detail)
                    grantsText = language.restoreFolderClearFailed(folder.detail)
                    return false
                }
                folderSeal = folder.release
                const history = await deps.clearGrantHistory()
                if (history.ok === false) {
                    console.error(history.detail)
                    grantsText = language.restoreGrantHistoryClearFailed(history.detail)
                    return false
                }
                historySeal = history.release
                const scripts = await deps.clearScriptApprovals()
                if (scripts.ok === false) {
                    console.error(scripts.detail)
                    grantsText = language.restoreScriptsClearFailed(scripts.detail)
                    return false
                }
                scriptSeal = scripts.release
                const reads = await deps.clearReadGrants()
                if (reads.ok === false) {
                    console.error(reads.detail)
                    grantsText = language.restoreReadGrantsClearFailed(reads.detail)
                    return false
                }
                readSeal = reads.release
                await deps.clearGrants(plan)
                staged = await deps.stageKeys(plan)
                gatePassed = true
                return true
            },
        })
        const outcome = built.outcome
        if (outcome.status === 'not-started') {
            leaveCard()
            deps.error(withCopiedKept(grantsText ?? language.backupLoadWorkInProgress))
            return CANCELLED
        }
        if (outcome.status !== 'installed') {
            // `reclassify` (also from a marker that ended `conflict`, `abandoned` or `unknown`, one refused with `store-not-empty`,
            // or an install that ended `abandoned`), `blocked` and `exit` (no profile write; the fence may have been written):
            // the dispatch or the recovery screen takes it from here, and the hold is released `false` by the `finally`.
            // `reclassify` may have landed, so it is logged as `restore` like the gate's throw below; `blocked` and `exit` wrote no
            // profile, so the `finally` logs `restore-stopped` for them when the approvals clear had succeeded.
            if (outcome.status === 'reclassify') {
                auditLabel = 'restore'
            }
            return { kind: 'finished', result: outcome }
        }
        // The profile landed: logged before the side data, the reload or the recovery exit, so both ends carry it.
        await writeAudit('restore')

        // B11: the side data and the notices. A failure here is logged and never changes the end: the profile landed.
        try {
            const facts = landedFactsOf(copied.facts)
            cardPhase('finish')
            const results = await deps.applySides(plan, staged)
            // The profile and its side data landed: the restore is no longer interrupted, whatever the notices below do.
            await markRestoreEnded(own)
            leaveCard()
            for (const notice of skippedNoticesOf(facts.skippedAssets, facts.inlays.skipped, plan.assets.limit)) {
                await deps.notice(notice)
            }
            const lines = leftOutLines(plan, results)
            if (lines.length > 0) {
                await deps.notice(language.rtbRestoreLeftOut(lines))
            }
            if (stdioKept !== null) {
                await deps.notice(language.alerts.mcpStdioApprovalsNotCleared(stdioKept))
            }
        } catch (error) {
            console.error(error)
            // A throw before or inside the side data must not leave the landed profile's marker standing.
            await markRestoreEnded(own)
        }

        if (built.entry === 'exit') {
            // The recovery controller shows "Installed" and reloads.
            return { kind: 'finished', result: outcome }
        }

        // First life: reload once into the restored profile, with the write lock kept closed until then.
        leaveCard()
        try {
            deps.wait(language.store2Boot.recoveryInstalledBody)
        } catch (error) {
            console.error(error)
        }
        try {
            handedOff = true
            await held.release(true)
            deps.markReload()
            deps.reload()
        } catch (error) {
            console.error(error)
            try {
                deps.wait(language.restoreSavedReloadOrRestart)
            } catch (alertFailure) {
                console.error(alertFailure)
            }
        }
        // The page is leaving, or a manual reload or restart opens the installed profile; nothing here may return.
        return await new Promise<BootImportEnd>(() => { })
    } catch (error) {
        console.error(error)
        leaveCard()
        if (gatePassed) {
            // No profile write is promised any more: the installer may have landed. The boot classifies again.
            auditLabel = 'restore'
            try {
                deps.error(language.store2ImportUnconfirmed)
                await deps.waitAlert()
            } catch (alertFailure) {
                console.error(alertFailure)
            }
            return { kind: 'finished', result: { status: 'reclassify' } }
        }
        try {
            deps.error(copyBegan ? language.restoreWriteFailed : language.store2ImportReadFailed)
        } catch (alertFailure) {
            console.error(alertFailure)
        }
        return CANCELLED
    } finally {
        leaveCard()
        // The one release site: every end that returns, a throw included.
        if (!handedOff) {
            try {
                scheduleSeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                grantsSeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                stdioSeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                folderSeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                historySeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                scriptSeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                readSeal?.()
            } catch (error) {
                console.error(error)
            }
            try {
                await hold?.release(false)
            } catch (error) {
                console.error(error)
            }
            // After the seal and the hold are released, so it cannot delay them: a restore that did not land after the approvals
            // clear succeeded is logged; one that stopped before the clear logs nothing.
            if (grantsSeal !== null) {
                await writeAudit(auditLabel ?? 'restore-stopped')
            }
        }
        try {
            deps.clearAlert()
        } catch (error) {
            console.error(error)
        }
        // Every other end that returns; a no-op for a run that never set the marker. Before the entry ends.
        if (busy !== null) {
            await markRestoreEnded(busy)
        }
        try {
            busy?.end()
        } catch (error) {
            console.error(error)
        }
    }
}
