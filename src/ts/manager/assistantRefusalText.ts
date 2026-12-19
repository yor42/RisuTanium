import { language } from '../../lang'
import { MAX_ASSISTANTS, readAssistants } from '../process/utility/assistants/assistantModel'
import type { AssistantRefusal } from '../process/utility/assistants/assistantStore'
import { DBState } from '../stores.svelte'

/** How many stored entries this version cannot read; they count toward the limit of assistants. */
export function unreadableAssistantCount(): number {
    return readAssistants(DBState.db.utilityAssistants).filter((view) => !view.readable).length
}

/** The words for one refusal of an assistant write. Each refusal has its own language key; the limit also names the unreadable records. */
export function assistantRefusalText(reason: AssistantRefusal): string {
    const text = language.utility.manager
    switch (reason) {
        case 'container':
            return text.refusalContainer
        case 'absent':
            return text.refusalAbsent
        case 'unreadable':
            return text.refusalUnreadable
        case 'preset-gone':
            return text.refusalPresetGone
        case 'limit':
            return text.refusalLimit(MAX_ASSISTANTS, unreadableAssistantCount())
        case 'deleting':
            return text.refusalDeleting
    }
}
