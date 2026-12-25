import { language } from 'src/lang'
import { copySuffixOf } from '../../../storage/store2/fastForward/chatCopy'
import { DBState } from '../../../stores.svelte'
import type { Conversation } from './conversationModel'
import { titleOf } from './conversationStore'
import { irisHistoryClassOf } from './sideChat'

/**
 * The title a conversation is shown under, or '' when it has none (the caller shows its untitled label). For display only:
 * it reads the live character list and never writes the record.
 *
 * Every Iris history import is stored under one plain title, so the import of a character's or a group's history is named
 * here after its current holder, trashed or not; a renamed holder renames it, and a removed one leaves no name to show. The
 * general history, and an import whose marker this build cannot read, keep the stored title, as every other conversation does.
 * A name worked out here keeps the stored title's "(Copy)" marker, so a keep-both copy differs from its original.
 */
export function conversationTitle(conversation: Conversation): string {
    const slots = DBState.db.characters ?? []
    const about = irisHistoryClassOf(conversation, slots)
    const title: unknown = conversation.record.title
    const suffix = typeof title === 'string' ? copySuffixOf(title) : ''
    const marked = (name: string): string => suffix === '' ? name : `${name} ${suffix}`
    if (about?.kind === 'removed') {
        return marked(language.utility.irisHistoryRemovedCharacter)
    }
    if (about?.kind === 'character' || about?.kind === 'group') {
        const id = about.kind === 'character' ? about.chaId : about.id
        const stored: unknown = slots.find(slot => slot?.chaId === id)?.name
        const name = typeof stored === 'string' ? titleOf(stored.trim()) : ''
        return marked(language.utility.irisHistoryNamed(name === '' ? language.utility.sideChatUnnamed : name))
    }
    return typeof title === 'string' ? title : ''
}
