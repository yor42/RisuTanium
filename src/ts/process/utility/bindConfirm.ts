import { language } from 'src/lang'
import { DBState } from '../../stores.svelte'
import { assistantHoldsFolderAccess } from '../../manager/assistantFolders.svelte'
import { assistantLabel, findAssistant } from './assistants/assistantModel'
import { readMemory } from './assistants/memoryModel'
import { runIdsOfConversation } from './schedules/scheduleList'

/**
 * The text a bind asks the user to confirm: the lead, one memory line (older chats left out, memory off, or memory on), the
 * preset the chat will use, the read-only consequence of deleting the assistant, the folder access line unless the
 * assistant is known to hold none, and, only when the conversation has scheduled runs, that they are paused. Read live from
 * the assistant, the memory container, the folder grants snapshot and the schedule list.
 */
export function bindConfirmText(conversationId: string, assistantId: string): string {
    const view = findAssistant(assistantId)
    const name = view === undefined ? '' : assistantLabel(view)
    const memory = readMemory(DBState.db.utilityMemory)
    const excluded = memory.kind === 'usable' && memory.choice.state === 'readable' && memory.choice.choice === 'exclude'
    const lines = [
        language.utility.bind.bindConfirmLead(name),
        excluded
            ? language.utility.bind.bindMemoryExcluded
            : view?.memory === true
                ? language.utility.bind.bindMemoryOn(name)
                : language.utility.bind.bindMemoryOff(name),
        language.utility.bind.bindPreset(name),
        language.utility.bind.bindDeleteReadOnly(name),
    ]
    // Left out only when the assistant is known to hold none: an unknown answer shows the line (MC-15183).
    if (assistantHoldsFolderAccess(assistantId) !== 'no') {
        lines.push(language.utility.bind.bindFolderAccess(name))
    }
    if (runIdsOfConversation(DBState.db, conversationId).length > 0) {
        lines.push(language.utility.bind.bindSchedules)
    }
    return lines.join('\n')
}
