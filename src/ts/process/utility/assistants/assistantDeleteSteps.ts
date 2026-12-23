import type { AssistantView } from './assistantModel'

/**
 * The registry of assistant delete steps, apart from `assistantLifecycle` so the app-init module can register a step without
 * loading the lazily loaded Utility graph that the lifecycle pulls in. `assistantLifecycle` re-exports these names unchanged.
 */

/** What a step's `remove` reports without failing the delete; the manager turns each into a notice after the assistant is gone. */
export type AssistantDeleteNote = 'grants-not-saved'

export interface AssistantDeleteStep {
    key: string
    order: number
    /**
     * Awaited before the confirmation text is built, so `describe` can name what a server-side read found. Bounded by the
     * lifecycle (`ASSISTANT_DELETE_PREPARE_MS`); a rejection, a synchronous throw or a timeout is tolerated and the delete goes on.
     * It must not write, and what it learned is sealed by `describe`: a prepare that finishes later changes nothing.
     */
    prepare?: (id: string) => Promise<void>
    /** One line for the confirmation about what this step removes, or null for none. */
    describe: (view: AssistantView) => string | null
    /** Synchronous: from now on nothing may be started or written under this id. */
    invalidate: (id: string) => void
    /** Removes this step's data of the assistant. A throw or a rejection stops the whole delete; a returned note does not. */
    remove: (id: string) => Promise<AssistantDeleteNote | void> | AssistantDeleteNote | void
}

/** The longest the lifecycle waits for every step's `prepare` together before it builds the confirmation. */
export const ASSISTANT_DELETE_PREPARE_MS = 5000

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

/** The registered steps in order; a copy, so a caller cannot change the registry. */
export function assistantDeleteStepsInOrder(): AssistantDeleteStep[] {
    return [...steps]
}

/** Test seam: drops every registered step. */
export function resetAssistantDeleteSteps(): void {
    steps.length = 0
}
