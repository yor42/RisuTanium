/**
 * The app-data target of a run: the open character at the moment the send started. A group, no entry, or a chat with no
 * origin names none, so the run has no target; there is no fallback to another subject.
 */
import type { character, groupChat } from '../../../storage/database.svelte'
import { irisTargetFromSubject, type IrisTarget } from '../../../iris/irisTarget'
import { createRunSubject, originOf } from '../../chatOrigin'

export function appDataTargetOfEntry(entry: character | groupChat | undefined): IrisTarget | null {
    if (entry === undefined || entry.type === 'group') {
        return null
    }
    const chat = entry.chats?.[entry.chatPage]
    const origin = chat ? originOf(entry, chat) : null
    return origin === null ? null : irisTargetFromSubject(createRunSubject(origin))
}
