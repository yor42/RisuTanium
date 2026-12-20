import { DBState } from '../../../stores.svelte'
import { isAssistantDeleting, readAssistants } from '../assistants/assistantModel'
import type { AssistantLookup } from './voiceTypes'

/**
 * The live assistant lookup of the voice resolver: the only voice module that reads the page's assistant list, so the other
 * voice modules load in plain Node. An id is `ok` only for exactly one readable record that is not being deleted. An id the
 * list repeats is `duplicate` (the assistant reader marks the repeat unreadable, so it is judged here by raw count), and an
 * id that no readable record carries is `unknown`.
 */
export function liveAssistantLookup(): AssistantLookup {
    return {
        find(id: string) {
            const views = readAssistants(DBState.db.utilityAssistants)
            const carriers = views.filter((view) => typeof view.raw === 'object' && view.raw !== null && (view.raw as { id?: unknown }).id === id)
            if (carriers.length > 1) {
                return 'duplicate'
            }
            if (!views.some((view) => view.readable && view.id === id)) {
                return 'unknown'
            }
            return isAssistantDeleting(id) ? 'deleting' : 'ok'
        },
    }
}
