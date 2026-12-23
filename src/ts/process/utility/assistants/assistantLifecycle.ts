import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { readAssistantBinding } from '../conversations/conversationModel'
import { readableConversations } from '../conversations/conversationStore'
import { refreshAssistantTier, stopAssistantRun } from '../utilityConversation.svelte'
import { utilityRunLive } from '../utilityRuns.svelte'
import {
    assistantAcceptsWork, assistantLabel, clearAssistantDeleting, findAssistant, isAssistantDeleting, markAssistantDeleting, type AssistantView,
} from './assistantModel'
import { removeAssistantRecord } from './assistantStore'
import { isBuiltinIris } from './builtinIris'
import { notifyAssistantDeleting, removeBindingAfterDelete } from '../speech/voiceStore'
import {
    ASSISTANT_DELETE_PREPARE_MS, assistantDeleteStepsInOrder, registerAssistantDeleteStep, resetAssistantDeleteSteps, type AssistantDeleteNote, type AssistantDeleteStep,
} from './assistantDeleteSteps'

export { ASSISTANT_DELETE_PREPARE_MS, registerAssistantDeleteStep, resetAssistantDeleteSteps, type AssistantDeleteNote, type AssistantDeleteStep }

/**
 * The deletion of a Hybrid assistant, as an ordered contract other features join.
 *
 * A feature that keeps data scoped to an assistant (the permission grants, the memory) registers a step at app init; a step
 * registered later from a lazily loaded module would miss deletes that ran before it. Order bands are reserved: the workspace
 * takes 50, grants 100 and memory 200. A step must call `assistantAcceptsWork` synchronously before any late write it makes
 * under the id. A step's `invalidate` must not throw: one that does ends the delete as `failed` before any `remove`, and a
 * step that held something in its own `invalidate` (the workspace's hold) then keeps it until reload.
 *
 * `deleteAssistant` asks first, then in one synchronous stretch marks the id as deleting and runs every step's `invalidate`;
 * it then awaits each `remove` in order. Only when all succeeded is the record removed, again with no wait between reading
 * the live list and assigning it. A failing step stops the delete and keeps the assistant, its default mark and its
 * conversations. Conversations are never touched: their raw history stays, and the bound ones open read-only.
 *
 * `invalidate` must be idempotent: a delete that failed at a later step is retried, and the retry calls every `invalidate`
 * again. The stopped run of a bound conversation still stores its own settled turn in that conversation; that is history,
 * not work under the assistant, and it never touches the assistant list.
 */

export interface AssistantDeleteInfo {
    name: string
    isDefault: boolean
    /** The readable conversations bound to the assistant; they stay. */
    conversations: number
    /** A reply of a bound conversation is in progress and will be stopped. */
    running: boolean
    /** Each step's description, in step order. */
    lines: string[]
}

export type AssistantDeleteResult =
    | { ok: true, notes?: AssistantDeleteNote[] }
    | { ok: false, reason: 'absent' | 'busy' | 'declined' | 'builtin' }
    | { ok: false, reason: 'failed', failed: string }

export { assistantAcceptsWork, assistantLabel }

function boundConversations(id: string): string[] {
    const bound: string[] = []
    for (const conversation of readableConversations()) {
        const binding = readAssistantBinding(conversation.record)
        if (binding.kind === 'bound' && binding.id === id) {
            bound.push(conversation.id)
        }
    }
    return bound
}

function infoOf(view: AssistantView, id: string): AssistantDeleteInfo {
    const bound = boundConversations(id)
    return {
        name: assistantLabel(view),
        isDefault: DBState.db.defaultUtilityAssistantId === id,
        conversations: bound.length,
        running: bound.some((conversationId) => utilityRunLive(conversationId)),
        lines: assistantDeleteStepsInOrder().map((step) => step.describe(view)).filter((line): line is string => line !== null),
    }
}

/**
 * Runs every step's `prepare` at once and waits for all of them, but no longer than `ASSISTANT_DELETE_PREPARE_MS`. An async
 * wrapper turns a synchronous throw into a rejection, and a rejection or a timeout is tolerated: the step then describes
 * what it knows.
 */
async function runPrepares(id: string): Promise<void> {
    const settled = Promise.allSettled(assistantDeleteStepsInOrder().map(async (step) => step.prepare?.(id)))
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ASSISTANT_DELETE_PREPARE_MS)
    })
    try {
        await Promise.race([settled, timeout])
    } finally {
        clearTimeout(timer)
    }
}

/** The confirmation text of a deletion, composed from its info. */
export function assistantDeleteConfirmText(info: AssistantDeleteInfo): string {
    const parts = [language.utility.assistantDeleteConfirm(info.name)]
    if (info.isDefault) {
        parts.push(language.utility.assistantDeleteDefault)
    }
    if (info.conversations > 0) {
        parts.push(language.utility.assistantDeleteHistory(info.conversations))
    }
    if (info.running) {
        parts.push(language.utility.assistantDeleteRunning)
    }
    parts.push(...info.lines)
    return parts.join('\n')
}

/**
 * The built-in Iris is never deleted: its id is what its conversations, its history and the default bind to, and a re-seed
 * after a delete would bring it back on every boot. The refusal comes before any lookup and before the confirm.
 */
export async function deleteAssistant(id: string, confirm: (info: AssistantDeleteInfo) => Promise<boolean>): Promise<AssistantDeleteResult> {
    if (isBuiltinIris(id)) {
        return { ok: false, reason: 'builtin' }
    }
    const first = findAssistant(id)
    if (first === undefined) {
        return { ok: false, reason: 'absent' }
    }
    if (isAssistantDeleting(id)) {
        return { ok: false, reason: 'busy' }
    }
    // The steps that read before the confirmation get one bounded wait, and only when some step has a `prepare`. The view is
    // read again afterwards, so the confirmation describes what exists after the wait.
    let shown = first
    if (assistantDeleteStepsInOrder().some((step) => step.prepare !== undefined)) {
        await runPrepares(id)
        const fresh = findAssistant(id)
        if (fresh === undefined) {
            return { ok: false, reason: 'absent' }
        }
        shown = fresh
    }
    // The other wait before the stretch below. A second delete of the same id started meanwhile is refused at the check above
    // only once this one has marked the id, so the mark is taken right after the answer.
    if (!(await confirm(infoOf(shown, id)))) {
        return { ok: false, reason: 'declined' }
    }
    if (findAssistant(id) === undefined) {
        return { ok: false, reason: 'absent' }
    }
    if (isAssistantDeleting(id)) {
        return { ok: false, reason: 'busy' }
    }
    // One synchronous stretch: nothing may start or write under this id from here on.
    const held = assistantDeleteStepsInOrder()
    markAssistantDeleting(id)
    // Announces the deletion so active speech of this assistant stops first; it isolates every listener and never throws.
    notifyAssistantDeleting(id)
    let failedKey: string | null = null
    try {
        stopAssistantRun(id)
    }
    catch (error) {
        console.error(error)
        failedKey = 'run'
    }
    for (const step of held) {
        if (failedKey !== null) {
            break
        }
        try {
            step.invalidate(id)
        }
        catch (error) {
            console.error(error)
            failedKey = step.key
        }
    }
    if (failedKey !== null) {
        // The assistant stays usable and the delete can be retried.
        clearAssistantDeleting(id)
        refreshAssistantTier(id)
        return { ok: false, reason: 'failed', failed: failedKey }
    }
    const notes: AssistantDeleteNote[] = []
    for (const step of held) {
        try {
            const note = await step.remove(id)
            if (typeof note === 'string') {
                notes.push(note)
            }
        }
        catch (error) {
            console.error(error)
            clearAssistantDeleting(id)
            refreshAssistantTier(id)
            return { ok: false, reason: 'failed', failed: step.key }
        }
    }
    // Synchronous again: the live list is read at assign time, so an edit or a new assistant made while the steps ran stays.
    removeAssistantRecord(id)
    // The voice binding goes only after the record did; not awaited and never rejecting, so the delete's result and timing stay.
    void removeBindingAfterDelete(id)
    clearAssistantDeleting(id)
    refreshAssistantTier(id)
    return notes.length > 0 ? { ok: true, notes } : { ok: true }
}
