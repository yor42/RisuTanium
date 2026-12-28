/**
 * The taps on a stored suggestion card: Apply, Discard and, on an applied settings, persona or preset card, Undo. These are the
 * only writers of a suggestion's target, and each runs from a person's tap, or for Apply from their "auto-approve everything"
 * (`autoApplyTurnCards`, MC-17073), or from a schedule the person switched on to change app data (an `unattended` apply).
 * Apply classifies the target, rebuilds the card (it applies only a `live` one), applies that same cached object through the
 * sheet's applier, and decides the stored item with the outcome. A decision nobody asked for does not exist: a run that goes
 * live, a peer replacing the item or a wrong character leaves the item pending, and an unattended apply never settles a card
 * as `stale` or `failed`. Loaded only by dynamic import.
 */
import { flushSync } from 'svelte'
import { v4 as uuidv4 } from 'uuid'
import type { JsonObject, JsonValue } from '../storage/blockFrame'
import type { character, loreBook } from '../storage/database.svelte'
import type { TrashBySlotResult, TrashedBatch, TrashReport } from '../characters'
import { readOnlyReason } from '../process/utility/conversations/conversationModel'
import { getSavedConversation, irisOutcomeFits, noteIrisCardLeft, writeIrisCardOutcome } from '../process/utility/conversations/conversationStore'
import { decidedItem, IRIS_CREATE_TOOL, IRIS_LIFECYCLE_TOOLS, IRIS_OWNED_TOOLS, readIrisCardShapes, type DecidedIrisItem, type IrisDecision, type IrisLeftReason, type PendingIrisItem } from '../process/utility/conversations/irisCards'
import { utilityRunLive } from '../process/utility/utilityRuns.svelte'
import { DBState, popUpEditorStore } from '../stores.svelte'
import type { IrisApplyDeps, IrisApplyOutcome } from './irisApply'
import { LIFECYCLE_FP } from './irisCardFacts'
import { deletableHolderOf, evictIrisCards, holderOf, readIrisCard, storedItemJson } from './irisCardLive'
import type { IrisLoreValues } from './irisListKind'
import type { parseCreateArgs, parseDeleteArgs } from './irisLifecycleProposal'
import type { IrisUndoResult, OwnedOps } from './irisOwnedApply'

export type HybridApplyResult =
    | { kind: 'ignored' }
    | { kind: 'not-open' }
    /** The old values could not be kept and `requireUndo` was set: nothing changed, the card is still pending. */
    | { kind: 'no-undo-room' }
    /** An unattended apply that changed nothing: the card is still pending, for this reason. */
    | { kind: 'left', reason: IrisLeftReason }
    | { kind: 'decided', decision: IrisDecision, outcome: IrisApplyOutcome | null }

/** The library operations a lifecycle Apply needs, loaded on use so `characters.ts` and the Studio graph stay out of this module's own load. */
export interface LifecycleOps {
    trashCharacterBySlot: (slot: character, commit: () => boolean, report?: TrashReport) => TrashBySlotResult
    createCharacterFrom: (fields: { name: string, desc: string, firstMessage: string, lore: loreBook[] }, commit: (chaId: string) => boolean) => string | null
    postTrashUndo: (batch: TrashedBatch) => void
    postCreatedUndo: (chaId: string) => void
    irisLoreEntryOf: (values: IrisLoreValues, id: string) => loreBook
    parseCreateArgs: typeof parseCreateArgs
    parseDeleteArgs: typeof parseDeleteArgs
}

/** An apply that nobody watches (a schedule's). It writes a character that is not open and leaves a card it cannot apply. */
export interface UnattendedApply {
    /** Asked in the synchronous write step, before anything is written: a reason leaves the card. */
    check: () => IrisLeftReason | null
}

export type HybridCardDeps = Partial<IrisApplyDeps> & {
    /** Set by a schedule's apply: it takes `autoApproved` and `requireUndo` with it, and see `applyHybridCard` for its answers. */
    unattended?: UnattendedApply
    requestSave?: () => void
    /** Set only by `autoApplyTurnCards`: the user's choice stands in for the review of a card that needs one. */
    autoApproved?: true
    /** Apply a settings, persona or preset card only when its old values can be kept; other cards ignore it. */
    requireUndo?: true
    now?: () => number
    lifecycle?: { load?: () => Promise<LifecycleOps> }
    owned?: { load?: () => Promise<OwnedOps> }
}

/** The cards whose Apply is in flight, by `conversationId|turnId|n`; a second tap on one does nothing. */
const applying = new Set<string>()

/** `HybridCardDeps` of an unattended apply while it runs: `onLeft` hears why `decide` refused to settle the card. */
type RunDeps = HybridCardDeps & { onLeft?: (reason: IrisLeftReason) => void }

function keyOf(conversationId: string, turnId: string, n: number): string {
    return `${conversationId}|${turnId}|${n}`
}

/** Whether Apply of this card is in flight (the card shows busy and cannot be discarded). */
export function isApplyingHybridCard(conversationId: string, turnId: string, n: number): boolean {
    return applying.has(keyOf(conversationId, turnId, n))
}

/** Asks the save loop for a save; it loads on use so this module stays out of the save loop's import graph. */
function requestSaveLater(): void {
    void import('../globalApi.svelte').then((api) => { api.requestSaveNow() }).catch((error: unknown) => {
        console.error('Iris: A save could not be requested:', error)
    })
}

/**
 * Whether the saved conversation is read-only: the store refuses a card outcome there, so a tap must change nothing. An absent
 * record is not read-only here; `pendingOf` already answers `ignored` for it.
 */
function conversationReadOnly(conversationId: string): boolean {
    const saved = getSavedConversation(conversationId)
    return saved !== undefined && readOnlyReason(saved) !== null
}

function pendingOf(conversationId: string, turnId: string, n: number): PendingIrisItem | null {
    const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    const shape = read !== null && read.kind === 'items' ? read.items.find((candidate) => candidate.n === n) : undefined
    return shape !== undefined && shape.kind === 'pending' ? shape.item : null
}

/** Writes the decision of one pending item, evicts its cached card and asks for a save. */
function decide(conversationId: string, turnId: string, pending: PendingIrisItem, decision: IrisDecision, expected: string, deps?: RunDeps, extra?: { created?: string, undo?: JsonValue }): boolean {
    // Nobody is there to see a settled card, so a change that could not be made stays a card they can still apply.
    if (deps?.unattended !== undefined && (decision === 'stale' || decision === 'failed')) {
        deps.onLeft?.(decision === 'stale' ? 'changed' : 'failed')
        return false
    }
    const written = writeIrisCardOutcome(conversationId, turnId, pending.n, decidedItem(pending, decision, (deps?.now ?? Date.now)(), extra), expected)
    if (written.ok) {
        evictIrisCards(conversationId, turnId, pending.n)
        ;(deps?.requestSave ?? requestSaveLater)()
    }
    return written.ok
}

/** The decision an applier outcome is stored as; null leaves the item pending (nothing was decided by the person's tap). */
function decisionOf(outcome: IrisApplyOutcome | null): IrisDecision | null {
    if (outcome === null) {
        return 'failed'
    }
    switch (outcome.kind) {
        case 'applied': return 'applied'
        case 'partial': return 'partial'
        case 'stale': return 'stale'
        case 'failed': return 'failed'
        case 'discarded':
        case 'wrong-character':
            return null
    }
}

/**
 * Whether the card reads or writes a private character. An unattended apply leaves such a card before anything can settle it.
 * A store2 stub tells no licence, so it answers false until it is loaded.
 */
function privateTarget(pending: PendingIrisItem): boolean {
    const chaId = pending.target.k === 'character' ? pending.target.id : pending.target.k === 'module' ? pending.target.cha : null
    const holder = chaId === null ? null : holderOf(chaId)
    return holder !== null && holder.kind === 'resident' && holder.owner.license === 'private'
}

/**
 * The write step of an unattended apply. `block` runs under the lock of a save, after the checks, so the change and the
 * card's outcome reach the store in one save or in none. The answer is what `block` returned, never the answer of
 * `withCurrentTree`: that one says "not current" for a block that ran and whose effects then threw. When `block` never ran,
 * only a wait for the lock that used its whole bound means busy.
 */
async function writeInOneSave(conversationId: string, pending: PendingIrisItem, unattended: UnattendedApply, block: () => HybridApplyResult): Promise<HybridApplyResult> {
    const { withCurrentTree, CURRENT_TREE_LOCK_WAIT_MS } = await import('../storage/store2/saveLoop')
    let result: HybridApplyResult | null = null
    const asked = Date.now()
    await withCurrentTree(() => {
        const reason = unattended.check() ?? (utilityRunLive(conversationId) ? 'busy' : privateTarget(pending) ? 'private' : null)
        result = reason === null ? block() : { kind: 'left', reason }
        // The save marks that effects set must exist before the lock is released.
        flushSync()
    })
    return result ?? { kind: 'left', reason: Date.now() - asked >= CURRENT_TREE_LOCK_WAIT_MS ? 'busy' : 'failed' }
}

/** What the delete of an unattended apply needs, loaded before its write step, which cannot wait. */
async function loadDeleteRules() {
    const [stamp, origin] = await Promise.all([import('./irisDeleteStamp'), import('../process/chatOrigin')])
    return { characterStamp: stamp.characterStamp, hasWorkIn: origin.hasWorkIn }
}

/**
 * Why a schedule leaves a delete as a card, or null when it may trash: the character must read exactly as it did when the
 * suggestion was made, nothing may be running in it, and no popup editor may hold text of the character that is open.
 */
function deleteLeftReason(pending: PendingIrisItem, owner: character, open: boolean, rules: Awaited<ReturnType<typeof loadDeleteRules>>): IrisLeftReason | null {
    if (pending.stamp === undefined) {
        return 'failed'
    }
    if (rules.characterStamp(owner) !== pending.stamp) {
        return 'changed'
    }
    if (rules.hasWorkIn({ chaId: owner.chaId })) {
        return 'busy'
    }
    return open && popUpEditorStore.open ? 'editor' : null
}

async function loadLifecycleOps(): Promise<LifecycleOps> {
    const [characters, undo, parse, plan] = await Promise.all([import('../characters'), import('../libraryUndo'), import('./irisLifecycleProposal'), import('./irisListPlan')])
    return {
        trashCharacterBySlot: characters.trashCharacterBySlot,
        createCharacterFrom: characters.createCharacterFrom,
        postTrashUndo: undo.postTrashUndo,
        postCreatedUndo: undo.postCreatedUndo,
        irisLoreEntryOf: plan.irisLoreEntryOf,
        parseCreateArgs: parse.parseCreateArgs,
        parseDeleteArgs: parse.parseDeleteArgs,
    }
}

/**
 * Applies a delete or a new-character card. One commit point per tap: the conversation outcome is written first, through
 * the `commit` callback the library operation calls after its own pure checks, and the library is written only when that
 * write returned ok. A refused outcome write (a read-only record, a peer's change) therefore creates or trashes nothing, and
 * a decided item cannot be applied again. Everything after the loads runs in one synchronous block, so nothing interleaves
 * between the outcome write and the library write. The `applying` key is taken before the first await. An unattended apply
 * trashes a character whether or not it is open, under the rules of `deleteLeftReason`.
 */
async function applyLifecycle(conversationId: string, turnId: string, pending: PendingIrisItem, expected: string, deps?: HybridCardDeps): Promise<HybridApplyResult> {
    const key = keyOf(conversationId, turnId, pending.n)
    applying.add(key)
    const isLive = (): boolean => applying.has(key) && !utilityRunLive(conversationId) && storedItemJson(conversationId, turnId, pending.n) === expected
    try {
        const ops = await (deps?.lifecycle?.load ?? loadLifecycleOps)()
        const rules = deps?.unattended !== undefined && pending.tool !== IRIS_CREATE_TOOL ? await loadDeleteRules() : null
        const write = (): HybridApplyResult => {
            if (!isLive() || pending.fp !== LIFECYCLE_FP) {
                return { kind: 'ignored' }
            }
            const args = JSON.parse(JSON.stringify(pending.args)) as JsonObject
            delete args.id
            if (pending.tool === IRIS_CREATE_TOOL) {
                const parsed = ops.parseCreateArgs(args)
                if (!parsed.ok) {
                    return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
                }
                const { name, desc, firstMessage, lore } = parsed.parsed
                const rows = lore.map((values) => ops.irisLoreEntryOf(values, uuidv4()))
                const created = ops.createCharacterFrom({ name, desc, firstMessage, lore: rows }, (chaId) => decide(conversationId, turnId, pending, 'applied', expected, deps, { created: chaId }))
                if (created === null) {
                    return { kind: 'ignored' }
                }
                // After the outcome write and the library push: a failing toast leaves the card decided with no Undo.
                try {
                    ops.postCreatedUndo(created)
                } catch (error) {
                    console.error('Iris: The Undo of a new character could not be posted:', error)
                }
                return { kind: 'decided', decision: 'applied', outcome: null }
            }
            if (pending.target.k !== 'character' || !ops.parseDeleteArgs(args).ok) {
                return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
            }
            const holder = deletableHolderOf(pending.target.id)
            if (holder.kind === 'gone') {
                return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
            }
            if (holder.kind === 'stub' || (rules === null && !holder.selected)) {
                return { kind: 'not-open' }
            }
            const left = rules === null ? null : deleteLeftReason(pending, holder.owner, holder.selected, rules)
            if (left !== null) {
                return { kind: 'left', reason: left }
            }
            const result = ops.trashCharacterBySlot(holder.owner, () => decide(conversationId, turnId, pending, 'applied', expected, deps), { onTrashed: ops.postTrashUndo })
            if (result === 'not-trashable') {
                return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
            }
            return result === 'trashed' ? { kind: 'decided', decision: 'applied', outcome: null } : { kind: 'ignored' }
        }
        return deps?.unattended === undefined ? write() : await writeInOneSave(conversationId, pending, deps.unattended, write)
    } catch (error) {
        console.error('Iris: A character suggestion could not be applied:', error)
        return { kind: 'ignored' }
    } finally {
        applying.delete(key)
    }
}

/**
 * Applies an owned card (the settings, one persona, one module or one preset). The card is rebuilt first and only a `live-owned`
 * one is applied, as that same object; an `unusable` one settles `unusable`, a module that is not resident answers `not-open`,
 * any other read leaves it pending. The `applying` key is taken before the
 * first await, and `isLive` re-checks the key, the run and the stored item in the synchronous block before the first write.
 */
async function applyOwned(conversationId: string, turnId: string, pending: PendingIrisItem, expected: string, deps?: RunDeps): Promise<HybridApplyResult> {
    const key = keyOf(conversationId, turnId, pending.n)
    applying.add(key)
    const isLive = (): boolean => applying.has(key) && !utilityRunLive(conversationId) && !conversationReadOnly(conversationId) && storedItemJson(conversationId, turnId, pending.n) === expected
    try {
        const read = await readIrisCard(conversationId, turnId, pending.n)
        if (read.kind === 'unusable') {
            return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
        }
        if (read.kind === 'not-resident') {
            return { kind: 'not-open' }
        }
        if (read.kind !== 'live-owned') {
            if (read.kind === 'changed') {
                deps?.onLeft?.('changed')
            }
            return { kind: 'ignored' }
        }
        const [{ applyOwnedCard }, { readUtilityLimits }] = await Promise.all([import('./irisOwnedApply'), import('../process/utility/conversations/conversationLimits')])
        if (deps?.autoApproved === true) {
            (await import('./irisReview.svelte')).approveReview(read.proposal)
        }
        return await applyOwnedCard(read.proposal, {
            isLive,
            decide: (decision, undo) => decide(conversationId, turnId, pending, decision, expected, deps, { undo }),
            hasRoom: (undo) => irisOutcomeFits(conversationId, turnId, pending.n, decidedItem(pending, 'applied', (deps?.now ?? Date.now)(), { undo }), readUtilityLimits(DBState.db)),
            requireUndo: deps?.requireUndo,
            load: deps?.owned?.load,
            loadService: deps?.loadService,
            inOneSave: deps?.unattended === undefined ? undefined : (block) => writeInOneSave(conversationId, pending, deps.unattended, block),
        })
    } catch (error) {
        console.error('Iris: A suggestion could not be applied:', error)
        return { kind: 'ignored' }
    } finally {
        applying.delete(key)
    }
}

/**
 * Applies card `n` of a stored turn after the person's tap. Refused as a no-op while this card's Apply is in flight, while a
 * run of the conversation is live, or when the item is not pending. The target is classified first: a gone, trashed, twin or
 * group target settles `unusable`; a holder that is not the selected character answers `not-open` and the card stays pending.
 * Then the card is rebuilt, and only a `live` card is applied, as that same object. `isLive` re-checks the key, the run and the
 * stored item after the applier's awaits, in its synchronous block before the first write.
 *
 * With `deps.unattended` the target need not be open, the whole write step runs inside one save, and the answer is
 * `decided`, `left` (nothing changed, for that reason), `not-open` (the character or module is not loaded: nothing changed)
 * or `ignored` (no pending card `n`). The caller loads the target first and records a `left` reason with
 * `noteHybridCardLeft`.
 */
export async function applyHybridCard(conversationId: string, turnId: string, n: number, deps?: HybridCardDeps): Promise<HybridApplyResult> {
    if (deps?.unattended === undefined) {
        return await applyCard(conversationId, turnId, n, deps)
    }
    const pending = pendingOf(conversationId, turnId, n)
    if (pending === null) {
        return { kind: 'ignored' }
    }
    if (applying.has(keyOf(conversationId, turnId, n)) || utilityRunLive(conversationId)) {
        return { kind: 'left', reason: 'busy' }
    }
    if (privateTarget(pending)) {
        return { kind: 'left', reason: 'private' }
    }
    let refused: IrisLeftReason = 'failed'
    const result = await applyCard(conversationId, turnId, n, { ...deps, autoApproved: true, requireUndo: true, onLeft: (reason) => { refused = reason } })
    switch (result.kind) {
        case 'no-undo-room': return { kind: 'left', reason: 'undo' }
        case 'ignored': return { kind: 'left', reason: refused }
        default: return result
    }
}

/** Records on the still pending card `n` why an unattended apply left it, and asks for a save. */
export function noteHybridCardLeft(conversationId: string, turnId: string, n: number, reason: IrisLeftReason, deps?: HybridCardDeps): boolean {
    const expected = storedItemJson(conversationId, turnId, n)
    if (expected === null || !noteIrisCardLeft(conversationId, turnId, n, reason, expected).ok) {
        return false
    }
    evictIrisCards(conversationId, turnId, n)
    ;(deps?.requestSave ?? requestSaveLater)()
    return true
}

async function applyCard(conversationId: string, turnId: string, n: number, deps?: RunDeps): Promise<HybridApplyResult> {
    const key = keyOf(conversationId, turnId, n)
    if (applying.has(key) || utilityRunLive(conversationId) || conversationReadOnly(conversationId)) {
        return { kind: 'ignored' }
    }
    const pending = pendingOf(conversationId, turnId, n)
    const expected = storedItemJson(conversationId, turnId, n)
    if (pending === null || expected === null) {
        return { kind: 'ignored' }
    }
    if (IRIS_LIFECYCLE_TOOLS.includes(pending.tool)) {
        return await applyLifecycle(conversationId, turnId, pending, expected, deps)
    }
    if (IRIS_OWNED_TOOLS.includes(pending.tool)) {
        return await applyOwned(conversationId, turnId, pending, expected, deps)
    }
    if (pending.target.k !== 'character') {
        return { kind: 'ignored' }
    }
    const holder = holderOf(pending.target.id)
    if (holder.kind === 'gone') {
        return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
    }
    if (!holder.selected && deps?.unattended === undefined) {
        return { kind: 'not-open' }
    }
    applying.add(key)
    const isLive = (): boolean => applying.has(key) && !utilityRunLive(conversationId) && !conversationReadOnly(conversationId) && storedItemJson(conversationId, turnId, n) === expected
    try {
        const read = await readIrisCard(conversationId, turnId, n)
        if (read.kind === 'unusable') {
            return decide(conversationId, turnId, pending, 'unusable', expected, deps) ? { kind: 'decided', decision: 'unusable', outcome: null } : { kind: 'ignored' }
        }
        if (read.kind === 'not-resident') {
            return { kind: 'not-open' }
        }
        if (read.kind !== 'live') {
            if (read.kind === 'changed') {
                deps?.onLeft?.('changed')
            }
            return { kind: 'ignored' }
        }
        // A card that needs the person's review is applied only when that same object is ticked: an untick or a rebuilt
        // object (a reload) is refused with the card left pending, never decided.
        const review = await import('./irisReview.svelte')
        if (deps?.autoApproved === true) {
            review.approveReview(read.proposal)
        }
        if (review.needsReview(read.proposal) && !review.reviewReady(read.proposal)) {
            return { kind: 'ignored' }
        }
        const settle = (outcome: IrisApplyOutcome | null): HybridApplyResult => {
            if (outcome !== null && outcome.kind === 'wrong-character') {
                return { kind: 'not-open' }
            }
            const decision = decisionOf(outcome)
            if (decision === null) {
                return { kind: 'ignored' }
            }
            return decide(conversationId, turnId, pending, decision, expected, deps) ? { kind: 'decided', decision, outcome } : { kind: 'ignored' }
        }
        const applierDeps = deps?.loadService === undefined ? undefined : { loadService: deps.loadService }
        let settled: HybridApplyResult | null = null
        let outcome: IrisApplyOutcome | null = null
        try {
            const { applyIrisProposal } = await import('./irisApply')
            const unattended = deps?.unattended
            outcome = unattended === undefined
                ? await applyIrisProposal(read.proposal, isLive, applierDeps)
                : await applyIrisProposal(read.proposal, isLive, applierDeps, async (write) => {
                    let written: IrisApplyOutcome = { kind: 'failed' }
                    settled = await writeInOneSave(conversationId, pending, unattended, () => {
                        written = write()
                        return settle(written)
                    })
                    return written
                })
        } catch {
            outcome = null
        }
        // A write step that ran has settled the card already; an unattended apply that never reached it left the card.
        if (settled !== null) {
            return settled
        }
        return deps?.unattended === undefined ? settle(outcome) : { kind: 'ignored' }
    } finally {
        applying.delete(key)
    }
}

/**
 * Applies the pending cards of a finished turn one after another, for a chat whose user chose "auto-approve everything".
 * `allowed` is asked before each card, so a switch back to Ask leaves the rest as cards; so does a card that can't be applied now.
 */
export async function autoApplyTurnCards(conversationId: string, turnId: string, allowed: () => Promise<boolean>, deps?: HybridCardDeps): Promise<void> {
    const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    if (read === null || read.kind !== 'items') {
        return
    }
    for (const shape of read.items) {
        if (shape.kind !== 'pending') {
            continue
        }
        if (!(await allowed())) {
            return
        }
        try {
            await applyHybridCard(conversationId, turnId, shape.n, { ...deps, autoApproved: true })
        } catch (error) {
            console.error('Iris: A suggestion could not be applied:', error)
        }
    }
}

/**
 * The person's Discard of card `n`: a no-op while that card's Apply is in flight. A card that reads `changed` is decided
 * `stale`, one that reads `unusable` is decided `unusable`, any other `discarded`. No character is touched.
 */
export async function discardHybridCard(conversationId: string, turnId: string, n: number, deps?: HybridCardDeps): Promise<HybridApplyResult> {
    const key = keyOf(conversationId, turnId, n)
    if (applying.has(key) || conversationReadOnly(conversationId)) {
        return { kind: 'ignored' }
    }
    const pending = pendingOf(conversationId, turnId, n)
    const expected = storedItemJson(conversationId, turnId, n)
    if (pending === null || expected === null) {
        return { kind: 'ignored' }
    }
    const read = await readIrisCard(conversationId, turnId, n)
    const decision: IrisDecision = read.kind === 'changed' ? 'stale' : read.kind === 'unusable' ? 'unusable' : 'discarded'
    if (applying.has(key)) {
        return { kind: 'ignored' }
    }
    return decide(conversationId, turnId, pending, decision, expected, deps) ? { kind: 'decided', decision, outcome: null } : { kind: 'ignored' }
}

/** Item `n` of a stored turn when it is decided as applied. */
function appliedOf(conversationId: string, turnId: string, n: number): DecidedIrisItem | null {
    const turn = getSavedConversation(conversationId)?.turns.find((candidate) => candidate.id === turnId && candidate.role === 'assistant')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    const shape = read !== null && read.kind === 'items' ? read.items.find((candidate) => candidate.n === n) : undefined
    return shape !== undefined && shape.kind === 'decided' && shape.item.outcome === 'applied' ? shape.item : null
}

/**
 * The person's Undo of the applied card `n`: puts back the values it replaced while every one of them is still the applied
 * value. A live run does not block it, as it writes no conversation; a read-only conversation does.
 */
export async function undoHybridCard(conversationId: string, turnId: string, n: number, deps?: HybridCardDeps): Promise<IrisUndoResult> {
    const item = conversationReadOnly(conversationId) ? null : appliedOf(conversationId, turnId, n)
    const expected = storedItemJson(conversationId, turnId, n)
    if (item === null || expected === null) {
        return 'ignored'
    }
    try {
        const { undoOwnedCard } = await import('./irisOwnedApply')
        return await undoOwnedCard(item, {
            isLive: () => !conversationReadOnly(conversationId) && storedItemJson(conversationId, turnId, n) === expected,
            requestSave: deps?.requestSave ?? requestSaveLater,
            load: deps?.owned?.load,
            loadService: deps?.loadService,
        })
    } catch (error) {
        console.error('Iris: A suggestion could not be undone:', error)
        return 'failed'
    }
}
