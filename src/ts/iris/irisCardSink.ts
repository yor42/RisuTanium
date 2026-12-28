/**
 * The proposal sink of a saved Hybrid run. It turns each suggestion the model proposes into the draft that the turn stores
 * (tool, target, the model's arguments without `id`, and the fingerprint of the facts it was made against) and shows
 * nothing itself: the card is read back from the stored turn. A leaf: no Studio or sanitizer graph is imported.
 */
import type { JsonObject } from '../storage/blockFrame'
import { turnBudget } from '../process/utility/conversations/conversationModel'
import { irisCardBytes, irisCardText, IRIS_CARD_TOOLS, IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, IRIS_LIFECYCLE_TOOLS, IRIS_MODULE_TOOLS, IRIS_OWNED_TOOLS, IRIS_PRESET_TOOLS, IRIS_SETTINGS_TOOL, type IrisCardDraft, type IrisCardTarget } from '../process/utility/conversations/irisCards'
import { fpOf, LIFECYCLE_FP } from './irisCardFacts'
import type { IrisLifecycleDraft, IrisLifecycleStored, IrisOwnedDraft, IrisOwnedStored, IrisProposalSink } from './irisProposalSink'

export interface IrisCardSinkInput {
    /** The most pending suggestions the conversation may hold, read once at run start. */
    limit: number
    /** The pending suggestions the conversation already holds. */
    storedPending: number
    /** The most delete and new-character suggestions the conversation may hold; each also counts toward `limit`. Absent reads as 1. */
    toolLimits?: { delete: number, create: number }
    /** The delete and new-character suggestions the conversation already holds pending. Absent reads as 0. */
    storedByTool?: { delete: number, create: number }
    turnBytesLimit: number
    /** What earlier parts of this run suggested; it counts toward every limit, and an equal suggestion is not stored again. */
    earlier?: { drafts: readonly IrisCardDraft[], full: boolean }
    signal: AbortSignal
    /** Whether the run may still use app data (the run's `stillAllowed`). */
    allowed: () => boolean
}

export interface IrisCardSink {
    sink: IrisProposalSink
    /** The drafts of the run so far, those of its earlier parts first, in order. */
    items: () => IrisCardDraft[]
    /** Whether the person's card limit, or a lifecycle tool's own limit, refused a suggestion of this run or of an earlier part. */
    full: () => boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The model's arguments as plain JSON without `id`, or null when they are not an object. */
function argsWithoutId(args: unknown): JsonObject | null {
    if (!isRecord(args)) {
        return null
    }
    const copy = JSON.parse(JSON.stringify(args)) as JsonObject
    delete copy.id
    return copy
}

/** Whether `target` is the kind of whom `tool` makes a card: the settings, a persona, a module (with its `cha`) or a preset. */
function ownedTargetFits(tool: string, target: IrisCardTarget): boolean {
    if (tool === IRIS_SETTINGS_TOOL) {
        return target.k === 'settings'
    }
    if (IRIS_MODULE_TOOLS.includes(tool)) {
        return target.k === 'module' && target.id !== '' && target.cha !== ''
    }
    if (IRIS_PRESET_TOOLS.includes(tool)) {
        return target.k === 'preset' && target.id !== ''
    }
    return target.k === 'persona' && target.id !== ''
}

export function createIrisCardSink(input: IrisCardSinkInput): IrisCardSink {
    const held: IrisCardDraft[] = [...(input.earlier?.drafts ?? [])]
    let heldBytes = held.reduce((sum, draft) => sum + irisCardBytes(draft), 0)
    let sizeRefused = false
    let full = input.earlier?.full === true
    const earlierTexts = new Set((input.earlier?.drafts ?? []).map(irisCardText))
    /** A suggestion an earlier part already made; applying both could add one thing twice. */
    const made = (draft: IrisCardDraft): boolean => earlierTexts.has(irisCardText(draft))
    const refuse = (size = false): false => {
        sizeRefused = size
        return false
    }
    const sink: IrisProposalSink = (proposal, origin) => {
        sizeRefused = false
        if (origin === undefined || !IRIS_CARD_TOOLS.includes(origin.tool) || IRIS_LIFECYCLE_TOOLS.includes(origin.tool) || IRIS_OWNED_TOOLS.includes(origin.tool) || input.signal.aborted || input.allowed() !== true) {
            return false
        }
        const args = argsWithoutId(origin.args)
        const draft: IrisCardDraft | null = args === null || proposal.chaId === ''
            ? null : { tool: origin.tool, target: { k: 'character', id: proposal.chaId }, args, fp: fpOf(proposal) }
        // Before the limits: a repeat takes no place, so it must not mark the reply full.
        if (draft !== null && made(draft)) {
            return true
        }
        if (input.storedPending + held.length >= input.limit) {
            full = true
            return false
        }
        if (draft === null) {
            return false
        }
        const bytes = irisCardBytes(draft)
        // The cards of one turn take at most half of its budget, so the reply text always has room.
        if (heldBytes + bytes > Math.floor(turnBudget(input.turnBytesLimit) / 2)) {
            return refuse(true)
        }
        held.push(draft)
        heldBytes += bytes
        return true
    }
    sink.sizeRefused = () => sizeRefused
    sink.storeLifecycle = (lifecycle: IrisLifecycleDraft): IrisLifecycleStored => {
        sizeRefused = false
        if (!IRIS_LIFECYCLE_TOOLS.includes(lifecycle.tool) || input.signal.aborted || input.allowed() !== true) {
            return 'refused'
        }
        const args = argsWithoutId(lifecycle.args)
        const kindFits = lifecycle.tool === IRIS_CREATE_TOOL ? lifecycle.target.k === 'new-character' : lifecycle.target.k === 'character'
        const draft: IrisCardDraft | null = args === null || !kindFits
            ? null : { tool: lifecycle.tool, target: lifecycle.target, args, fp: LIFECYCLE_FP, ...(lifecycle.stamp === undefined ? {} : { stamp: lifecycle.stamp }) }
        if (draft !== null && made(draft)) {
            return 'stored'
        }
        if (input.storedPending + held.length >= input.limit) {
            full = true
            return 'limit'
        }
        const isDelete = lifecycle.tool === IRIS_DELETE_TOOL
        const toolLimit = (isDelete ? input.toolLimits?.delete : input.toolLimits?.create) ?? 1
        const stored = (isDelete ? input.storedByTool?.delete : input.storedByTool?.create) ?? 0
        if (stored + held.filter((draft) => draft.tool === lifecycle.tool).length >= toolLimit) {
            full = true
            return 'tool-limit'
        }
        if (draft === null) {
            return 'refused'
        }
        const bytes = irisCardBytes(draft)
        if (heldBytes + bytes > Math.floor(turnBudget(input.turnBytesLimit) / 2)) {
            sizeRefused = true
            return 'size'
        }
        held.push(draft)
        heldBytes += bytes
        return 'stored'
    }
    sink.storeOwned = (owned: IrisOwnedDraft): IrisOwnedStored => {
        sizeRefused = false
        if (!IRIS_OWNED_TOOLS.includes(owned.tool) || input.signal.aborted || input.allowed() !== true) {
            return 'refused'
        }
        const args = argsWithoutId(owned.args)
        const draft: IrisCardDraft | null = args === null || !ownedTargetFits(owned.tool, owned.target) || owned.fp === ''
            ? null : { tool: owned.tool, target: owned.target, args, fp: owned.fp }
        if (draft !== null && made(draft)) {
            return 'stored'
        }
        if (input.storedPending + held.length >= input.limit) {
            full = true
            return 'limit'
        }
        if (draft === null) {
            return 'refused'
        }
        const bytes = irisCardBytes(draft)
        if (heldBytes + bytes > Math.floor(turnBudget(input.turnBytesLimit) / 2)) {
            sizeRefused = true
            return 'size'
        }
        held.push(draft)
        heldBytes += bytes
        return 'stored'
    }
    return { sink, items: () => held.map((draft) => ({ ...draft })), full: () => full }
}
