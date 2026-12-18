import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { assistantDeleteStepsInOrder, registerAssistantDeleteStep } from './assistantDeleteSteps'
import { entryCarriesAssistant, readMemory } from './memoryModel'
import { removeAssistantMemory } from './memoryStore'

/**
 * The memory step of an assistant delete (order 200, the band `assistantLifecycle` reserves for it). Registered once from the
 * app-init boot, so no delete can run before it exists.
 *
 * This module imports only the leaf registry, the model and the store, never `assistantLifecycle` (which loads the lazily
 * loaded Utility graph) and never the Utility conversation module.
 */

const MEMORY_STEP_KEY = 'memory'

/**
 * The confirmation line of the delete: null when no note and no stored entry of either kind carries the id; the exact note
 * count when every entry carrying the id is readable; a line without a count when any entry carrying the id cannot be read.
 */
function describeMemory(id: string | null): string | null {
    if (id === null) {
        return null
    }
    const state = readMemory(DBState.db.utilityMemory)
    if (state.kind !== 'usable') {
        return null
    }
    const notes = state.notes.filter((note) => note.readable && note.assistantId === id).length
    const unreadable = state.rawNotes.some((entry, index) => !state.notes[index].readable && entryCarriesAssistant(entry, id))
        || state.rawSuppressed.some((entry, index) => !state.suppressions[index].readable && entryCarriesAssistant(entry, id))
    if (unreadable) {
        return language.utility.assistantDeleteMemoryLine(null)
    }
    return notes > 0 ? language.utility.assistantDeleteMemoryLine(notes) : null
}

/**
 * Adds the memory step to the assistant delete, unless the registry already holds it. `invalidate` is a synchronous no-op:
 * there is no derived state to drop, and the barrier for new work is `assistantAcceptsWork`. `remove` drops the assistant's
 * notes and suppressions, the unreadable ones carrying the id included; a container this build cannot read is left untouched
 * and the step succeeds.
 */
export function registerAssistantMemoryDeleteStep(): void {
    if (assistantDeleteStepsInOrder().some((step) => step.key === MEMORY_STEP_KEY)) {
        return
    }
    registerAssistantDeleteStep({
        key: MEMORY_STEP_KEY,
        order: 200,
        describe: (view) => describeMemory(view.id),
        invalidate: () => undefined,
        remove: (id) => {
            const result = removeAssistantMemory(id)
            if (result.ok === false && result.reason !== 'container') {
                throw new Error(`assistant memory could not be removed (${result.reason})`)
            }
        },
    })
}
