import { language } from '../../lang'
import { alertConfirm } from '../alert'
import { assistantDeleteConfirmText, assistantLabel, deleteAssistant } from '../process/utility/assistants/assistantLifecycle'
import { findAssistant, liveAssistants } from '../process/utility/assistants/assistantModel'
import { duplicateAssistant } from '../process/utility/assistants/assistantStore'
import { copyNameFor } from '../storage/store2/fastForward/chatCopy'
import { assistantRefusalText } from './assistantRefusalText'

// Every change goes through the assistant store's writers and `deleteAssistant`; this module never touches the stored list.

/** The name a duplicate of assistant `id` gets: its label as a copy, free among the labels of the other assistants. Undefined when it is gone. */
export function assistantCopyName(id: string): string | undefined {
    const view = findAssistant(id)
    if (view === undefined) {
        return undefined
    }
    const taken = new Set(liveAssistants().map((other) => assistantLabel(other)))
    return copyNameFor(assistantLabel(view), taken)
}

export type DuplicateOutcome = { ok: true, id: string } | { ok: false, text: string }

/** Duplicates through `duplicateAssistant` (setup only: the store copies no notes and no grants) under the copy name. */
export function duplicateFromManager(id: string): DuplicateOutcome {
    const name = assistantCopyName(id)
    if (name === undefined) {
        return { ok: false, text: assistantRefusalText('absent') }
    }
    const made = duplicateAssistant(id, name)
    return 'reason' in made ? { ok: false, text: assistantRefusalText(made.reason) } : { ok: true, id: made.id }
}

export interface DeleteOutcome {
    deleted: boolean
    /** What to tell the person: why nothing was deleted, or a caveat of a delete that went through; null when there is none or the person declined. */
    notice: string | null
}

/**
 * Deletes only through `deleteAssistant`, asking with the confirm text of its info verbatim (the step lines included). `deleting`
 * holds the id from the tap until the result, so the controls of that assistant stay off while the question is open too.
 */
export async function deleteFromManager(id: string, deleting: Set<string>): Promise<DeleteOutcome> {
    if (deleting.has(id)) {
        return { deleted: false, notice: null }
    }
    deleting.add(id)
    try {
        const result = await deleteAssistant(id, (info) => alertConfirm(assistantDeleteConfirmText(info)))
        if (!('reason' in result)) {
            return { deleted: true, notice: result.notes?.includes('grants-not-saved') ? language.utility.manager.deleteGrantsNotSaved : null }
        }
        switch (result.reason) {
            case 'absent':
                return { deleted: false, notice: language.utility.manager.deleteAbsent }
            case 'busy':
                return { deleted: false, notice: language.utility.manager.deleteBusy }
            case 'failed':
                return { deleted: false, notice: language.utility.manager.deleteFailed(result.failed) }
            case 'declined':
                return { deleted: false, notice: null }
            case 'builtin':
                return { deleted: false, notice: language.utility.manager.deleteBuiltin }
        }
    }
    finally {
        deleting.delete(id)
    }
}
