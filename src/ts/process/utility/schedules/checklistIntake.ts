import { saveAndWait } from 'src/ts/storage/commitWait'
import { readOnlyReason, type Conversation } from '../conversations/conversationModel'
import { storeRunChecklist } from '../conversations/conversationStore'
import { listState, readChecklistRecord, replyTurnOf, tookSteps, type ChecklistBlob } from './checklistRecord'
import type { IntakeSeams } from './scheduleIntake'
import { blocked, consume, importInOrder, type Listed, type SummaryIntakeSeams } from './summaryIntake'

/**
 * The import of the checklists an attended Node page finds in the outbox, after the replies and summaries of the same listing.
 * A list is stored only into a chat that holds its reply, over the list its run started from or already equal to its own, and
 * in the same assignment as the reply's step. A record is removed only after a confirmed save on a tree proven current, or,
 * for a deleted chat, once a proven tree shows it gone. A list that the chat has changed since stays out and is named in the
 * warning of the run's blocked tools, by the one page whose removal took the record.
 */

export interface ChecklistIntakeSeams extends Omit<SummaryIntakeSeams, 'addUsage'>, Pick<IntakeSeams, 'reload'> { }

type ReadableList = NonNullable<ReturnType<typeof readChecklistRecord>>

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A deliverable listed record with what orders it, or null for one that says neither which conversation nor when. */
function listedOf(raw: unknown): Listed<ReadableList> | null {
    const item = readChecklistRecord(raw)
    if (item !== null) {
        return { item, conversationId: item.blob.conversationId, createdAt: item.blob.createdAt }
    }
    if (!isRecord(raw) || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const blob = raw.header.blob
    return isRecord(blob) && typeof blob.conversationId === 'string' && typeof blob.createdAt === 'number'
        ? { item: null, conversationId: blob.conversationId, createdAt: blob.createdAt }
        : null
}

/** The warning of a list that was not stored, as for a refused tool call; nothing under `skip`. A failure is only logged. */
async function warn(key: string, blob: ChecklistBlob, saved: Conversation): Promise<void> {
    try {
        const at = saved.turns.findIndex((turn) => turn.id === `${blob.reply}/a`)
        const asked = at > 0 ? saved.turns[at - 1] : undefined
        const { reportRecord } = await import('./scheduleToolReport')
        await reportRecord(key, {
            conversationId: blob.conversationId,
            text: asked?.role === 'user' ? asked.content : null,
            tools: {
                ran: 0, policy: blob.policy,
                exceptions: [{ tool: 'update_checklist', cap: 'free', outcome: 'denied', reason: 'checklist-changed', n: 1 }],
            },
        })
    } catch (error) {
        console.error('Schedules: A kept checklist could not be reported:', error)
    }
}

/** One record. True when it has left the outbox; false when it stays, and with it the later ones of its conversation. */
async function importOne(seams: ChecklistIntakeSeams, key: string, blob: ChecklistBlob): Promise<boolean> {
    const { conversationId } = blob
    const here = seams.saved(conversationId)
    // Asked before the proof: a page commits a reply before it removes its record, so a gone record's reply is in the proven tree.
    let replyGone = false
    if (here === undefined || replyTurnOf(here, blob) === undefined) {
        const answer = await seams.host.outboxRead(blob.reply, 0, 1)
        replyGone = answer.kind === 'refused' && answer.code === 'schedule-outbox-not-found'
    }
    const proof = await seams.currentTree(() => ({ saved: seams.saved(conversationId), gone: seams.conversationGone(conversationId) }))
    if (!proof.current) {
        return false
    }
    if (proof.value.gone) {
        return !blocked(seams) && await consume(seams, key) !== 'kept'
    }
    if (proof.value.saved === undefined || readOnlyReason(proof.value.saved) !== null) {
        return false
    }
    const deps = seams.commitDeps()
    // The synchronous stretch: nothing here awaits, so the checks and the store see one state of the page.
    const step = ((): { before: number, kept: Conversation | null } | null => {
        if (blocked(seams) || seams.busyOn(conversationId)) {
            return null
        }
        const now = seams.saved(conversationId)
        if (now === undefined || readOnlyReason(now) !== null) {
            return null
        }
        const state = listState(now, blob)
        if (state === 'unreadable' || (state === 'no-reply' && !replyGone)) {
            return null
        }
        const turn = replyTurnOf(now, blob)
        if (state === 'fits' && turn !== undefined) {
            const before = deps.getMarkCount()
            if (!storeRunChecklist(conversationId, blob.items, turn.id, tookSteps(turn)).ok) {
                return null
            }
            seams.reload(conversationId)
            return { before, kept: null }
        }
        // Nothing is written, and the save request adds a mark of its own: a commit past `count - 1` covers the earlier writes.
        return { before: Math.max(0, deps.getMarkCount() - 1), kept: state === 'changed' ? now : null }
    })()
    if (step === null) {
        return false
    }
    const exit = await saveAndWait(deps, step.before, new AbortController().signal)
    if (exit !== 'covered' || seams.cannotSave() !== null) {
        return false
    }
    const answer = await consume(seams, key)
    if (answer === 'removed' && step.kept !== null) {
        await warn(key, blob, step.kept)
    }
    return answer !== 'kept'
}

/** Imports the listed checklist records, one after the other, oldest first. */
export function importChecklists(items: readonly unknown[], seams: ChecklistIntakeSeams): Promise<void> {
    return importInOrder(items, listedOf, ({ key, blob }) => importOne(seams, key, blob), 'checklist')
}
