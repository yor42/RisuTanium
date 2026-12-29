/**
 * Applies one Iris proposal after the user's tap. Iris writes only through `runIrisTransaction`, which writes each
 * field with `editField` as a Studio History step of its own, and never passes `confirmed`. Every refusable condition
 * is checked in the same synchronous block as the writes; a refusal or a throw midway undoes the steps that landed,
 * and the outcome is decided by reading the live values back, never from the write results alone.
 * Loaded only by dynamic import.
 */
import { DBState, selIdState } from '../stores.svelte'
import { withCharacterWriteGrant } from '../studio/edit/characterWriteGrant'
import { createLiveReader, resolveLiveTarget } from '../studio/edit/studioSetters'
import { creatorNotesEditable, IRIS_NAME_MAX, IRIS_PROPOSAL_FIELDS, type IrisAnyProposal, type IrisChange, type IrisProposal } from './irisProposal'
import { isListProposal } from './irisListKind'
import { applyListProposal } from './irisListApply'
import { applyScriptProposal } from './irisScriptApply'
import { needsReview, takeReviewConfirmation } from './irisReview.svelte'
import { isScriptProposal } from './irisScriptKind'
import { notesLanguages, withLanguageBody } from '../studio/edit/creatorNotesLanguages'
import type { SetPath } from '../studio/history/fieldRegistry'
import { fieldValueEquals, type FieldValue } from '../studio/history/historyModel'
import type { OwnerHistoryService, OwnerView, StudioResult } from '../studio/history/ownerHistory.svelte'
import { characterOwnerKey, type OwnerKey } from '../studio/history/ownerPhase'
import { historyBannerText, loadStudioHistoryService } from '../studio/history/studioHistoryService.svelte'
import { bindStudioCharacterWhileClosed } from '../studio/studioScreen.svelte'
import { studioVisitKind } from '../studio/studioSwitch.svelte'
import { IRIS_MAX_CHARS } from './irisDialogue'
import { irisCardTarget } from './irisTarget'

export type IrisApplyOutcome =
    | { kind: 'discarded' }
    | { kind: 'wrong-character' }
    | { kind: 'stale', labels: string[] }
    | { kind: 'failed' }
    | { kind: 'partial', labels: string[], studioReachable: boolean }
    | { kind: 'applied', labels: string[], studioReachable: boolean, banner: string | null }

export type IrisApplyDeps = { loadService: () => Promise<OwnerHistoryService> }

/**
 * Runs `write` in one save together with whatever the caller does with its outcome, and answers that outcome. Given only
 * for an apply that nobody watches, which also writes its target without the target being open.
 */
export type IrisInOneSave = (write: () => IrisApplyOutcome) => Promise<IrisApplyOutcome>

type PreparedWrite = { label: string, path: SetPath, value: string, liveBefore: FieldValue }

/**
 * Runs the writes in order. The first write that is refused or throws undoes every step that landed, newest first;
 * an undo stops only when a step that is not ours is on top, or when an undo is refused. A throw from the history view escapes to the caller, which reports the residual from a read-back.
 */
export function runIrisTransaction(
    service: OwnerHistoryService,
    owner: OwnerKey,
    writes: readonly { write: () => StudioResult }[],
): { ok: boolean } {
    const top = (): string | undefined => service.view(owner).done.at(-1)?.id
    const landed: string[] = []
    const rollBack = (): void => {
        for (const id of landed.reverse()) {
            if (top() !== id) {
                break
            }
            try {
                if (!service.undo(owner).ok) {
                    break
                }
            } catch {
                // A throw after the undo landed has moved the step off the top; one that did not leaves it there.
                if (top() === id) {
                    break
                }
            }
        }
    }
    for (const { write } of writes) {
        const before = top()
        let result: StudioResult | null = null
        try {
            result = write()
        } catch {
            result = null
        }
        const now = top()
        if (result !== null && result.ok) {
            const id = result.stepId ?? (now !== before ? now : undefined)
            if (id !== undefined) {
                landed.push(id)
            }
            continue
        }
        // A write that threw or was refused may still have landed its step.
        if (now !== before && now !== undefined) {
            landed.push(now)
        }
        rollBack()
        return { ok: false }
    }
    return { ok: true }
}

/** Re-reads every field against the proposal: all as proposed, or the writes to make, or the labels that changed. */
function prepareFieldChanges(
    p: IrisProposal,
    reader: ReturnType<typeof createLiveReader>,
): { kind: 'stale', labels: string[] } | { kind: 'failed' } | { kind: 'ready', writes: PreparedWrite[] } {
    const writes: PreparedWrite[] = []
    const stale: string[] = []
    let invalid = false
    for (const change of p.changes) {
        const kind: string = change.kind
        if (kind !== 'field') {
            return { kind: 'failed' }
        }
        // A rebuilt or stored proposal is never trusted for the path it writes: it must be the path of its own argument.
        if (!Object.hasOwn(IRIS_PROPOSAL_FIELDS, change.arg) || IRIS_PROPOSAL_FIELDS[change.arg] !== change.path) {
            return { kind: 'failed' }
        }
        const reading = reader.field(change.path)
        if (change.after.length > IRIS_MAX_CHARS || (change.path === 'name' && (/[\r\n]/.test(change.after) || change.after.length > IRIS_NAME_MAX))) {
            invalid = true
            continue
        }
        if (change.path === 'creatorNotes') {
            const section = notesSection(reading, change)
            if (section === null || section !== (change.before.had ? change.before.value : null)) {
                stale.push(change.label)
                continue
            }
            const stored = reading.had === true && typeof reading.value === 'string' ? reading.value : ''
            const lang = change.language ?? 'en'
            if (!creatorNotesEditable(stored, lang, change.after)) {
                invalid = true
                continue
            }
            writes.push({ label: change.label, path: change.path, value: withLanguageBody(stored, lang, change.after), liveBefore: { had: true, value: stored } })
            continue
        }
        const same = reading.had === change.before.had && (reading.had !== true || (change.before.had && reading.value === change.before.value))
        if (!same) {
            stale.push(change.label)
            continue
        }
        writes.push({ label: change.label, path: change.path, value: change.after, liveBefore: reading })
    }
    if (stale.length > 0) {
        return { kind: 'stale', labels: stale }
    }
    return invalid ? { kind: 'failed' } : { kind: 'ready', writes }
}

/** The live text of the change's creator-notes section, or null when the stored value is not text or lacks the section. */
function notesSection(reading: FieldValue, change: IrisChange): string | null {
    if (reading.had !== true || typeof reading.value !== 'string') {
        return null
    }
    const sections = notesLanguages(reading.value)
    const lang = change.language ?? 'en'
    return Object.hasOwn(sections, lang) ? sections[lang] : null
}

function holdersOf(chaId: string): number {
    return (DBState.db.characters ?? []).filter((candidate) => candidate?.chaId === chaId).length
}

/**
 * Whether the card's target is the open entry, with exactly one holder of its id. Studio History writes only the
 * selected character, so a card whose target is not the open one is refused rather than written elsewhere.
 */
function cardTargetIsOpenAndSole(target: { chaId: string }, unattended: boolean): boolean {
    if (unattended) {
        // Under the write grant the target need not be open, and nothing is bound: only its own state counts.
        const holders = (DBState.db.characters ?? []).filter((candidate) => candidate?.chaId === target.chaId)
        return holders.length === 1 && holders[0].type !== 'group' && !holders[0].coldstorage
    }
    const open = DBState.db.characters?.[selIdState.selId]
    if (!open || open.type === 'group' || open.coldstorage || open.chaId !== target.chaId || holdersOf(target.chaId) !== 1) {
        return false
    }
    return bindStudioCharacterWhileClosed(target.chaId)
}

function readBack(
    reader: ReturnType<typeof createLiveReader>,
    writes: readonly PreparedWrite[],
): { allAfter: boolean, allBefore: boolean, changed: string[] } {
    let allAfter = true
    let allBefore = true
    const changed: string[] = []
    for (const write of writes) {
        const now = reader.field(write.path)
        if (!(now.had === true && now.value === write.value)) {
            allAfter = false
        }
        if (fieldValueEquals(now, write.liveBefore)) {
            continue
        }
        allBefore = false
        changed.push(write.label)
    }
    return { allAfter, allBefore, changed }
}

/**
 * Whether an unattended apply may write this owner: its history survives a restart, or the page has no Web Locks (plain
 * http), where every history lasts until the page reloads. A history missing for any other reason refuses the write.
 */
export function unattendedMayWrite(view: Pick<OwnerView, 'persisted' | 'banner'>): boolean {
    return view.persisted || view.banner === 'noLocks'
}

/**
 * The synchronous half of `applyIrisProposal`: every check and write, with no await between them. `unattended` writes a
 * target that is not open, and only where `unattendedMayWrite` says so, so the change keeps its Undo for as long as the page
 * can keep one.
 */
function writeProposal(
    p: IrisAnyProposal,
    isLive: () => boolean,
    service: OwnerHistoryService,
    owner: OwnerKey,
    unattended: boolean,
): IrisApplyOutcome {
    const target = irisCardTarget(p)
    let attempted: { reader: ReturnType<typeof createLiveReader>, writes: PreparedWrite[], studioReachable: boolean } | null = null
    try {
        if (!isLive()) {
            return { kind: 'discarded' }
        }
        if (!cardTargetIsOpenAndSole(target, unattended)) {
            return { kind: 'wrong-character' }
        }
        const resolved = resolveLiveTarget(owner)
        if (!resolved.ok || !service.view(owner).editable || (unattended && !unattendedMayWrite(service.view(owner)))) {
            return { kind: 'failed' }
        }
        const reader = createLiveReader(resolved.target)
        if (isListProposal(p)) {
            return applyListProposal(p, { service, owner, reader, run: runIrisTransaction, banner: historyBannerText(service.view(owner).banner), studioReachable: studioVisitKind() !== null })
        }
        if (isScriptProposal(p)) {
            return applyScriptProposal(p, {
                service,
                owner,
                reader,
                run: runIrisTransaction,
                banner: historyBannerText(service.view(owner).banner),
                studioReachable: studioVisitKind() !== null,
            })
        }
        if (needsReview(p) && !takeReviewConfirmation(p)) {
            return { kind: 'failed' }
        }
        const prepared = prepareFieldChanges(p, reader)
        if (prepared.kind !== 'ready') {
            return prepared
        }
        const banner = historyBannerText(service.view(owner).banner)
        const studioReachable = studioVisitKind() !== null
        const { writes } = prepared
        attempted = { reader, writes, studioReachable }
        const transaction = runIrisTransaction(service, owner, writes.map((write) => ({
            write: () => service.editField(owner, write.path, write.value, { coalesceKey: null, reportStep: true }),
        })))
        try {
            service.closeOpenStep(owner)
        } catch {
            // The steps stand whether or not the open step closed.
        }
        const result = readBack(reader, writes)
        const labels = writes.map((write) => write.label)
        if (transaction.ok && result.allAfter) {
            return { kind: 'applied', labels, studioReachable, banner }
        }
        return result.allBefore ? { kind: 'failed' } : { kind: 'partial', labels: result.changed, studioReachable }
    } catch {
        if (attempted === null) {
            return { kind: 'failed' }
        }
        try {
            const result = readBack(attempted.reader, attempted.writes)
            return result.allBefore ? { kind: 'failed' } : { kind: 'partial', labels: result.changed, studioReachable: attempted.studioReachable }
        } catch {
            return { kind: 'partial', labels: attempted.writes.map((write) => write.label), studioReachable: attempted.studioReachable }
        }
    }
}

/**
 * Applies `p` to the open character as one Studio History step per field, all or nothing. `isLive` says whether the
 * card is still waiting on this apply; it is read in the synchronous block before the first write. With `inOneSave` that
 * block runs through it, under the write grant of the target, which then need not be open. Never rejects, unless
 * `inOneSave` does.
 */
export async function applyIrisProposal(
    p: IrisAnyProposal,
    isLive: () => boolean,
    deps: IrisApplyDeps = { loadService: loadStudioHistoryService },
    inOneSave?: IrisInOneSave,
): Promise<IrisApplyOutcome> {
    let service: OwnerHistoryService
    let owner: OwnerKey
    const target = irisCardTarget(p)
    try {
        service = await deps.loadService()
        owner = characterOwnerKey(target.chaId)
        await service.whenReady(owner)
    } catch {
        return { kind: 'failed' }
    }
    if (inOneSave === undefined) {
        return writeProposal(p, isLive, service, owner, false)
    }
    return await inOneSave(() => {
        let outcome: IrisApplyOutcome = { kind: 'failed' }
        // The grant covers the whole block, so a refused write is rolled back under it too.
        withCharacterWriteGrant(target.chaId, () => {
            outcome = writeProposal(p, isLive, service, owner, true)
        })
        return outcome
    })
}
