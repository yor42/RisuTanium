import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { readAssistantBinding } from '../conversations/conversationModel'
import { readableConversations } from '../conversations/conversationStore'
import { refreshAssistantTier, stopAssistantRun } from '../utilityConversation.svelte'
import { utilityRunLive } from '../utilityRuns.svelte'
import {
    assistantAcceptsWork, clearAssistantDeleting, findAssistant, isAssistantDeleting, markAssistantDeleting, type AssistantView,
} from './assistantModel'
import { removeAssistantRecord } from './assistantStore'

/**
 * The deletion of a Hybrid assistant, as an ordered contract other features join.
 *
 * A feature that keeps data scoped to an assistant (the permission grants, the memory) registers a step at app init; a step
 * registered later from a lazily loaded module would miss deletes that ran before it. Order bands are reserved: grants take
 * 100 and memory 200. A step must call `assistantAcceptsWork` synchronously before any late write it makes under the id.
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

export interface AssistantDeleteStep {
    key: string
    order: number
    /** One line for the confirmation about what this step removes, or null for none. */
    describe: (view: AssistantView) => string | null
    /** Synchronous: from now on nothing may be started or written under this id. */
    invalidate: (id: string) => void
    /** Removes this step's data of the assistant. A throw or a rejection stops the whole delete. */
    remove: (id: string) => Promise<void> | void
}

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
    | { ok: true }
    | { ok: false, reason: 'absent' | 'busy' | 'declined' }
    | { ok: false, reason: 'failed', failed: string }

const steps: AssistantDeleteStep[] = []

/** Adds a delete step; the returned function removes it again. A repeated key or order throws. */
export function registerAssistantDeleteStep(step: AssistantDeleteStep): () => void {
    if (steps.some((held) => held.key === step.key)) {
        throw new Error(`assistant delete step "${step.key}" is already registered`)
    }
    if (steps.some((held) => held.order === step.order)) {
        throw new Error(`assistant delete step order ${step.order} is already registered`)
    }
    steps.push(step)
    steps.sort((a, b) => a.order - b.order)
    return () => {
        const at = steps.indexOf(step)
        if (at >= 0) {
            steps.splice(at, 1)
        }
    }
}

/** Test seam: drops every registered step. */
export function resetAssistantDeleteSteps(): void {
    steps.length = 0
}

export { assistantAcceptsWork }

/** The name an assistant is shown by: its own, else its preset's, else its position. */
export function assistantLabel(view: AssistantView): string {
    if (view.name !== null && view.name.trim() !== '') {
        return view.name
    }
    const preset = DBState.db.taskPresets?.find((candidate) => candidate.id === view.presetId)
    return preset !== undefined && preset.name.trim() !== '' ? preset.name : `#${view.index + 1}`
}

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
        lines: steps.map((step) => step.describe(view)).filter((line): line is string => line !== null),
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

export async function deleteAssistant(id: string, confirm: (info: AssistantDeleteInfo) => Promise<boolean>): Promise<AssistantDeleteResult> {
    const first = findAssistant(id)
    if (first === undefined) {
        return { ok: false, reason: 'absent' }
    }
    if (isAssistantDeleting(id)) {
        return { ok: false, reason: 'busy' }
    }
    // The only wait before the stretch below. A second delete of the same id started meanwhile is refused at the check above
    // only once this one has marked the id, so the mark is taken right after the answer.
    if (!(await confirm(infoOf(first, id)))) {
        return { ok: false, reason: 'declined' }
    }
    if (findAssistant(id) === undefined) {
        return { ok: false, reason: 'absent' }
    }
    if (isAssistantDeleting(id)) {
        return { ok: false, reason: 'busy' }
    }
    // One synchronous stretch: nothing may start or write under this id from here on.
    const held = [...steps]
    markAssistantDeleting(id)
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
    for (const step of held) {
        try {
            await step.remove(id)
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
    clearAssistantDeleting(id)
    refreshAssistantTier(id)
    return { ok: true }
}
