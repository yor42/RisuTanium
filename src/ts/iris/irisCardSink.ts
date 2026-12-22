/**
 * The proposal sink of a saved Hybrid run. It turns each suggestion the model proposes into the draft that the turn stores
 * (tool, target, the model's arguments without `id`, and the fingerprint of the facts it was made against) and shows
 * nothing itself: the card is read back from the stored turn. A leaf: no Studio or sanitizer graph is imported.
 */
import type { JsonObject } from '../storage/blockFrame'
import { turnBudget } from '../process/utility/conversations/conversationModel'
import { irisCardBytes, IRIS_CARD_TOOLS, type IrisCardDraft } from '../process/utility/conversations/irisCards'
import { fpOf } from './irisCardFacts'
import type { IrisProposalSink } from './irisProposalSink'

export interface IrisCardSinkInput {
    /** The most pending suggestions the conversation may hold, read once at run start. */
    limit: number
    /** The pending suggestions the conversation already holds. */
    storedPending: number
    turnBytesLimit: number
    signal: AbortSignal
    /** Whether the run may still use app data (the run's `stillAllowed`). */
    allowed: () => boolean
}

export interface IrisCardSink {
    sink: IrisProposalSink
    /** The drafts this run has stored so far, in order. */
    items: () => IrisCardDraft[]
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

export function createIrisCardSink(input: IrisCardSinkInput): IrisCardSink {
    const held: IrisCardDraft[] = []
    let heldBytes = 0
    let sizeRefused = false
    const refuse = (size = false): false => {
        sizeRefused = size
        return false
    }
    const sink: IrisProposalSink = (proposal, origin) => {
        sizeRefused = false
        if (origin === undefined || !IRIS_CARD_TOOLS.includes(origin.tool) || input.signal.aborted || input.allowed() !== true) {
            return false
        }
        if (input.storedPending + held.length >= input.limit) {
            return false
        }
        const args = argsWithoutId(origin.args)
        if (args === null || proposal.chaId === '') {
            return false
        }
        const draft: IrisCardDraft = { tool: origin.tool, target: { k: 'character', id: proposal.chaId }, args, fp: fpOf(proposal) }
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
    return { sink, items: () => held.map((draft) => ({ ...draft })) }
}
