import { DBState } from '../../../ts/stores.svelte'
import { findAssistant, isAssistantDeleting } from '../../../ts/process/utility/assistants/assistantModel'
import type { AssistantRefusal } from '../../../ts/process/utility/assistants/assistantStore'
import type { EnableRefusal } from '../../../ts/process/utility/assistants/memoryEnable'
import {
    DEFAULT_RECALL_COUNT, MAX_CONTAINER_BYTES, MAX_NOTE_CODE_POINTS, MAX_NOTES, MAX_RECALL_COUNT, MAX_SUPPRESSIONS, MIN_RECALL_COUNT, RECALL_SIZES, readMemory, type RecallSize,
} from '../../../ts/process/utility/assistants/memoryModel'
import type { MemoryRefusal } from '../../../ts/process/utility/assistants/memoryStore'

/**
 * What a refused memory action tells the user, as data: the name of a `language.utility.memory` entry and its parameters. No
 * text lives here; the screen maps the key to its translated string. A reason that needs no notice (a dismissed question)
 * gives null. Three cases depend on the state at the time of the call: `deleting` (the assistant is being deleted, or an
 * import removed it meanwhile), `unreadable` of the first-enable question (the stored answer, or the assistant record) and
 * `absent` of a note operation (the note, or the whole assistant, is gone). A reason this table does not know gives
 * `refusal.failed`.
 */

export type RefusalKey =
    | 'newerContainer'
    | 'newerLegacyChoice'
    | 'casualNewer'
    | 'refusal.deleting'
    | 'refusal.failed'
    | 'refusal.assistantGone'
    | 'refusal.assistantNewer'
    | 'refusal.noteGone'
    | 'refusal.noteNewer'
    | 'refusal.fullNotes'
    | 'refusal.fullSize'
    | 'refusal.fullLeftOut'
    | 'noteTooLong'
    | 'recallNewer'
    | 'recallInvalid'
    | 'recallTooSmall'
    | 'legacyNotAsked'

export type RefusalOperation =
    | 'set-flag'
    | 'enable'
    | 'change-answer'
    | 'add-note'
    | 'edit-note'
    | 'delete-note'
    | 'toggle-note'
    | 'clear-notes'
    | 'use-again'
    | 'set-recall'
    | 'set-recall-size'
    | 'enable-casual'
    | 'set-casual'
    | 'forget'

/** A reason code of any writer, a dismissed question, a request with no host, or a thrown error. */
export type RefusalReason = MemoryRefusal | AssistantRefusal | EnableRefusal | 'no-host' | 'failed'

/** Which limit a refused note write hit (see `capHit`): the note length, the note count or the container size. */
export type CapKind = 'length' | 'notes' | 'size' | 'entries'

export interface RefusalContext {
    assistantId?: string
    cap?: CapKind
    /** The recall size a `set-recall-size` was about. */
    size?: RecallSize
    /** What a `forget` was about: a recalled note or a recalled turn. */
    item?: 'note' | 'turn'
}

export interface RefusalKeyResult {
    key: RefusalKey
    params?: Record<string, number>
}

const NOTE_OPERATIONS: readonly RefusalOperation[] = ['edit-note', 'delete-note', 'toggle-note', 'use-again']

function only(key: RefusalKey, params?: Record<string, number>): RefusalKeyResult {
    return params === undefined ? { key } : { key, params }
}

const FAILED: RefusalKeyResult = { key: 'refusal.failed' }

function limitKey(operation: RefusalOperation, cap: CapKind | undefined): RefusalKeyResult {
    if (operation === 'enable' || operation === 'enable-casual' || operation === 'set-recall' || operation === 'set-recall-size') {
        return only('refusal.fullSize', { kb: MAX_CONTAINER_BYTES / 1024 })
    }
    if (operation === 'forget') {
        return cap === 'entries' ? only('refusal.fullLeftOut', { max: MAX_SUPPRESSIONS }) : only('refusal.fullSize', { kb: MAX_CONTAINER_BYTES / 1024 })
    }
    if (operation === 'add-note' || operation === 'edit-note') {
        if (cap === 'length') {
            return only('noteTooLong', { max: MAX_NOTE_CODE_POINTS })
        }
        return cap === 'notes' ? only('refusal.fullNotes', { max: MAX_NOTES }) : only('refusal.fullSize', { kb: MAX_CONTAINER_BYTES / 1024 })
    }
    return FAILED
}

function unreadableKey(operation: RefusalOperation, item: RefusalContext['item']): RefusalKeyResult {
    if (operation === 'forget') {
        return item === 'note' ? only('refusal.noteNewer') : only('refusal.assistantNewer')
    }
    if (operation === 'set-flag') {
        return only('refusal.assistantNewer')
    }
    if (operation === 'enable') {
        const state = readMemory(DBState.db.utilityMemory)
        return state.kind === 'usable' && state.choice.state === 'unreadable' ? only('newerLegacyChoice') : only('refusal.assistantNewer')
    }
    if (operation === 'enable-casual') {
        const state = readMemory(DBState.db.utilityMemory)
        return state.kind === 'usable' && state.choice.state === 'unreadable' ? only('newerLegacyChoice') : only('casualNewer')
    }
    if (operation === 'set-casual') {
        return only('casualNewer')
    }
    if (operation === 'change-answer') {
        return only('newerLegacyChoice')
    }
    if (operation === 'set-recall') {
        return only('recallNewer', { def: DEFAULT_RECALL_COUNT })
    }
    return NOTE_OPERATIONS.includes(operation) ? only('refusal.noteNewer') : FAILED
}

function absentKey(operation: RefusalOperation, assistantId: string | undefined, item: RefusalContext['item']): RefusalKeyResult {
    if (operation === 'change-answer') {
        return only('legacyNotAsked')
    }
    const assistantMissing = assistantId !== undefined && findAssistant(assistantId) === undefined
    if (operation === 'forget') {
        return item === 'note' && !assistantMissing ? only('refusal.noteGone') : only('refusal.assistantGone')
    }
    if (NOTE_OPERATIONS.includes(operation)) {
        return assistantMissing ? only('refusal.assistantGone') : only('refusal.noteGone')
    }
    return operation === 'set-recall' || operation === 'enable-casual' || operation === 'set-casual' ? FAILED : only('refusal.assistantGone')
}

/** The notice for a refused `operation`, or null when the outcome needs none. */
export function refusalKey(operation: RefusalOperation, reason: RefusalReason, ctx: RefusalContext = {}): RefusalKeyResult | null {
    switch (reason) {
        case 'dismissed':
            return null
        case 'no-host':
        case 'failed':
        case 'preset-gone':
            return FAILED
        case 'deleting':
            return ctx.assistantId !== undefined && isAssistantDeleting(ctx.assistantId) ? only('refusal.deleting') : only('refusal.assistantGone')
        case 'container':
            return operation === 'set-flag' ? only('refusal.assistantNewer') : only('newerContainer')
        case 'limit':
            return limitKey(operation, ctx.cap)
        case 'unreadable':
            if (operation === 'set-recall-size' && ctx.size !== undefined) {
                return only('recallNewer', { def: RECALL_SIZES[ctx.size].def })
            }
            return unreadableKey(operation, ctx.item)
        case 'absent':
            return absentKey(operation, ctx.assistantId, ctx.item)
        default:
            return FAILED
    }
}

/** The params of `recallInvalid`, kept beside the keys so the screen and the engine agree on the range. */
export const RECALL_INVALID_PARAMS: Record<string, number> = { min: MIN_RECALL_COUNT, max: MAX_RECALL_COUNT }
